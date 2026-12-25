"use client";

import Image from "next/image";
import Link from "next/link";
import { UserButton, useAuth } from "@clerk/nextjs";
import { Calendar, CalendarPlus, UserGroup } from "lucide-react";
import { ClientEvent } from "@/app/types/client-types";
import { formatEventDate, parseEventDate } from "@/app/utils";
import { usePageActions } from "../../components/context/header-actions-context";
import { isEventHost } from "../../events/components/event-filters";
import { SubscriptionPlan } from "./subscription-plan";

export type HomeClientProps = {
  firstName: string | null,
  events: ClientEvent[],
  eventsFailed: boolean,
}

export function HomeClient({ firstName, events, eventsFailed }: HomeClientProps) {
  const { userId: clerkId } = useAuth();

  // The list only holds events the user hosts or has accepted, so every
  // event they don't host is one they joined as a guest
  const hostedCount = events.filter(e => isEventHost(e, clerkId)).length;
  const joinedCount = events.length - hostedCount;
  const upcomingEvent = getNextUpcomingEvent(events);

  usePageActions(
    <span className="flex items-center gap-4">
      <UserButton />
    </span>
  )

  return (
    // box-content keeps the content itself at the invites page's max-w-4xl, with the padding added outside it for narrow screens
    <section className="box-content flex flex-col max-w-4xl mx-auto px-4 py-10 gap-14">
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl sm:text-3xl font-medium text-text-primary">
          {firstName ? `Welcome back, ${firstName}` : "Welcome back"}
        </h1>

        {/* Stats come first so they stack above the event on mobile; from sm up the event spans the right column */}
        <div className="grid grid-cols-1 sm:grid-cols-2 sm:grid-rows-2 gap-4">
          <StatCard label="Events hosted" value={eventsFailed ? "–" : hostedCount} />
          <StatCard label="Events joined" value={eventsFailed ? "–" : joinedCount} />
          <div className="row-span-5 sm:col-start-2 sm:row-start-1 sm:row-span-2">
            {upcomingEvent ? <UpcomingEventCard event={upcomingEvent} /> : <UpcomingEventEmptyState />}
          </div>
        </div>

        {eventsFailed && (
          <p className="text-sm text-text-danger">We couldn&apos;t load your events. Refresh the page to try again.</p>
        )}
      </div>

      <SubscriptionPlan />
    </section>
  )
}

// The soonest event dated today or later. Event dates are calendar days, so
// one happening today still counts as upcoming for the rest of the day.
function getNextUpcomingEvent(events: ClientEvent[]): ClientEvent | null {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  let next: ClientEvent | null = null;
  let nextTime = Infinity;
  for (const event of events) {
    const time = parseEventDate(event.date)?.getTime();
    if (time === undefined || time < today || time >= nextTime) continue;
    next = event;
    nextTime = time;
  }
  return next;
}


function StatCard({ label, value }: { label: string, value: number | string }) {
  return (
    <div className="flex flex-col justify-between gap-6 bg-bg-secondary rounded-xl p-4 min-h-[112px]">
      <p className="text-md font-medium text-text-secondary">{label}</p>
      <p className="text-3xl font-medium text-text-primary">{value}</p>
    </div>
  )
}


function UpcomingEventCard({ event }: { event: ClientEvent }) {
  return (
    <Link
      href={`/dashboard/events/${event.slug}`}
      className="flex flex-col gap-3 h-full bg-bg-secondary rounded-xl p-4 transition-colors duration-200 hover:bg-bg-tertiary"
    >
      <p className="text-md font-medium text-text-secondary">Upcoming event</p>

      <div className="relative flex-1 min-h-[120px] rounded-lg bg-bg-tertiary overflow-hidden">
        {event.image_url &&
          <Image
            fill
            sizes="(min-width: 640px) 340px, 100vw"
            className="object-cover"
            alt=""
            src={event.image_url}
          />
        }
      </div>

      <div className="flex flex-col gap-1.5">
        <p className="text-md font-medium text-text-primary truncate">{event.title}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
          <span className="flex items-center gap-1">
            <Calendar size={14} aria-hidden="true" />
            {formatEventDate(event.date)}
          </span>
          <span className="flex items-center gap-1">
            <UserGroup size={14} aria-hidden="true" />
            {event.members.length} going
          </span>
        </div>
      </div>
    </Link>
  )
}


function UpcomingEventEmptyState() {
  return (
    <div className="flex flex-col gap-3 h-full bg-bg-secondary rounded-xl p-4">
      <p className="text-md font-medium text-text-secondary">Upcoming event</p>

      <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-lg px-4 py-8 text-center">
        <CalendarPlus size={24} className="text-text-secondary" aria-hidden="true" />
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium text-text-primary">Nothing on the calendar</p>
          <p className="text-xs text-text-secondary">Plan a hangout or accept an invitation and it&apos;ll show up here.</p>
        </div>
        <Link
          href="/dashboard/events"
          className="bg-bg-primary hover:bg-bg-tertiary rounded-md px-3 py-1.5 text-sm font-medium text-text-primary shadow-sm"
        >
          Go to events
        </Link>
      </div>
    </div>
  )
}
