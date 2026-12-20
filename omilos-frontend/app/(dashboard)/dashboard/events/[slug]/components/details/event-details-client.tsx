"use client";

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { environment } from '../../environment';
import Image from "next/image";

import { MemberRole, ReorderStopResult, StopMemberStatus, StopStatus } from '@/app/types/api-types';
import { Coordinates, ClientEventStop, ClientEvent, searchResultToClientEventStop, ClientStopMemberStatus, toClientEvent, toClientEventMember, toClientEventStop, ClientEventMember } from '@/app/types/client-types';

import { usePageActions } from '../../../../components/context/header-actions-context';
import { addEventStop, deleteEvent, deleteEventStop, getEventDetails, getEventMembers, getEventStops, reorderEventStop, setActiveEventStop, updateStopMemberStatus } from '@/app/actions/event-actions';
import { generateKeyBetween } from "jittered-fractional-indexing";

import EventStopSidePanel from '../side-panels/stop-details-side-panel-client';
import EventDetailsSidePanel from '../side-panels/info-side-panel-client';
import EventManagementSidePanel, { isPersisted } from '../side-panels/management-side-panel-client';

import Map, { NavigationControl, MapRef, GeolocateControl, Marker, Popup, Layer } from 'react-map-gl/mapbox';
import type { FillExtrusionLayerSpecification } from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import type { Point } from 'geojson';

import { useEventChannel } from '../../hooks/use-event-channel';
import MemberLocationMarkers, { useMemberLocations } from './member-location-markers';
import MemberDetailsSidePanel from '../side-panels/member-details-side-panel-client';
import { EventDeletedModal, returnToDashboard } from './event-deleted-modal';
import { DeleteEventModal } from '../../../components/delete-event-modal';

import { UserButton, useUser } from '@clerk/nextjs';
import { Check, ChevronDown, CircleCheck, Info, MapPin, MapPinOff, Maximize2, RefreshCw, Minimize2, PanelRightClose, PanelRightOpen, TriangleAlert, X } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { eventKey, membersKey, stopsKey, userStopStatusMutationKey } from '@/app/providers/query-keys';
import { AnimatePresence, motion } from 'motion/react';
import { Can } from '@/app/providers/ability-provider';
import { Listbox, ListboxButton, ListboxOption, ListboxOptions } from '@headlessui/react';
import clsx from 'clsx';


export type MoveStopVars = {
  stopId: number;
  fractionalIndex: string;
  reordered: ClientEventStop[]; // the full array in its new order, for the optimistic write
};

export class MoveError extends Error {
  conflict: boolean;

  constructor(conflict: boolean, message: string) {
    super(message);
    this.name = "MoveError";
    this.conflict = conflict;
  }
}

export type StopMove = {
  stopId: number;
  fractionalIndex: string;
  reordered: ClientEventStop[];   // the full list in its new order, used for the optimistic write
};

const SearchBox = dynamic(
  () => import("@mapbox/search-js-react").then((mod) => mod.SearchBox),
  { ssr: false }
);

// Extrudes building footprints from Mapbox's built-in composite source into 3D shapes.
// Requires the map's `pitch` to be > 0 to actually see the height.
const buildingExtrusionLayer: FillExtrusionLayerSpecification = {
  id: '3d-buildings',
  source: 'composite',
  'source-layer': 'building',
  filter: ['==', 'extrude', 'true'],
  type: 'fill-extrusion',
  minzoom: 14,
  paint: {
    'fill-extrusion-color': '#aaa',
    'fill-extrusion-height': ['get', 'height'],
    'fill-extrusion-base': ['get', 'min_height'],
    'fill-extrusion-opacity': 0.6,
  },
};

export default function EventDetailsClient({ slug }: { slug: string }) {
  // Set when the host deletes the event while we have it open
  const [isEventDeleted, setIsEventDeleted] = useState(false);

  const { data: event, isPending, isError } = useQuery({
    queryKey: eventKey(slug),
    queryFn: async (): Promise<ClientEvent> => {
      const res = await getEventDetails(slug);
      if (!res.success || !res.data.event) {
        throw new Error(res.message ?? "Failed to load event");
      }
      return toClientEvent(res.data.event);
    },
    // Once the event is gone a refetch (e.g. on window focus) can only fail
    enabled: !isEventDeleted,
  });

  if (isPending) return <p>loading...</p>;   // only hit if hydration missed
  // A refetch already in flight when the event was deleted may still fail. Keep the page up
  // in that case, so the modal explains what happened.
  if (!event || (isError && !isEventDeleted)) return <p>Event not found</p>;

  return (
    <>
      <EventDetails event={event} slug={slug} onEventDeleted={() => setIsEventDeleted(true)} />
      <EventDeletedModal eventTitle={event.title} isOpen={isEventDeleted} />
    </>
  );
}

function EventDetails({ event, slug, onEventDeleted }: { event: ClientEvent, slug: string, onEventDeleted: () => void }) {

  const mapRef = useRef<MapRef>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [mapInstanceReady, setMapInstanceReady] = useState(false);
  const [viewState, setViewState] = useState({ longitude: -74.5, latitude: 40, zoom: 12, pitch: 40 });

  const [selectedStop, setSelectedStop] = useState<ClientEventStop | null>(null); // Tracks the selected search result stop
  const [stopMarkerCoord, setStopMarkerCoord] = useState<Coordinates | null>(null);
  const [showStopMarkerPopup, setShowStopMarkerPopup] = useState(false);

  const [openStopId, setOpenStopId] = useState<string | null>(null); // Tracks which existing stop the user selects
  const [isDarkMode, setIsDarkMode] = useState(false);

  const [selectedEventStop, setSelectedEventStop] = useState<ClientEventStop | null>(null); // Tracks which existing stop is shown in the stop details panel
  const [isEventStopPanelOpen, setIsEventStopPanelOpen] = useState(false);
  const [isEventDetailsPanelOpen, setIsEventDetailsPanelOpen] = useState(false);
  const [isDeleteStopModalOpen, setIsDeleteStopModalOpen] = useState(false);
  const [isDeleteEventModalOpen, setIsDeleteEventModalOpen] = useState(false);
  const isDeletingEventRef = useRef(false); // true once this tab starts deleting the event

  const { user: clerkUser } = useUser();

  // Live location sharing is opt-in per session
  const [isSharingLocation, setIsSharingLocation] = useState(false);

  // Tanstack Query functions
  const queryClient = useQueryClient();
  const eventId = event.id;

  const { data: stopsData } = useQuery({
    queryKey: stopsKey(eventId),
    queryFn: async (): Promise<ClientEventStop[]> => {
      const res = await getEventStops(eventId);
      if (!res.success) throw new Error(res.message ?? "Failed to load stops");
      return res.data.stops.map(toClientEventStop);
    }
  });

  const { data: membersData } = useQuery({
    queryKey: membersKey(eventId),
    queryFn: async (): Promise<ClientEventMember[]> => {
      const res = await getEventMembers(eventId);
      if (!res.success) throw new Error(res.message ?? "Failed to load members");
      return res.data.members.map(toClientEventMember);
    },
  });

  const eventStops = stopsData ?? [];
  const eventMembers = membersData ?? [];

  // Set when someone changes our role; our permissions are stale until the page reloads
  const [roleChangedTo, setRoleChangedTo] = useState<MemberRole | null>(null);
  const myUserId = eventMembers.find(m => m.user.clerk_id === clerkUser?.id)?.user.id;

  // Live member locations (ours too while sharing), keyed by Clerk id
  const memberLocations = useMemberLocations(eventId, isSharingLocation);

  // Participant drawer. Stores the Clerk id, not the member object, so the drawer always
  // shows the live member from the query (role changes, removals).
  const [selectedMemberClerkId, setSelectedMemberClerkId] = useState<string | null>(null);
  const [isMemberPanelOpen, setIsMemberPanelOpen] = useState(false);
  const selectedMember = eventMembers.find(m => m.user.clerk_id === selectedMemberClerkId);

  // Pans and zooms to a member's last known position; no-op if they aren't sharing
  function locateMember(clerkId: string) {
    const loc = memberLocations[clerkId];
    if (!loc) return;
    mapRef.current?.getMap().flyTo({ center: [loc.lng, loc.lat], zoom: 16 });
  }

  // Shared by the participant list and the map markers
  function selectMember(member: ClientEventMember) {
    setSelectedMemberClerkId(member.user.clerk_id);
    setIsMemberPanelOpen(true);
    // Only one right-side drawer at a time
    setIsEventStopPanelOpen(false);
    setIsEventDetailsPanelOpen(false);
    locateMember(member.user.clerk_id);
  }

  // Real-time updates: refetches stops/members/event when other members make changes
  useEventChannel(eventId, slug, {
    onRoleChanged: (msg) => {
      if (myUserId !== undefined && msg.userId === myUserId) setRoleChangedTo(msg.newRole);
    },
    onEventDeleted: () => {
      // Our own echo: this tab is already returning to the dashboard
      if (isDeletingEventRef.current) return;
      setIsSharingLocation(false);
      setIsDeleteEventModalOpen(false);
      onEventDeleted();
    },
  });

  async function onConfirmDeleteEvent() {
    isDeletingEventRef.current = true;
    try {
      const res = await deleteEvent(eventId);
      if (!res.success) throw new Error(res.message ?? "Failed to delete event");
    } catch (err) {
      isDeletingEventRef.current = false;
      throw err;
    }
    returnToDashboard();
  }

  const activeStopId = event.active_stop_id ?? null;

  const setActiveStopMtn = useMutation({
    mutationKey: eventKey(slug),
    mutationFn: async (nextStopId: number | null) => {
      const res = await setActiveEventStop(event.id, nextStopId);
      if (!res.success) throw new Error(res.message ?? "Failed to update active stop");
      return nextStopId;
    },
    onMutate: async (nextStopId) => {
      await queryClient.cancelQueries({ queryKey: eventKey(slug) });
      const previous = queryClient.getQueryData<ClientEvent>(eventKey(slug));
      queryClient.setQueryData<ClientEvent>(eventKey(slug), (old) =>
        old ? { ...old, active_stop_id: nextStopId } : old,
      );
      return { previous };
    },
    onError: (_e, _n, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(eventKey(slug), ctx.previous);
      console.error("Couldn't update the active stop");
    }
  });

  function onSetActiveStop(stopId: number, isActive: boolean) {
    setActiveStopMtn.mutate(isActive ? stopId : null);
  }

  const setUserStopStatusMtn = useMutation({
    mutationKey: userStopStatusMutationKey(eventId),
    mutationFn: async ({ stopId, status }: { stopId: number; status: StopStatus }) => {
      const res = await updateStopMemberStatus(eventId, stopId, status);
      if (!res.success) throw new Error(res.message ?? "Failed to update stop status");
    },
    onMutate: async ({ stopId, status }) => {
      const clerkId = clerkUser?.id;
      await queryClient.cancelQueries({ queryKey: stopsKey(eventId) });
      const previous = queryClient.getQueryData<ClientEventStop[]>(stopsKey(eventId));

      queryClient.setQueryData<ClientEventStop[]>(stopsKey(eventId), (old) =>
        old?.map((s) => {
          if (s.id !== stopId) return s;
          const arr = s.stop_member_status_arr ?? [];
          const exists = arr.some((m) => m.clerk_id === clerkId);
          return {
            ...s,
            stop_member_status_arr: exists
              ? arr.map((m) =>
                m.clerk_id === clerkId
                  ? { ...m, stop_status: status, status_updated_at: new Date().toISOString() }
                  : m,
              )
              : [
                ...arr,
                {
                  clerk_id: clerkId!,
                  stop_id: stopId,
                  stop_status: status,
                  status_updated_at: new Date().toISOString(),
                } as StopMemberStatus, // adjust to your type (user_id isn't known client-side)
              ],
          };
        }),
      );
      return { previous };
    },
    onError: (_e, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(stopsKey(eventId), ctx.previous);
      console.error("Couldn't update your status");
    }
  });

  function onUpdateUserStopStatus(stopId: number, status: StopStatus) {
    if (!clerkUser?.id) return;
    setUserStopStatusMtn.mutate({ stopId, status });
  }

  const addEventStopMtn = useMutation({
    mutationKey: ["event", eventId, "create-stop"] as const,
    mutationFn: async (stop: ClientEventStop): Promise<ClientEventStop> => {
      const current = queryClient.getQueryData<ClientEventStop[]>(stopsKey(eventId)) ?? [];
      const lastKey = current.filter(isPersisted).at(-1)?.fractional_index ?? null;
      const fractionalIndex = generateKeyBetween(lastKey, null);

      const res = await addEventStop(eventId, { ...stop, fractional_index: fractionalIndex });
      if (!res.success || !res.data) throw new Error(res.message ?? "Failed to add stop");
      return toClientEventStop(res.data.newStop);
    },
    onSuccess: (data) => {
      queryClient.setQueryData<ClientEventStop[]>(stopsKey(eventId), (old) => [
        ...(old ?? []),
        { ...data, stop_member_status_arr: [] },
      ]);

      setShowStopMarkerPopup(false);
    },
  });

  async function onAddEventStop() {
    if (!clerkUser?.id) return;
    if (!selectedStop) return;
    addEventStopMtn.mutate(selectedStop);
  }

  const deleteEventStopMtn = useMutation({
    mutationKey: ["event", eventId, "delete-stop"] as const,
    mutationFn: async (stopId: number): Promise<number> => {
      const res = await deleteEventStop(eventId, stopId);
      if (!res.success) throw new Error(res.message ?? "Failed to delete stop");
      return stopId;
    },
    onMutate: async (stopId) => {
      await queryClient.cancelQueries({ queryKey: stopsKey(eventId) });
      const previous = queryClient.getQueryData<ClientEventStop[]>(stopsKey(eventId));
      queryClient.setQueryData<ClientEventStop[]>(stopsKey(eventId), (old) =>
        old?.filter((s) => s.id !== stopId),
      );
      return { previous };
    },
    onSuccess: () => {
      setIsDeleteStopModalOpen(false);
      setIsEventStopPanelOpen(false);
      setSelectedEventStop(null);
    },
    onError: (_e, _stopId, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(stopsKey(eventId), ctx.previous);
      console.error("Couldn't delete stop");
    },
  });

  function onConfirmDeleteStop() {
    if (selectedEventStop?.id === undefined) return;
    deleteEventStopMtn.mutate(selectedEventStop.id);
  }

  const moveStop = useMutation({
    mutationKey: stopsKey(eventId),
    mutationFn: async ({ stopId, fractionalIndex }: StopMove): Promise<ReorderStopResult> => {
      const res = await reorderEventStop(eventId, stopId, fractionalIndex);
      if (!res.success) throw new MoveError(!!res.conflict, res.message ?? "Failed to move stop");
      return res.data!;
    },
    onMutate: async ({ stopId, fractionalIndex, reordered }) => {
      await queryClient.cancelQueries({ queryKey: stopsKey(eventId) });
      const previous = queryClient.getQueryData<ClientEventStop[]>(stopsKey(eventId));
      queryClient.setQueryData<ClientEventStop[]>(
        stopsKey(eventId),
        reordered.map((s) => (s.id === stopId ? { ...s, fractional_index: fractionalIndex } : s)),
      );
      return { previous };
    },
    onSuccess: (saved) => {
      queryClient.setQueryData<ClientEventStop[]>(stopsKey(eventId), (old) =>
        old?.map((s) => (s.id === saved.id ? { ...s, fractional_index: saved.fractional_index } : s)),
      );
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(stopsKey(eventId), ctx.previous);
      // Refetch on every failure so the cache matches the server again
      queryClient.invalidateQueries({ queryKey: stopsKey(eventId) });
      console.error(
        err instanceof MoveError && err.conflict
          ? "This itinerary was updated by someone else"
          : "Couldn't move stop",
      );
    },
  });

  // Track OS color scheme so the map style can switch with it
  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    setIsDarkMode(mediaQuery.matches);

    const handleChange = (e: MediaQueryListEvent) => setIsDarkMode(e.matches);
    mediaQuery.addEventListener('change', handleChange);

    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);


  useEffect(() => {
    if (!mapInstanceReady) return;
    mapRef.current?.getMap().setConfigProperty(
      'basemap',
      'lightPreset',
      isDarkMode ? 'dusk' : 'day'
    );
  }, [isDarkMode, mapInstanceReady]);

  // When component mounts, the map will center on the user coordinates
  useEffect(() => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(position => {
        const userLon = position.coords.longitude;
        const userLat = position.coords.latitude;

        setViewState(v => ({ ...v, longitude: userLon, latitude: userLat }));
      }, (error) => {
        console.error("Gelocation error: " + error)
      })
    }
  }, []);

  // Update the active marker when user selects on a stop or search result
  useEffect(() => {
    if (selectedStop) {
      // console.log(selectedStop)
      setStopMarkerCoord({ lon: selectedStop.longitude, lat: selectedStop.latitude })
    }
  }, [selectedStop])

  // TODO: Use reverse geocoding to get poi details
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || !mapInstanceReady) return;

    map.addInteraction('poi-click', {
      type: 'click',
      target: { featuresetId: 'poi', importId: 'basemap' },
      handler: (e) => {
        const feature = e.feature;
        if (!feature) return;

        // POIs are points, so geometry.coordinates is [lng, lat]
        const [lon, lat] = (feature.geometry as Point).coordinates;
        const { name, address } = feature.properties;
        console.log(`Clicked ${address} at: ${lon}, ${lat}`);

        // setStopMarkerCoord({ lon: lon, lat: lat});
        // setSelectedStop({ name: name, address: address, mapbox_id: feature.id, lon: lon, lat: lat } as any);
      },
    });

    return () => {
      map.removeInteraction('poi-click');
    };
  }, [mapInstanceReady]);

  function selectEventStop(stop: ClientEventStop) {
    setOpenStopId(stop.mapbox_id);
    setSelectedEventStop(stop);
    mapRef.current?.getMap().flyTo({
      center: [stop.longitude, stop.latitude],
      zoom: 15,
    });
  }

  function onDismissEventStopPanel() {
    setIsEventStopPanelOpen(prev => !prev)
  }

  function onDismissEventDetailsPanel() {
    setIsEventDetailsPanelOpen(prev => !prev)
  }


  // Renders custom header actions for this event
  usePageActions(
    <span className='flex items-center gap-4'>
      <UserButton />
      <button
        onClick={() => setIsSharingLocation(prev => !prev)}
        aria-pressed={isSharingLocation}
        className={clsx(
          'flex items-center gap-1.5 hover:cursor-pointer text-sm rounded-md px-3 py-1 transition-colors',
          isSharingLocation ? 'bg-bg-active text-text-active' : 'bg-button-secondary hover:bg-button-tertiary text-text-secondary'
        )}
      >
        {isSharingLocation ? <MapPin size={14} /> : <MapPinOff size={14} />}
        {isSharingLocation ? 'Sharing location' : 'Share location'}
      </button>
      <button onClick={() => { setIsEventDetailsPanelOpen(true); setIsMemberPanelOpen(false); }} className='bg-button-primary hover:cursor-pointer border-1 border-border-transparent text-white text-sm rounded-md px-4 py-1'>Info</button>
    </span>
  )

  return (
    // overflow-clip: the closed side panels sit off-screen (translate-x-full). With `hidden`,
    // dnd-kit's auto-scroller could still scroll the page sideways while dragging a stop near
    // the edge, revealing them. `clip` removes the scrollable overflow entirely.
    <div ref={containerRef} className='absolute inset-0 z-0 w-full h-full overflow-clip'>

      {/* Shown when another member changes our role; permissions only update after a reload */}
      <AnimatePresence>
        {roleChangedTo &&
          <>
            <motion.div
              className="fixed inset-0 bg-black/60 z-50"
              onClick={() => setRoleChangedTo(null)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
            />

            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="role-changed-title"
              className="fixed top-1/2 left-1/2 z-50 h-fit w-[400px] max-w-[calc(100vw-2rem)] bg-bg-primary border-1 border-border-primary rounded-xl shadow-md overflow-hidden p-4"
              initial={{ opacity: 0, scale: 0.95, x: "-50%", y: "-50%" }}
              animate={{ opacity: 1, scale: 1, x: "-50%", y: "-50%" }}
              exit={{ opacity: 0, scale: 0.95, x: "-50%", y: "-50%" }}
              transition={{ duration: 0.15 }}
            >
              <section className="flex flex-col gap-8 w-full justify-between">
                <div className="flex w-full justify-between">
                  <header>
                    <h2 id="role-changed-title" className="text-xl font-medium">Your role has changed</h2>
                    <p className="text-text-secondary text-md">Refresh the page to update your permissions</p>
                  </header>

                  <button onClick={() => setRoleChangedTo(null)} aria-label="Dismiss" className="hover:cursor-pointer hover:bg-bg-tertiary bg-bg-secondary rounded-md p-2 w-fit h-fit"><X strokeWidth={3} size={16} /></button>
                </div>
                <div className="flex w-full gap-4 p-3 bg-bg-secondary rounded-md">
                  <Info size={24} className="text-text-secondary shrink-0" />
                  <p className="text-text-primary">
                    You are now {roleChangedTo === "editor" ? "an" : "a"} <span className="font-medium">{roleChangedTo}</span> for {event.title}
                  </p>
                </div>

                <div className="flex gap-4">
                  <button onClick={() => setRoleChangedTo(null)} className="bg-bg-secondary hover:bg-bg-tertiary hover:cursor-pointer w-full py-2 text-sm px-4 rounded-md">Later</button>
                  <button
                    onClick={() => window.location.reload()}
                    className="flex items-center justify-center gap-2 bg-button-primary text-white hover:cursor-pointer w-full py-2 text-sm px-4 rounded-md"
                  >
                    <RefreshCw size={16} />
                    Refresh
                  </button>
                </div>
              </section>
            </motion.div>
          </>
        }
      </AnimatePresence>

      <AnimatePresence>
        {isDeleteStopModalOpen &&
          <>
            {/* Darkens the background and allows the user to dismiss the modal by clicking outside it */}
            <motion.div
              className="fixed inset-0 bg-black/60 z-50"
              onClick={() => setIsDeleteStopModalOpen(false)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
            />

            <motion.div
              className="fixed top-1/2 left-1/2 z-50 h-fit w-[400px] bg-bg-primary border-1 border-border-primary rounded-xl shadow-md overflow-hidden p-4"
              initial={{ opacity: 0, scale: 0.95, x: "-50%", y: "-50%" }}
              animate={{ opacity: 1, scale: 1, x: "-50%", y: "-50%" }}
              exit={{ opacity: 0, scale: 0.95, x: "-50%", y: "-50%" }}
              transition={{ duration: 0.15 }}
            >
              <section className="flex flex-col gap-8 w-full justify-between">
                <div className="flex w-full justify-between">
                  <header>
                    <h2 className="text-xl font-medium">Delete Stop?</h2>
                    <p className="text-text-secondary text-md">This action cannot be undone</p>
                  </header>

                  <button onClick={() => setIsDeleteStopModalOpen(false)} className="hover:cursor-pointer hover:bg-bg-tertiary bg-bg-secondary rounded-md p-2 w-fit h-fit"><X strokeWidth={3} size={16} /></button>
                </div>
                <div className="flex w-full gap-4 p-3 bg-bg-danger/20 rounded-md">
                  <TriangleAlert size={24} className="text-text-danger" />
                  <p className="text-text-danger">{selectedEventStop?.name} will be removed</p>
                </div>

                <div className="flex gap-4">
                  <button onClick={() => setIsDeleteStopModalOpen(false)} className="bg-bg-secondary hover:bg-bg-tertiary hover:cursor-pointer w-full py-2 text-sm px-4 rounded-md">Cancel</button>
                  <button
                    onClick={onConfirmDeleteStop}
                    disabled={deleteEventStopMtn.isPending}
                    className="bg-bg-danger text-white hover:cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed w-full py-2 text-sm px-4 rounded-md"
                  >
                    {deleteEventStopMtn.isPending ? "Deleting..." : "Delete"}
                  </button>
                </div>
              </section>
            </motion.div>
          </>
        }
      </AnimatePresence>


      <DeleteEventModal
        event={isDeleteEventModalOpen ? event : null}
        onClose={() => setIsDeleteEventModalOpen(false)}
        onConfirm={onConfirmDeleteEvent}
      />

      {/* Left panel that manages all the stops and participants */}
      <EventManagementSidePanel
        eventId={event.id}
        eventStops={eventStops}
        members={eventMembers}
        onMoveStop={moveStop.mutate}
        onSelectStop={selectEventStop}
        activeStopId={openStopId}
        activeEventStopId={activeStopId}
        memberLocations={memberLocations}
        selectedMemberClerkId={isMemberPanelOpen ? selectedMemberClerkId : null}
        onSelectMember={selectMember}
      />

      {/* Dismissable right panel that shows a selected participant */}
      {selectedMember && (
        <MemberDetailsSidePanel
          member={selectedMember}
          location={memberLocations[selectedMember.user.clerk_id]}
          isOpen={isMemberPanelOpen}
          onDismiss={() => setIsMemberPanelOpen(false)}
          onLocate={() => locateMember(selectedMember.user.clerk_id)}
        />
      )}

      {/* Dismissable right panel that shows the event details */}
      <EventDetailsSidePanel event={event} members={eventMembers} isOpen={isEventDetailsPanelOpen} onDismiss={onDismissEventDetailsPanel} onDeleteEvent={() => setIsDeleteEventModalOpen(true)} />

      {/* Dismissable right panel that shows a selected event details */}
      {selectedEventStop && (() => {
        // Look up the live version from eventStops rather than the frozen
        // snapshot taken when the stop was selected, so status updates made
        // elsewhere (e.g. the map popup) are reflected here too.
        const currentSelectedStop = eventStops.find(s => s.mapbox_id === selectedEventStop.mapbox_id) ?? selectedEventStop;

        return (
          <EventStopSidePanel
            stop={currentSelectedStop}
            members={eventMembers}
            isOpen={isEventStopPanelOpen}
            onDeleteStop={() => setIsDeleteStopModalOpen(true)}
            onDismiss={onDismissEventStopPanel}
            isActive={currentSelectedStop.id !== undefined && currentSelectedStop.id === activeStopId}
            onToggleActive={(isActive) => currentSelectedStop.id !== undefined && onSetActiveStop(currentSelectedStop.id, isActive)}
          />
        );
      })()}


      {/* Map overlays elements that need to respond to sidebar and panel resizing  */}
      <Can I="create" a="Stop">
        <div className='max-w-md absolute top-4 left-4 right-4 z-10 md:right-auto md:left-[calc(var(--panel-width)+1rem)] md:translate-x-0 md:w-88 transition-[left] duration-300'>
          {mapInstanceReady && (
            <SearchBox
              placeholder='Add a stop'
              onChange={(s) => {
                if (s.length === 0) {
                  setStopMarkerCoord(null);
                  setShowStopMarkerPopup(false);
                }
              }}
              onClear={() => {
                setStopMarkerCoord(null);
                setShowStopMarkerPopup(false);
              }}
              theme={{
                variables: {
                  colorPrimary: '#0ea5e9',
                  colorSecondary: '#64748b',
                  colorBackground: '#ffffff',
                  colorBackgroundHover: '#f1f5f9',
                  colorText: '#0f172a',
                  border: '1px solid #e2e8f0',
                  borderRadius: '8px',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.08)',
                  fontFamily: 'inherit',

                  unit: '14px',
                  padding: '0.75em',
                }
              }}
              accessToken={environment.mapbox.accessToken ?? ""}
              map={mapRef.current!.getMap()}
              onRetrieve={(res) => {
                setSelectedStop(searchResultToClientEventStop(res));
              }}
            />
          )}
        </div>
      </Can>
      {/* Fixed to the viewport so the map itself never shifts or resizes when
          the dashboard sidebar or these overlay panels expand/collapse. */}
      <div className='event-map fixed z-0 top-[var(--header-height)] right-0 bottom-0 left-0'>
        <Map
          ref={mapRef}
          {...viewState}
          projection={"globe"}
          onMove={evt => setViewState(evt.viewState)}
          onLoad={() => setMapInstanceReady(true)}
          mapboxAccessToken={environment.mapbox.accessToken}
          mapStyle={'mapbox://styles/mapbox/standard'}
          style={{ width: '100%', height: '100%' }}
        >
          <GeolocateControl
            position="bottom-right"
            trackUserLocation={true}
            showUserLocation={true}
          />
          <Layer {...buildingExtrusionLayer} />

          {stopMarkerCoord && (
            <>
              {showStopMarkerPopup && (
                <Popup
                  className='event-popup flex'
                  anchor='bottom'
                  onClose={() => setShowStopMarkerPopup(false)}
                  longitude={stopMarkerCoord.lon!}
                  latitude={stopMarkerCoord.lat!}
                >
                  <div className='flex flex-col justify-between h-[140px]'>
                    <header className='flex flex-col gap-2'>
                      <h3 className='text-xl font-semibold text-text-primary'>{selectedStop?.name}</h3>
                      <p className='text-lg text-text-secondary'>{selectedStop?.address}</p>
                    </header>
                    <button onClick={onAddEventStop} className='mt-full bg-button-primary text-white px-4 py-2 text-sm rounded-md hover:cursor-pointer'>
                      {addEventStopMtn.isPending ? "Adding..." : "Add Stop"}
                    </button>
                  </div>
                </Popup>
              )}

              <Marker scale={0.8} onClick={(e) => {
                e.originalEvent.stopPropagation();
                setShowStopMarkerPopup(true);
              }} color="#ffcb20" longitude={stopMarkerCoord.lon!} latitude={stopMarkerCoord.lat!} />
            </>
          )}

          {
            eventStops.map((s) => (
              <div key={s.mapbox_id}>
                {openStopId === s.mapbox_id && (
                  <Popup
                    className='event-popup flex'
                    anchor='top'
                    onClose={() => {
                      setOpenStopId(null);
                      setIsEventStopPanelOpen(false);
                    }}
                    longitude={s.longitude}
                    latitude={s.latitude}
                  >
                    <div className='flex flex-col gap-4 justify-between'>

                      <header className='flex justify-between gap-2 pr-9 w-full'>
                        <h3 className='text-xl font-semibold text-text-primary'>Stop Details</h3>
                        {
                          activeStopId!! && activeStopId === s.id ?
                            <span className="w-fit flex items-center gap-1 bg-bg-active text-text-active text-xs font-medium rounded-lg px-2 py-1">
                              Active
                            </span>
                            :
                            <span className="w-fit flex items-center gap-1 bg-bg-danger/40 text-text-danger text-xs font-medium rounded-lg px-2 py-1">
                              Inactive
                            </span>

                        }
                      </header>

                      <hr className='border-border-primary mx-[-1rem]' />

                      <section className='flex flex-col gap-4'>
                        <span className='flex flex-col'>
                          <p className='text-text-primary text-lg'>{s.name}</p>
                          <p className='text-text-secondary text-md'>{s.address}</p>
                        </span>

                        <div className='flex justify-between items-center w-full' >
                          <Listbox
                            value={s.stop_member_status_arr?.find(m => m.clerk_id === clerkUser?.id)?.stop_status ?? "not_started"}
                            onChange={(value: StopStatus) => {
                              if (s.id === undefined) return;
                              onUpdateUserStopStatus(s.id, value);
                            }}
                          >
                            <ListboxButton
                              className={clsx(
                                'relative flex items-center justify-between gap-2 bg-bg-secondary w-36 py-2 pl-4 pr-9 rounded-md text-text-primary text-sm',
                                'focus:not-data-focus:outline-none data-focus:outline-2 data-focus:-outline-offset-2 data-focus:outline-white/25'
                              )}
                            >
                              {{
                                not_started: "Not started",
                                in_progress: "In Progress",
                                arrived: "Arrived",
                                no_show: "No Show",
                              }[s.stop_member_status_arr?.find(m => m.clerk_id === clerkUser?.id)?.stop_status ?? "not_started"]}
                              <ChevronDown size={16} className='pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-secondary' />
                            </ListboxButton>
                            <ListboxOptions
                              anchor="bottom"
                              transition
                              className={clsx(
                                'w-(--button-width) text-sm rounded-lg bg-bg-secondary border-1 border-border-primary [--anchor-gap:--spacing(1)] focus:outline-none',
                                'transition duration-100 ease-in data-leave:data-closed:opacity-0'
                              )}
                            >
                              <ListboxOption value="not_started" className="group flex cursor-default items-center gap-2 px-3 py-1.5 select-none data-focus:bg-bg-tertiary">
                                <Check className="invisible size-4 group-data-selected:visible" />
                                Not started
                              </ListboxOption>
                              <ListboxOption value="in_progress" className="group flex cursor-default items-center gap-2 px-3 py-1.5 select-none data-focus:bg-bg-tertiary">
                                <Check className="invisible size-4 group-data-selected:visible" />
                                In Progress
                              </ListboxOption>
                              <ListboxOption value="arrived" className="group flex cursor-default items-center gap-2 px-3 py-1.5 select-none data-focus:bg-bg-tertiary">
                                <Check className="invisible size-4 group-data-selected:visible" />
                                Arrived
                              </ListboxOption>
                              <ListboxOption value="no_show" className="group flex cursor-default items-center gap-2 px-3 py-1.5 select-none data-focus:bg-bg-tertiary">
                                <Check className="invisible size-4 group-data-selected:visible" />
                                No Show
                              </ListboxOption>
                            </ListboxOptions>
                          </Listbox>

                          <button
                            onClick={() => { setSelectedEventStop(s); setIsEventStopPanelOpen(prev => !prev); setIsMemberPanelOpen(false); }}
                            className='self-start hover:cursor-pointer bg-button-secondary hover:bg-button-tertiary rounded-md p-2.5 transition-colors'
                            aria-label='View stop details'
                          >
                            {
                              isEventStopPanelOpen ?
                                <Minimize2 size={16} strokeWidth={2.5} className='text-text-secondary' />
                                :
                                <Maximize2 size={16} strokeWidth={2.5} className='text-text-secondary' />
                            }
                          </button>
                        </div>

                        {(() => {
                          const total = eventMembers.filter(m => m.rsvp_status === "accepted").length;
                          const arrivedCount = s.stop_member_status_arr?.filter(m => m.stop_status === 'arrived').length ?? 0;
                          const arrivedMemberIds = s.stop_member_status_arr?.filter(m => m.stop_status === 'arrived').map(m => m.clerk_id)
                          const arrivedMemberProfiles = eventMembers.filter(m => arrivedMemberIds?.includes(m.user.clerk_id))
                          const limit = 2
                          return (
                            <div className='flex flex-col justify-center gap-1.5 p-3 rounded-lg min-h-24 bg-bg-secondary'>
                              <div className='flex justify-between gap-1.5'>

                                <span className='flex items-center'>
                                  <ul id="arrived-members" className='flex max-w-30'>
                                    {
                                      arrivedMemberProfiles.slice(0, limit).map((member, index) => (
                                        <Image
                                          key={member.user.clerk_id}
                                          width={32}
                                          height={32}
                                          className={`rounded-full border-2 border-border-primary ${index > 0 && "translate-x-[-10px]"}`}
                                          alt="user profile"
                                          src={member.user.image_url!}
                                        />
                                      ))
                                    }
                                  </ul>

                                  {
                                    arrivedMemberProfiles.length > limit && (
                                      <div className='w-[32px] h-[32px] p-2 flex items-center justify-center bg-bg-tertiary border-2 border-border-primary rounded-full translate-x-[-10px]'>
                                        <p className='text-md text-text-secondary'>+{arrivedMemberProfiles.length - limit}</p>
                                      </div>
                                    )
                                  }
                                </span>
                                <span className='flex gap-2'>
                                  <p className='text-lg font-medium text-text-primary'>{arrivedCount}/{total}</p>
                                  <p className='text-lg text-text-secondary'>Arrived</p>
                                </span>
                              </div>

                              <div className='w-full h-2 bg-bg-tertiary rounded-full overflow-hidden'>
                                <div
                                  className='h-full bg-bg-info rounded-full transition-all duration-300'
                                  style={{ width: total > 0 ? `${(arrivedCount / total) * 100}%` : '0%' }}
                                />
                              </div>
                            </div>
                          );
                        })()}

                      </section>
                    </div>
                  </Popup>
                )}
                <Marker
                  scale={0.8}
                  key={`${s.mapbox_id}-${activeStopId!! && activeStopId === s.id ? "active" : "idle"}`}
                  onClick={(e) => {
                    e.originalEvent.stopPropagation();
                    setOpenStopId(s.mapbox_id);
                  }}

                  color={activeStopId!! && activeStopId === s.id ? "#71ba32" : "#0662db"}
                  longitude={s.longitude}
                  latitude={s.latitude}
                >
                  {/* <div className="relative flex h-6 w-6 items-center justify-center">
                    {activeStopId!! && activeStopId === s.id  && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-full bg-[#71ba32]"
                        style={{ animation: "marker-pulse 1.8s ease-out infinite" }}
                      />
                    )}
                    
                    <span
                      className="relative h-4 w-4 rounded-full border-2 border-white shadow"
                      style={{ backgroundColor: activeStopId!! && activeStopId === s.id  ? "#71ba32" : "#0662db" }}
                    />
                  </div> */}

                </Marker>
              </div>
            ))
          }
          <MemberLocationMarkers
            locations={memberLocations}
            members={eventMembers}
            selectedClerkId={isMemberPanelOpen ? selectedMemberClerkId : null}
            onSelectMember={selectMember}
          />

          <NavigationControl position='bottom-right' />
        </Map>
      </div>
    </div>
  )
}
