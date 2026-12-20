"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@clerk/nextjs";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { events, type EventsChannel } from "aws-amplify/data";
import { eventKey, membersKey, stopsKey } from "@/app/providers/query-keys";
import { eventChannelName, type EventChannelMessage, type RoleChangedMessage } from "@/app/types/realtime-types";

// Upper bound for the reconnect backoff, so a long outage retries every 30s instead of
// waiting longer and longer.
const MAX_RETRY_DELAY_MS = 30_000;

type EventChannelOptions = {
  // Called for every role change in this event; the caller decides if it's about them
  onRoleChanged?: (message: RoleChangedMessage) => void;
  // Called when the event is deleted, including by this user (the host gets their own echo)
  onEventDeleted?: () => void;
};

/**
 * Subscribes to the real-time channel for an event and invalidates the
 * matching React Query caches when other members change something.
 *
 * Flow: server action writes → server publishes a small "X changed" message to
 * /events/<eventId> → every member's hook receives it → the affected queries refetch.
 * Messages carry no data; the server's normal API stays the only source of truth.
 */
export function useEventChannel(eventId: number, slug: string, options: EventChannelOptions = {}) {
  const { getToken, isSignedIn } = useAuth();
  const queryClient = useQueryClient();

  // Latest-value refs: the connection effect below reads these instead of listing them as
  // dependencies. Clerk can hand us a new getToken (and the caller a new callback) on any
  // re-render; as dependencies, each new identity would close and reopen the WebSocket.
  const getTokenRef = useRef(getToken);
  useEffect(() => {
    getTokenRef.current = getToken;
  }, [getToken]);

  const onRoleChangedRef = useRef(options.onRoleChanged);
  useEffect(() => {
    onRoleChangedRef.current = options.onRoleChanged;
  }, [options.onRoleChanged]);

  const onEventDeletedRef = useRef(options.onEventDeleted);
  useEffect(() => {
    onEventDeletedRef.current = options.onEventDeleted;
  }, [options.onEventDeleted]);

  // One connection per event. Runs again only when the event or sign-in state changes.
  useEffect(() => {
    if (!isSignedIn || !process.env.NEXT_PUBLIC_APPSYNC_EVENTS_ENDPOINT) return

    // State for this connection only. A fresh set is created each time the effect runs,
    // so a previous run's async work can't touch the current one.
    let cancelled = false              // set by cleanup; stops in-flight async work from continuing
    let channel: EventsChannel | undefined
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let attempt = 0                    // drives the backoff; reset after a successful subscribe
    let hasConnected = false           // tells the first connect apart from a reconnect

    // keysFor: translates a message ("what changed") into the React Query keys to refetch
    // ("which caches show it"). Keeping this mapping on the client means the server never needs
    // to know how the cache is organised, and one change can refresh several caches.
    const keysFor = (type: EventChannelMessage["type"] | undefined): QueryKey[] => {
      switch (type) {
        case "event": return [eventKey(slug)]
        case "stops": return [stopsKey(eventId)]
        case "stop_deleted": return [stopsKey(eventId), eventKey(slug)] // may clear active_stop_id
        case "members": return [membersKey(eventId)]
        case "role": return [membersKey(eventId)] // roles are shown in the member list
        case "event_deleted": return [] // refetching would only fail; the caller handles it
        default: return [] // unknown or future types are ignored rather than crashing
      }
    }

    // Invalidations waiting for our own mutations to finish. Keyed by the serialized query key,
    // so repeated messages for the same cache collapse into a single refetch.
    const pending = new Map<string, QueryKey>()

    // flush: releases every held invalidation at once. Each pending key stands for a real change
    // that still needs fetching, and once no mutation is running they're all safe to refetch
    // together. invalidateQueries marks them stale and refetches the ones on screen.
    const flush = () => {
      for (const key of pending.values()) {
        queryClient.invalidateQueries({ queryKey: key })
      }
      pending.clear()
    }

    // invalidate: the entry point for every incoming change.
    // Each WebSocket message would normally invalidate its query straight away.
    // While one of our own mutations is in flight, that refetch could return data from
    // before the write committed and overwrite our optimistic update. So invalidations
    // are held in `pending` (deduplicated by key) and flushed once no mutations are running.
    // This matters most for our own echo: the server publishes before its response reaches us.
    const invalidate = (key: QueryKey) => {
      pending.set(JSON.stringify(key), key)

      // Most messages arrive while no mutation is running so we can immediately refetch
      // i.e If you're just viewing the page and someone else changes the data
      if (queryClient.isMutating() === 0) flush()
    }

    // Releases held invalidations. The callback runs on every mutation cache event (added,
    // pending, success, error, retries, observers), but only acts when the last pending mutation
    // settles: isMutating() is 0 and keys are waiting. Without it, held keys would sit in
    // `pending` until the next message happened to arrive while nothing was mutating.
    // subscribe() registers the listener immediately and returns the function that removes it,
    // which the cleanup calls; the QueryClient outlives this component, so it must be removed.
    const unsubscribeMutations = queryClient.getMutationCache().subscribe(() => {
      if (pending.size > 0 && queryClient.isMutating() === 0) flush()
    })

    // scheduleRetry: reconnects with exponential backoff (1s, 2s, 4s … capped at 30s), so a
    // server outage or bad config doesn't flood AppSync with attempts. clearTimeout makes
    // repeated calls (e.g. a subscribe error followed by a failed connect) schedule only one retry.
    const scheduleRetry = () => {
      if (cancelled) return
      clearTimeout(retryTimer)
      const delay = Math.min(1000 * 2 ** attempt, MAX_RETRY_DELAY_MS)
      attempt += 1
      retryTimer = setTimeout(connect, delay)
    }

    // connect: opens the channel, subscribes, and resyncs after a reconnect. Used for the
    // first connection and every retry.
    const connect = async () => {
      // Close any previous channel so a retry never leaves two subscriptions open
      channel?.close()
      channel = undefined

      try {
        // Fresh Clerk token on every attempt: session tokens expire after ~60s, so a token
        // from an earlier attempt may already be invalid. (The Amplify tokenProvider in
        // configure-amplify.tsx also supplies one for the connection handshake.)
        const token = await getTokenRef.current();
        // After every await, check whether cleanup ran while we were waiting
        if (cancelled) return
        if (!token) return scheduleRetry();

        const ch = await events.connect(eventChannelName(eventId), { authMode: "oidc", authToken: token })
        if (cancelled) {
          // The component unmounted during connect: close what we just opened so it doesn't leak
          ch.close()
          return
        }

        channel = ch

        const subscription = ch.subscribe({
          // Each message is a "something changed" signal. Route it to the caches it affects,
          // and pass role changes to the caller (who shows the refresh modal if it's about them).
          next: ({ event }: { event: EventChannelMessage }) => {
            for (const key of keysFor(event?.type)) invalidate(key)
            if (event?.type === "role") onRoleChangedRef.current?.(event)
            if (event?.type === "event_deleted") onEventDeletedRef.current?.()
          },
          // Subscription dropped or was rejected: reconnect from scratch
          error: (err) => {
            console.error("events subscription error", err)
            scheduleRetry()
          }
        })

        // Wait for AppSync to confirm the subscription before treating it as connected
        await subscription.ready
        attempt = 0

        // Anything published while we were disconnected was missed, and AppSync doesn't replay
        // it. Refetch everything once so the page catches up. The first connect skips this,
        // because the queries were just loaded.
        if (hasConnected) {
          invalidate(eventKey(slug))
          invalidate(stopsKey(eventId))
          invalidate(membersKey(eventId))
        }

        hasConnected = true
      }
      catch (error) {
        // Connect or subscribe failed (auth, network, missing namespace): retry unless unmounted
        if (cancelled) return
        console.error("events failed to connect", error)
        scheduleRetry()
      }
    }


    connect()

    // Cleanup: runs on unmount or when eventId/slug/isSignedIn change. Undo everything this
    // effect attached to things that outlive the component: stop async work, cancel the retry
    // timer, remove the mutation listener, and close the channel.
    return () => {
      cancelled = true
      clearTimeout(retryTimer)
      unsubscribeMutations()
      channel?.close()
    }

  }, [eventId, slug, isSignedIn, queryClient]);
}
