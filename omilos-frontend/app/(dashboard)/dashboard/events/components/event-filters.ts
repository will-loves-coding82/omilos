import { ClientEvent } from "@/app/types/client-types";

export type EventSort = "newest" | "oldest";

export const SORT_OPTIONS: { value: EventSort; label: string }[] = [
  { value: "newest", label: "Start date (newest)" },
  { value: "oldest", label: "Start date (oldest)" },
];

export type MemberRange = "1-5" | "6-10" | "11-20" | "21+";
export type Ownership = "owner" | "participant";

// The checked options in each category
export type EventFilters = {
  memberCount: MemberRange[];
  ownership: Ownership[];
};

export const EMPTY_FILTERS: EventFilters = { memberCount: [], ownership: [] };

export const MEMBER_RANGE_OPTIONS: { value: MemberRange; label: string; min: number; max: number }[] = [
  { value: "1-5", label: "1–5 members", min: 1, max: 5 },
  { value: "6-10", label: "6–10 members", min: 6, max: 10 },
  { value: "11-20", label: "11–20 members", min: 11, max: 20 },
  { value: "21+", label: "21+ members", min: 21, max: Infinity },
];

export const OWNERSHIP_OPTIONS: { value: Ownership; label: string }[] = [
  { value: "owner", label: "Events I own" },
  { value: "participant", label: "Events I'm participating in" },
];

export function countActiveFilters(filters: EventFilters) {
  return filters.memberCount.length + filters.ownership.length;
}

export function isEventHost(event: ClientEvent, clerkId: string | null | undefined) {
  return event.members.some(m => m.user.id === event.host_id && m.user.clerk_id === clerkId);
}

// An event must match every category that has something checked, and within a category any
// one of the checked options is enough. A category with nothing checked doesn't filter.
export function filterEvents(events: ClientEvent[], filters: EventFilters, clerkId: string | null | undefined) {
  const ranges = MEMBER_RANGE_OPTIONS.filter(o => filters.memberCount.includes(o.value));

  return events.filter(event => {
    const count = event.members.length; // the same number the card shows as "going"
    const ownership: Ownership = isEventHost(event, clerkId) ? "owner" : "participant";

    return (
      (ranges.length === 0 || ranges.some(r => count >= r.min && count <= r.max)) &&
      (filters.ownership.length === 0 || filters.ownership.includes(ownership))
    );
  });
}

export function sortEvents(events: ClientEvent[], sort: EventSort) {
  const direction = sort === "newest" ? -1 : 1;
  return [...events].sort((a, b) => direction * (Date.parse(a.date) - Date.parse(b.date)));
}
