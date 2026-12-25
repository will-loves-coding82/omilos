"use client";

import { CreateEventModal } from "./create-event-modal";
import { DeleteEventModal } from "./delete-event-modal";
import { EventFilterDrawer } from "./event-filter-drawer";
import { EventSortMenu } from "./event-sort-menu";
import { countActiveFilters, EMPTY_FILTERS, EventFilters, EventSort, filterEvents, isEventHost, sortEvents } from "./event-filters";
import { EventView, EventViewToggle, parseEventView } from "./event-view-toggle";
import { EventGrid, EventList } from "./event-views";
import { useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ClientEvent } from "@/app/types/client-types";
import { usePageActions } from "../../components/context/header-actions-context";
import { UserButton, useAuth } from "@clerk/nextjs";
import { MapPinPlus } from "lucide-react";
import { deleteEvent } from "@/app/actions/event-actions";
import clsx from "clsx";

const FILTER_DRAWER_ID = "event-filter-drawer";

export type EventsClientProps = {
  events: ClientEvent[]
}

export function EventsClient({ events }: EventsClientProps) {
  const [isCreateEventModalOpen, setCreateEventModalOpen] = useState(false);
  const [eventToDelete, setEventToDelete] = useState<ClientEvent | null>(null);
  const [deletedIds, setDeletedIds] = useState<number[]>([]); // hides a deleted event until the refreshed list arrives
  const [sort, setSort] = useState<EventSort>("newest");
  const [filters, setFilters] = useState<EventFilters>(EMPTY_FILTERS);
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { userId: clerkId } = useAuth();

  // Kept in the URL so the layout survives a refresh and coming back from an event
  const view = parseEventView(searchParams.get("view"));

  const currentEvents = events.filter(e => !deletedIds.includes(e.id));
  const visibleEvents = sortEvents(filterEvents(currentEvents, filters, clerkId), sort);
  const activeFilterCount = countActiveFilters(filters);

  function changeView(next: EventView) {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "grid") params.delete("view");
    else params.set("view", next);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  function closeFilterDrawer() {
    setIsFilterDrawerOpen(false);
    filterButtonRef.current?.focus(); // the drawer's close button is about to become unreachable
  }

  function openCreateModal() {
    setCreateEventModalOpen(true);
  }

  function closeCreateModal() {
    setCreateEventModalOpen(false);
  }

  async function onConfirmDeleteEvent(event: ClientEvent) {
    const res = await deleteEvent(event.id);
    if (!res.success) throw new Error(res.message ?? "Failed to delete event");
    setDeletedIds(prev => [...prev, event.id]);
    setEventToDelete(null);
    router.refresh();
  }

  const viewProps = {
    events: visibleEvents,
    isHost: (event: ClientEvent) => isEventHost(event, clerkId),
    onView: (event: ClientEvent) => router.push(`/dashboard/events/${event.slug}`),
    onDelete: (event: ClientEvent) => setEventToDelete(event),
  };

  // Renders custom header actions for this event
  usePageActions(
    <span className='flex items-center gap-4'>
      <UserButton />
    </span>
  )

  return (
    <div className="flex w-full h-full overflow-hidden">
      <CreateEventModal isOpen={isCreateEventModalOpen} onClose={closeCreateModal} />
      <DeleteEventModal event={eventToDelete} onClose={() => setEventToDelete(null)} onConfirm={onConfirmDeleteEvent} />

      <EventFilterDrawer
        id={FILTER_DRAWER_ID}
        isOpen={isFilterDrawerOpen}
        onClose={closeFilterDrawer}
        filters={filters}
        onChange={setFilters}
      />

      {/* Scrolls on its own, so the filter drawer stays in place beside it */}
      <div className="flex-1 min-w-0 h-full overflow-y-auto [scrollbar-width:none]">
        <section className="flex flex-col w-full max-w-[1700px] mx-auto py-6 gap-10">
          <div className="flex flex-col gap-4">
            <section id="header" className="flex justify-between w-full px-4">
              <div id="options-group" className="flex items-center gap-3">
                <button id="create-event-btn" className="flex items-center gap-2 hover:cursor-pointer bg-bg-info text-white rounded-md px-4 py-2 text-sm font-medium" onClick={() => openCreateModal()}>
                  <MapPinPlus size={16} aria-hidden="true" />
                  Create
                </button>

                <EventSortMenu value={sort} onChange={setSort} />

                <button
                  ref={filterButtonRef}
                  onClick={() => setIsFilterDrawerOpen(prev => !prev)}
                  aria-expanded={isFilterDrawerOpen}
                  aria-controls={FILTER_DRAWER_ID}
                  className={clsx(
                    "flex items-center gap-2 rounded-md px-4 py-2 text-sm font-medium text-text-secondary hover:cursor-pointer hover:bg-bg-tertiary",
                    isFilterDrawerOpen ? "bg-bg-tertiary" : "bg-bg-secondary"
                  )}
                >
                  Filters
                  {activeFilterCount > 0 && (
                    <span aria-label={`${activeFilterCount} active`} className="flex size-4 items-center justify-center rounded-full bg-bg-info text-[10px] text-white">{activeFilterCount}</span>
                  )}
                </button>
              </div>
            </section>
            <hr className="mx-4 border-border-primary" />
            <div className="flex justify-end px-4">
              <EventViewToggle value={view} onChange={changeView} />
            </div>
          </div>

          {view === "list" ? (
            <EventList {...viewProps} />
          ) : (
            <EventGrid {...viewProps} isNarrow={isFilterDrawerOpen} />
          )}

          {currentEvents.length > 0 && visibleEvents.length === 0 && (
            <div className="flex flex-col items-center gap-4 px-4 text-center">
              <p className="text-text-secondary">No events match your filters</p>
              <button onClick={() => setFilters(EMPTY_FILTERS)} className="bg-bg-secondary hover:bg-bg-tertiary hover:cursor-pointer py-2 px-4 text-sm rounded-md">Clear filters</button>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
