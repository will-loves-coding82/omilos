"use client";

import Image from "next/image";
import clsx from "clsx";
import { ClientEvent } from "@/app/types/client-types";
import { parseEventDate } from "@/app/utils";
import { EventActionsMenu } from "./event-actions-menu";
import { EventHost, EventTags } from "./event-meta";

export type EventViewProps = {
  events: ClientEvent[],
  isHost: (event: ClientEvent) => boolean,
  onView: (event: ClientEvent) => void,
  onDelete: (event: ClientEvent) => void,
}


export function EventGrid({ events, isHost, onView, onDelete, isNarrow }: EventViewProps & { isNarrow: boolean }) {
  return (
    // Fewer columns while the filter drawer is open, so the cards don't get too narrow
    <section
      id="collection"
      className={clsx(
        "grid grid-cols-1 gap-4 px-4 w-full",
        isNarrow ? "xl:grid-cols-2 2xl:grid-cols-3" : "lg:grid-cols-2 xl:grid-cols-3"
      )}
    >
      {events.map(event => (
        <div key={event.slug} className="mx-auto w-full max-w-[400px] md:w-full md:max-w-[480px] lg:max-w-full bg-bg-primary border-1 border-border-primary shadow-md rounded-2xl flex flex-col justify-between gap-4 p-4 overflow-hidden">
          <section className="relative h-[264px] rounded-lg bg-bg-secondary overflow-hidden">
            {event.image_url &&
              <Image
                fill
                sizes="(min-width: 1280px) 33vw, (min-width: 1024px) 50vw, 100vw"
                className="object-cover"
                alt="event cover image"
                src={event.image_url}
              />
            }
          </section>

          <section className="flex flex-col gap-2 p-1">
            <header>
              <h2 className="text-lg text-primary font-medium">{event.title}</h2>
              <p className="text-sm text-text-secondary">{event.description}</p>
            </header>
            <div className="px-1">
              <EventHost event={event} />
            </div>
          </section>

          <section className="px-1 flex justify-between items-end gap-2">
            <EventTags event={event} />
            <EventActionsMenu
              event={event}
              isHost={isHost(event)}
              onView={() => onView(event)}
              onDelete={() => onDelete(event)}
              placement="above"
            />
          </section>
        </div>
      ))}
    </section>
  )
}


// Events grouped under a heading for each month, in the order they were sorted
export function EventList({ events, isHost, onView, onDelete }: EventViewProps) {
  const groups = groupByMonth(events);

  return (
    <section id="collection" className="flex flex-col gap-8 px-4 w-full max-w-3xl mx-auto">
      {groups.map(group => (
        <section key={group.key} aria-labelledby={`events-${group.key}`} className="flex flex-col gap-6">
          <h2 id={`events-${group.key}`} className="text-sm font-medium text-text-primary">{group.label}</h2>

          <ul className="flex flex-col gap-10">
            {group.events.map(event => (
              <li key={event.slug} className="flex flex-col gap-3">
                {/* Tags on top, with the ⋯ menu across from them so it opens below without covering the row */}
                <div className="flex items-start justify-between gap-2">
                  <EventTags event={event} />
                  <EventActionsMenu
                    event={event}
                    isHost={isHost(event)}
                    onView={() => onView(event)}
                    onDelete={() => onDelete(event)}
                    placement="below"
                  />
                </div>

                <div className="flex gap-3 sm:gap-4">
                  <div className="relative w-28 sm:w-40 aspect-[16/9] shrink-0 self-start rounded-lg bg-bg-secondary overflow-hidden">
                    {event.image_url &&
                      <Image
                        fill
                        sizes="(min-width: 640px) 160px, 112px"
                        className="object-cover"
                        alt="event cover image"
                        src={event.image_url}
                      />
                    }
                  </div>

                  <div className="flex flex-col gap-3 flex-1 min-w-0">
                    <header className="flex flex-col gap-0.5 min-w-0">
                      <h3 className="text-md sm:text-lg text-text-primary font-medium truncate">{event.title}</h3>
                      {event.description && <p className="text-sm text-text-secondary line-clamp-2">{event.description}</p>}
                    </header>
                    <EventHost event={event} size="sm" />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  )
}

type MonthGroup = { key: string, label: string, events: ClientEvent[] };

// Events arrive already sorted by date, so each month's events sit next to each other
function groupByMonth(events: ClientEvent[]): MonthGroup[] {
  const groups: MonthGroup[] = [];

  for (const event of events) {
    const date = parseEventDate(event.date);
    const key = date ? `${date.getFullYear()}-${date.getMonth() + 1}` : "undated";
    const last = groups.at(-1);

    if (last?.key === key) {
      last.events.push(event);
    } else {
      const label = date ? date.toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "No date";
      groups.push({ key, label, events: [event] });
    }
  }

  return groups;
}
