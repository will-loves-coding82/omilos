"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { DragDropProvider } from '@dnd-kit/react';
import { useSortable } from '@dnd-kit/react/sortable';
import { move } from '@dnd-kit/helpers';
import { createPortal } from "react-dom";
import { CheckIcon, ChevronDownIcon, EllipsisVertical, FilterIcon, GripVertical, PanelBottomClose, PanelBottomOpen, PanelLeftClose, PanelLeftOpen, Trash2, UserCircle, UserRoundPlus, X } from "lucide-react";
import { ClientEventMember, ClientEventStop } from "@/app/types/client-types";
import TabButton from "../../../components/tab-button";
import Image from "next/image";
import { useAbility } from "@casl/react";
import { AnimatePresence, motion } from "motion/react";
import { Listbox, ListboxButton, ListboxOption, ListboxOptions } from '@headlessui/react'
import clsx from 'clsx'
import { AppAbility, Can } from "@/app/providers/ability-provider";
import { MemberRole } from "@/app/types/api-types";
import { removeEventMember, updateEventMemberRole } from "@/app/actions/event-actions";
import { generateKeyBetween } from "jittered-fractional-indexing";
import { useQueryClient } from "@tanstack/react-query";
import { membersKey, stopsKey } from "@/app/providers/query-keys";
import { MoveStopVars } from "../details/event-details-client";
import { InviteMembersModal } from "./invite-members-modal";
import type { MemberLocations } from "../details/member-location-markers";

const PANEL_WIDTH_DESKTOP = "374px";
// Space reserved for the floating "expand" button while the desktop drawer is collapsed,
// so overlays positioned with --panel-width (e.g. the map search box) sit beside it.
const COLLAPSED_OFFSET_DESKTOP = "3.5rem";
const PANEL_ID = "event-management-panel";

// Mobile bottom sheet snap points, as a fraction of the map area's height.
// "full" leaves room for the on-screen keyboard while searching.
type SheetSnap = "collapsed" | "half" | "full";
const SHEET_HALF = 0.5;
const SHEET_FULL = 0.9;
// Movement needed before a press on the header counts as a drag rather than a tap
const DRAG_THRESHOLD_PX = 6;

function sheetHeightFor(snap: SheetSnap) {
  if (snap === "collapsed") return "var(--sheet-peek)";
  return `${(snap === "full" ? SHEET_FULL : SHEET_HALF) * 100}%`;
}

// Same breakpoint as Tailwind's `md:` prefix, so JS and CSS agree on what "desktop" means
const DESKTOP_QUERY = "(min-width: 768px)";

// Subscribe function for useSyncExternalStore. React passes in `onChange` and calls this
// once on mount; we tell the browser to call `onChange` whenever the query's result flips
// (crossing 768px), not on every resize. The returned function is the cleanup React runs
// on unmount, so the listener doesn't outlive the component.
function subscribeToDesktop(onChange: () => void) {
  const mediaQuery = window.matchMedia(DESKTOP_QUERY);
  mediaQuery.addEventListener("change", onChange);
  return () => mediaQuery.removeEventListener("change", onChange);
}

/**
 * Returns true when the viewport is at least 768px wide, and re-renders the component
 * when that changes. useSyncExternalStore is React's hook for reading values that live
 * outside React (here, the browser's media query); it avoids the stale or torn values a
 * useState + useEffect version can show during concurrent rendering.
 */
function useIsDesktop() {
  return useSyncExternalStore(
    // 1. How to listen for changes (see subscribeToDesktop above)
    subscribeToDesktop,
    // 2. Client snapshot: the current value. React calls it on every render and after each
    //    change event, and re-renders only if the result differs. It returns a primitive
    //    boolean; a new object each call would look "changed" every time and loop forever.
    () => window.matchMedia(DESKTOP_QUERY).matches,
    // 3. Server snapshot: used during SSR and for the first client render
    //    during hydration, so the client matches the server HTML. False = mobile-first;
    //    on desktop the value flips to true right after hydration.
    () => false,
  );
}

type RoleFilter = "all" | "editor" | "viewer";

const ROLE_FILTER_OPTIONS: { value: RoleFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "editor", label: "Editors" },
  { value: "viewer", label: "Viewers" },
];

type EventSidePanelProps = {
  eventId: number,
  members: ClientEventMember[];
  eventStops: ClientEventStop[];
  onMoveStop: (vars: MoveStopVars) => void;
  onSelectStop: (stop: ClientEventStop) => void;
  activeStopId: string | null;
  activeEventStopId: number | null;
  memberLocations: MemberLocations;
  selectedMemberClerkId: string | null;
  onSelectMember: (member: ClientEventMember) => void;
};

export type PersistedStop = ClientEventStop & { id: number; fractional_index: string };

export function isPersisted(s: ClientEventStop): s is PersistedStop {
  return s.id !== undefined && !!s.fractional_index;
}

export default function EventManagementSidePanelClient({ eventId, members, eventStops, onMoveStop, onSelectStop, activeStopId, activeEventStopId, memberLocations, selectedMemberClerkId, onSelectMember }: EventSidePanelProps) {
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<string>("Stops");
  const [isOpen, setIsOpen] = useState(true);
  const isDesktop = useIsDesktop();
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [participantQuery, setParticipantQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const ref = useRef<HTMLUListElement | null>(null);

  // Client-side filter over the loaded members by role, then by username,
  // first/last name, or full name. Copies before sorting so the members prop isn't mutated.
  const normalizedQuery = participantQuery.trim().toLowerCase();
  const filteredMembers = members
    .filter(({ user, member_role }) => {
      if (roleFilter !== "all" && member_role !== roleFilter) return false;
      if (!normalizedQuery) return true;
      const fullName = `${user.first_name ?? ""} ${user.last_name ?? ""}`.trim();
      return [user.username, user.first_name, user.last_name, fullName]
        .some((field) => field?.toLowerCase().includes(normalizedQuery));
    })
    .sort((a, b) => a.rsvp_status.localeCompare(b.rsvp_status));

  // Pending invitees get their own list beneath everyone else
  const pendingMembers = filteredMembers.filter((m) => m.rsvp_status === "pending");
  const participantMembers = filteredMembers.filter((m) => m.rsvp_status !== "pending");

  // Expose how much horizontal space this panel takes as a CSS variable so other
  // overlays (e.g. the map's search box) can position around it. On mobile the panel
  // is a bottom sheet and doesn't offset anything horizontally.
  useEffect(() => {
    const width = !isDesktop ? '0px' : isOpen ? PANEL_WIDTH_DESKTOP : COLLAPSED_OFFSET_DESKTOP;
    document.documentElement.style.setProperty('--panel-width', width);
  }, [isDesktop, isOpen]);

  useEffect(() => {
    return () => document.documentElement.style.setProperty('--panel-width', '0px');
  }, []);

  // Mobile only: whether the open sheet is at the tall (90%) snap instead of half height
  const [isSheetFull, setIsSheetFull] = useState(false);
  const sheetSnap: SheetSnap = !isOpen ? "collapsed" : isSheetFull ? "full" : "half";

  function applySheetSnap(snap: SheetSnap) {
    setIsOpen(snap !== "collapsed");
    setIsSheetFull(snap === "full");
  }

  // Selecting a member pans the map and opens their drawer, so shrink a full (90%) sheet to
  // half to keep the map visible. A collapsed sheet stays collapsed. Desktop ignores isSheetFull.
  //
  // Map-marker clicks happen outside this panel, so react to the selection changing. This is
  // React's "adjust state when a prop changes" pattern: compare with the previous value during
  // render instead of in an effect, which would render once with the stale height first.
  const [prevSelectedMemberClerkId, setPrevSelectedMemberClerkId] = useState(selectedMemberClerkId);
  if (prevSelectedMemberClerkId !== selectedMemberClerkId) {
    setPrevSelectedMemberClerkId(selectedMemberClerkId);
    if (selectedMemberClerkId) setIsSheetFull(false);
  }

  // List clicks shrink directly too, which also covers re-selecting the member already shown
  function onSelectMemberFromList(member: ClientEventMember) {
    setIsSheetFull(false);
    onSelectMember(member);
  }

  // Tapping a tab on the collapsed mobile sheet also slides it back up
  function onSelectTab(tab: string) {
    setActiveTab(tab);
    setIsOpen(true);
  }

  // --- Mobile sheet dragging (header is the handle) ---
  // During a drag the height is written straight to the element (no re-render per frame),
  // then on release it snaps to the nearest snap point through state.
  const panelRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    startHeight: number;
    minHeight: number;
    containerHeight: number;
    isDragging: boolean;
  } | null>(null);

  // A drag that ends over a tab or button shouldn't also count as a click on it
  const suppressClickRef = useRef(false);

  function onSheetPointerDown(e: ReactPointerEvent<HTMLElement>) {
    suppressClickRef.current = false;
    if (isDesktop || e.button !== 0) return;
    const panel = panelRef.current;
    const container = panel?.offsetParent as HTMLElement | null;
    if (!panel || !container) return;

    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startHeight: panel.getBoundingClientRect().height,
      minHeight: e.currentTarget.offsetHeight,
      containerHeight: container.clientHeight,
      isDragging: false,
    };
  }

  function onSheetPointerMove(e: ReactPointerEvent<HTMLElement>) {
    const drag = dragRef.current;
    const panel = panelRef.current;
    if (!drag || !panel || drag.pointerId !== e.pointerId) return;

    const deltaY = e.clientY - drag.startY;
    if (!drag.isDragging) {
      if (Math.abs(deltaY) < DRAG_THRESHOLD_PX) return;
      drag.isDragging = true;
      // Capture only once it's a real drag, so plain taps still reach the tabs and toggle
      e.currentTarget.setPointerCapture(e.pointerId);
      panel.style.transition = "none"; // follow the finger 1:1
    }

    const maxHeight = drag.containerHeight * SHEET_FULL;
    const height = Math.min(Math.max(drag.startHeight - deltaY, drag.minHeight), maxHeight);
    panel.style.setProperty("--sheet-height", `${height}px`);
  }

  function onSheetPointerEnd(e: ReactPointerEvent<HTMLElement>) {
    const drag = dragRef.current;
    const panel = panelRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (!drag.isDragging || !panel) return;

    suppressClickRef.current = true;
    const height = panel.getBoundingClientRect().height;
    const snapHeights: [SheetSnap, number][] = [
      ["collapsed", drag.minHeight],
      ["half", drag.containerHeight * SHEET_HALF],
      ["full", drag.containerHeight * SHEET_FULL],
    ];
    const [nearest] = snapHeights.reduce((best, candidate) =>
      Math.abs(candidate[1] - height) < Math.abs(best[1] - height) ? candidate : best,
    );

    // Re-enable the transition and set the snapped height directly as well: if the snap
    // equals the current state, React won't re-render and the dragged px value would stick.
    panel.style.transition = "";
    panel.style.setProperty("--sheet-height", sheetHeightFor(nearest));
    applySheetSnap(nearest);
  }

  function onSheetClickCapture(e: ReactMouseEvent<HTMLElement>) {
    if (!suppressClickRef.current) return;
    suppressClickRef.current = false;
    e.preventDefault();
    e.stopPropagation();
  }

  return (
    <>
      <div
        ref={panelRef}
        id={PANEL_ID}
        // Fully off-screen on collapsed desktop, so keep its controls out of the tab order.
        // On mobile the header stays visible, so only the content section is made inert.
        inert={!isOpen && isDesktop}
        // Mobile height comes from the snap point; desktop ignores it (md:h-full)
        style={{ "--sheet-height": sheetHeightFor(sheetSnap) } as CSSProperties}
        className={clsx(
          "absolute z-10 flex flex-col bg-bg-primary duration-300 ease-out",
          // Mobile: bottom sheet that grows upward; collapsed leaves only the header (--sheet-peek)
          "inset-x-0 bottom-0 h-[var(--sheet-height)] transition-[height] rounded-t-2xl shadow-[0_-4px_12px_rgba(0,0,0,0.12)]",
          // Desktop: left drawer that slides fully out to the left
          "md:inset-auto md:top-0 md:left-0 md:h-full md:w-[374px] md:transition-transform md:rounded-none md:shadow-md",
          isOpen ? "md:translate-x-0" : "md:-translate-x-full",
        )}
      >

        <section
          // Mobile: the whole header is the drag handle
          onPointerDown={onSheetPointerDown}
          onPointerMove={onSheetPointerMove}
          onPointerUp={onSheetPointerEnd}
          onPointerCancel={onSheetPointerEnd}
          onClickCapture={onSheetClickCapture}
          className="relative flex items-center gap-4 h-[var(--sheet-peek)] px-4 shrink-0 border-b border-border-primary bg-bg-primary rounded-t-2xl touch-none select-none md:touch-auto md:select-auto md:rounded-none"
        >
          {/* Grab handle hint */}
          <span aria-hidden="true" className="md:hidden absolute top-1.5 left-1/2 -translate-x-1/2 h-1 w-10 rounded-full bg-bg-tertiary" />

          <TabButton label="Stops" activeTab={activeTab} onClick={onSelectTab} />
          <TabButton label="Participants" activeTab={activeTab} onClick={onSelectTab} />

          <button
            onClick={() => {
              setIsOpen(prev => !prev);
              setIsSheetFull(false);
            }}
            aria-expanded={isOpen}
            aria-controls={PANEL_ID}
            aria-label={isOpen ? "Collapse panel" : "Expand panel"}
            className="ml-auto p-1.5 rounded-md text-text-secondary hover:bg-bg-tertiary hover:cursor-pointer"
          >
            {/* Mobile: bottom sheet icons */}
            <span className="md:hidden">
              {isOpen ? <PanelBottomClose size={20} /> : <PanelBottomOpen size={20} />}
            </span>
            {/* Desktop: the header is off-screen when collapsed, so it only needs "close" */}
            <PanelLeftClose size={20} className="hidden md:block" />
          </button>
        </section>

        <section inert={!isOpen} className="flex-1 overflow-y-auto p-3">
          {
            activeTab === "Stops" &&
            <DragDropProvider
              onDragEnd={(event) => {
                if (event.canceled) return;
                const sourceId = event.operation.source?.id;
                if (sourceId == null) return;

                const byId = new Map(eventStops.map((s) => [s.mapbox_id, s]));
                const ids = move(eventStops.map((s) => s.mapbox_id), event);
                const reordered = ids.map((id) => byId.get(id)!);

                const i = reordered.findIndex((s) => s.mapbox_id === sourceId);
                if (i === -1) return;
                if (reordered.every((s, idx) => s.mapbox_id === eventStops[idx].mapbox_id)) return;

                const moved = reordered[i];
                const prev = reordered[i - 1];
                const next = reordered[i + 1];

                // Narrows `moved` to PersistedStop. Neighbors must have keys to compute a key between them.
                if (!isPersisted(moved) || (prev && !prev.fractional_index) || (next && !next.fractional_index)) {
                  return;
                }

                let key: string;
                try {
                  key = generateKeyBetween(prev?.fractional_index ?? null, next?.fractional_index ?? null);
                } catch {
                  // Cached keys are out of order. Resync from the server.
                  queryClient.invalidateQueries({ queryKey: stopsKey(eventId) });
                  return;
                }

                onMoveStop({ stopId: moved.id, fractionalIndex: key, reordered });
              }}
            >
              <ul ref={ref} className="flex flex-col gap-2">
                {eventStops.map((stop, index) => (
                  <SortableStop
                    key={stop.mapbox_id}
                    stop={stop}
                    index={index}
                    onSelectStop={onSelectStop}
                    isSelected={activeStopId === stop.mapbox_id}
                    isActive={stop.id !== undefined && stop.id === activeEventStopId}
                  />
                ))}
              </ul>
            </DragDropProvider>
          }
          {
            activeTab === "Participants" &&

            <div className="flex flex-col gap-8">
              <span className="flex gap-2 justify-evenly items-center">
                <input
                  // Autofocus would pop the keyboard (and expand the sheet) just from opening the tab on mobile
                  autoFocus={isDesktop}
                  // Mobile: grow the sheet to 90% so the list stays visible above the keyboard
                  onFocus={() => { if (!isDesktop) applySheetSnap("full"); }}
                  placeholder="Search participants"
                  value={participantQuery}
                  onChange={(e) => setParticipantQuery(e.target.value)}
                  className="bg-bg-secondary w-full rounded-lg py-2 px-3"
                  autoComplete="off"
                />

                <Can I='create' a='Member'>
                  <button
                    onClick={() => setIsInviteModalOpen(true)}
                    aria-label="Invite members"
                    className="flex items-center gap-1 p-2 rounded-lg bg-bg-secondary hover:cursor-pointer"
                  >
                    <UserRoundPlus size={20} />
                  </button>

                  <Listbox value={roleFilter} onChange={setRoleFilter}>
                    <ListboxButton
                      aria-label="Filter participants by role"
                      className={clsx(
                        "relative flex items-center gap-1 p-2 rounded-lg hover:cursor-pointer hover:bg-bg-tertiary",
                        "focus:not-data-focus:outline-none data-focus:outline-2 data-focus:-outline-offset-2 data-focus:outline-white/25",
                        roleFilter === "all" ? "bg-bg-secondary" : "bg-bg-tertiary"
                      )}
                    >
                      <FilterIcon size={20} />
                      {roleFilter !== "all" && (
                        <span className="absolute top-1 right-1 size-2 rounded-full bg-bg-info" aria-hidden="true" />
                      )}
                    </ListboxButton>
                    <ListboxOptions
                      anchor="bottom end"
                      transition
                      className={clsx(
                        "w-36 rounded-lg bg-bg-secondary border-1 border-border-primary [--anchor-gap:--spacing(1)] focus:outline-none z-20",
                        "transition duration-100 ease-in data-leave:data-closed:opacity-0"
                      )}
                    >
                      {ROLE_FILTER_OPTIONS.map((option) => (
                        <ListboxOption
                          key={option.value}
                          value={option.value}
                          className="group flex cursor-default items-center gap-2 px-3 py-1.5 select-none data-focus:bg-bg-tertiary"
                        >
                          <CheckIcon className="invisible size-4 group-data-selected:visible" />
                          {option.label}
                        </ListboxOption>
                      ))}
                    </ListboxOptions>
                  </Listbox>
                </Can>
              </span>

              <ul className="flex flex-col gap-4">
                {
                  participantMembers.map((member) => (
                    <MemberCard
                      eventId={eventId}
                      key={member.user.clerk_id}
                      member={member}
                      isSharingLocation={member.user.clerk_id in memberLocations}
                      isSelected={selectedMemberClerkId === member.user.clerk_id}
                      onSelect={onSelectMemberFromList}
                    />
                  ))
                }
                {(normalizedQuery || roleFilter !== "all") && filteredMembers.length === 0 && (
                  <p className="text-sm text-text-secondary text-center mt-4">No participants match your filters</p>
                )}
              </ul>

              {pendingMembers.length > 0 && (
                <section aria-labelledby="pending-invites-heading" className="flex flex-col gap-4 pt-4 border-t border-border-primary">
                  <h3 id="pending-invites-heading" className="flex items-center gap-2 text-sm font-medium text-text-secondary">
                    Pending invites
                    <span className="rounded-full bg-bg-secondary px-2 py-0.5 text-xs">{pendingMembers.length}</span>
                  </h3>
                  <ul className="flex flex-col gap-4">
                    {pendingMembers.map((member) => (
                      <MemberCard
                        eventId={eventId}
                        key={member.user.clerk_id}
                        member={member}
                        isSharingLocation={member.user.clerk_id in memberLocations}
                        isSelected={selectedMemberClerkId === member.user.clerk_id}
                        onSelect={onSelectMemberFromList}
                      />
                    ))}
                  </ul>
                </section>
              )}
            </div>
          }
        </section>
      </div>

      {/* Desktop only: reopens the collapsed drawer. Sits in the 3.5rem reserved by --panel-width. */}
      <button
        onClick={() => setIsOpen(true)}
        aria-expanded={isOpen}
        aria-controls={PANEL_ID}
        aria-label="Expand panel"
        tabIndex={isOpen ? -1 : 0}
        className={clsx(
          "hidden md:flex absolute top-4 left-4 z-10 h-10 w-10 items-center justify-center rounded-lg",
          "bg-bg-primary border-1 border-border-primary shadow-md text-text-secondary hover:bg-bg-tertiary hover:cursor-pointer",
          "transition-opacity duration-300",
          isOpen ? "opacity-0 pointer-events-none" : "opacity-100",
        )}
      >
        <PanelLeftOpen size={20} />
      </button>

      {/* Rendered outside the panel: the panel's slide transform would otherwise become the
          containing block for the modal's `position: fixed`, trapping it inside the panel. */}
      <InviteMembersModal
        eventId={eventId}
        members={members}
        isOpen={isInviteModalOpen}
        onClose={() => setIsInviteModalOpen(false)}
      />
    </>
  );
}

type MemberCardProps = {
  eventId: number,
  member: ClientEventMember,
  isSharingLocation: boolean,
  isSelected: boolean,
  onSelect: (member: ClientEventMember) => void,
};

function MemberCard({ eventId, member, isSharingLocation, isSelected, onSelect }: MemberCardProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [selectedRole, setSelectedRole] = useState<Omit<MemberRole, 'host'>>(member.member_role);

  const [isConfirmRemoveOpen, setIsConfirmRemoveOpen] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  // Wraps both the ellipsis button and the menu, so clicking a menu item doesn't count as "outside"
  const menuRef = useRef<HTMLDivElement>(null);
  const ability = useAbility<AppAbility>();
  const queryClient = useQueryClient();

  function openRemoveConfirm() {
    setIsMenuOpen(false);
    setRemoveError(null);
    setIsConfirmRemoveOpen(true);
  }

  function closeRemoveConfirm() {
    if (isRemoving) return;
    setIsConfirmRemoveOpen(false);
  }

  async function onRemoveMember() {
    setIsRemoving(true);
    setRemoveError(null);
    try {
      const res = await removeEventMember(eventId, member.user.id);
      if (!res.success) {
        setRemoveError(res.message ?? "Failed to remove member");
        return;
      }
      // Drop them from the shared members cache right away; other clients refetch via the "members" message
      queryClient.setQueryData<ClientEventMember[]>(membersKey(eventId), (old) =>
        old?.filter((m) => m.user.id !== member.user.id),
      );
      setIsConfirmRemoveOpen(false);
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : "Failed to remove member");
    } finally {
      setIsRemoving(false);
    }
  }

  useEffect(() => {
    if (!isMenuOpen) return;

    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isMenuOpen]);


  async function onUpdateRole(newRole: Omit<MemberRole, 'host'>) {
    try {
      const res = await updateEventMemberRole(eventId, member.user.id, newRole)
      if (!res.success) {
        console.log("Failed to update member role")
      }
      else {
        setSelectedRole(newRole);
        // Keep the shared members cache in sync so the role filter reflects the change
        queryClient.setQueryData<ClientEventMember[]>(membersKey(eventId), (old) =>
          old?.map((m) => m.user.id === member.user.id ? { ...m, member_role: newRole as MemberRole } : m),
        );
      }
    }
    catch (err) {
      console.log("Error updating member role: " + err)
    }
  }

  return (
    <div className="flex justify-between items-center gap-2 w-full" key={member.user.id}>
      {/* Identity is its own button (not the whole row) so the role and ⋮ controls don't also select the member */}
      <button
        type="button"
        onClick={() => onSelect(member)}
        aria-pressed={isSelected}
        aria-label={`Show ${member.user.username}${isSharingLocation ? " on the map" : ""}`}
        className={clsx(
          "flex gap-2 min-w-0 flex-1 text-left rounded-lg -m-1 p-1 transition-colors hover:cursor-pointer",
        )}
      >
        <div className="relative w-[24px] h-[24px] pt-1 shrink-0">
          {member.user.image_url ? (
            <Image
              width={24}
              height={24}
              className="rounded-full"
              alt=""
              src={member.user.image_url}
            />
          ) : (
            <div className="h-6 w-6 rounded-full bg-bg-tertiary flex items-center justify-center text-[10px] font-medium text-text-secondary">
              {(member.user.first_name?.[0] ?? "") + (member.user.last_name?.[0] ?? "")}
            </div>
          )}
          {/* Live-location dot */}
          {isSharingLocation && (
            <span aria-hidden="true" className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full bg-bg-info border-2 border-bg-primary" />
          )}
        </div>

        <div className="flex flex-col min-w-0">
          <p className="text-text-primary text-md truncate">{member.user.username}</p>
          <p className="text-text-secondary text-xs truncate">{member.user.first_name + ' ' + member.user.last_name}</p>
        </div>
      </button>


      <div className="relative" ref={menuRef}>
        <span className="flex gap-2">
          {member.member_role === "host" &&
            <div className="w-fit h-fit flex justify-center items-center bg-bg-info px-3 py-1 rounded-lg text-md text-white">
              Host
            </div>
          }


          {member.member_role !== "host" &&
            <Listbox value={selectedRole} onChange={(value) => { onUpdateRole(value as MemberRole); }}>
              <ListboxButton
                disabled={ability.cannot('update', 'Member')}
                className={clsx(
                  'flex items-center gap-3 rounded-lg bg-bg-secondary py-1 px-4 justify-between text-md text-text-primary',
                  'focus:not-data-focus:outline-none data-focus:outline-2 data-focus:-outline-offset-2 data-focus:outline-white/25',
                  `${ability.can('update', 'Member') && "hover:cursor-pointer hover:bg-bg-tertiary"}`
                )}
              >
                {selectedRole.charAt(0).toUpperCase() + selectedRole.slice(1)}
                {
                  ability.can('update', 'Member') &&
                  <ChevronDownIcon
                    className="group pointer-events-none  size-4"
                    aria-hidden="true"
                  />
                }
              </ListboxButton>
              <ListboxOptions
                anchor="bottom"
                transition
                className={clsx(
                  'w-(--button-width) rounded-lg bg-bg-secondary border-1 border-border-primary [--anchor-gap:--spacing(1)] focus:outline-none',
                  'transition duration-100 ease-in data-leave:data-closed:opacity-0'
                )}

              >
                <ListboxOption key={0} value="editor" className="group flex cursor-default items-center gap-2 px-3 py-1.5 select-none data-focus:bg-bg-tertiary">
                  <CheckIcon className="invisible size-4 group-data-selected:visible" />
                  Editor
                </ListboxOption>
                <ListboxOption key={1} value="viewer" className="group flex cursor-default items-center gap-2 px-3 py-1.5 select-none data-focus:bg-bg-tertiary">
                  <CheckIcon className="invisible size-4 group-data-selected:visible" />
                  Viewer
                </ListboxOption>
              </ListboxOptions>
            </Listbox>
          }

          <button
            aria-label={`Options for ${member.user.username}`}
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            onClick={(e) => {
              e.stopPropagation();
              setIsMenuOpen(prev => !prev);
            }}
            className="bg-bg-secondary hover:bg-bg-tertiary hover:cursor-pointer w-fit h-fit p-2 rounded-lg"
          >
            <EllipsisVertical size={18} />
          </button>
        </span>

        <AnimatePresence>
          {isMenuOpen &&
            <motion.div
              className="absolute right-0 top-full mt-2 w-32 bg-bg-primary border border-border-transparent shadow-md rounded-xl z-10 overflow-hidden"
              initial={{ opacity: 0, scale: 0.95, y: 4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 4 }}
              transition={{ duration: 0.12 }}
            >
              {/* Host-only, matching the backend's Member:delete rule; the host can't be removed */}
              {member.member_role !== "host" &&
                <Can I='delete' a='Member'>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      openRemoveConfirm();
                    }}
                    className="w-full flex items-center rounded-b-xl gap-2 px-3 py-2 text-sm font-medium text-text-danger hover:bg-bg-secondary hover:cursor-pointer"
                  >
                    <Trash2 size={16} />
                    Remove
                  </button>
                </Can>
              }
            </motion.div>
          }
        </AnimatePresence>
      </div>

      {/* Portaled to <body>: the panel's transform would otherwise trap this fixed modal inside it */}
      {isConfirmRemoveOpen && createPortal(
        <AnimatePresence>
          <motion.div
            key="remove-member-backdrop"
            className="fixed inset-0 bg-black/60 z-50"
            onClick={closeRemoveConfirm}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
          />
          <motion.div
            key="remove-member-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={`remove-member-title-${member.user.id}`}
            className="fixed top-1/2 left-1/2 z-50 h-fit w-[400px] max-w-[calc(100vw-2rem)] bg-bg-primary border-1 border-border-primary rounded-xl shadow-md overflow-hidden p-4"
            initial={{ opacity: 0, scale: 0.95, x: "-50%", y: "-50%" }}
            animate={{ opacity: 1, scale: 1, x: "-50%", y: "-50%" }}
            exit={{ opacity: 0, scale: 0.95, x: "-50%", y: "-50%" }}
            transition={{ duration: 0.15 }}
          >
            <section className="flex flex-col gap-6 w-full">
              <div className="flex w-full justify-between">
                <header>
                  <h2 id={`remove-member-title-${member.user.id}`} className="text-xl font-medium">Remove participant?</h2>
                  <p className="text-text-secondary text-md">They&apos;ll lose access until you invite them again</p>
                </header>
                <button onClick={closeRemoveConfirm} aria-label="Dismiss" className="hover:cursor-pointer hover:bg-bg-tertiary bg-bg-secondary rounded-md p-2 w-fit h-fit"><X strokeWidth={3} size={16} /></button>
              </div>

              <div className="flex items-center gap-3 p-3 bg-bg-secondary rounded-md">
                {member.user.image_url &&
                  <Image width={32} height={32} className="rounded-full" alt="" src={member.user.image_url} />
                }
                <div className="flex flex-col">
                  <p className="text-text-primary text-md">{member.user.username}</p>
                  <p className="text-text-secondary text-xs">{member.user.first_name + ' ' + member.user.last_name}</p>
                </div>
              </div>

              {removeError && <p role="alert" className="text-text-danger text-sm">{removeError}</p>}

              <div className="flex gap-4">
                <button onClick={closeRemoveConfirm} disabled={isRemoving} className="bg-bg-secondary hover:bg-bg-tertiary hover:cursor-pointer w-full py-2 px-4 rounded-lg disabled:opacity-50">Cancel</button>
                <button
                  onClick={onRemoveMember}
                  disabled={isRemoving}
                  className="bg-bg-danger text-white hover:opacity-90 hover:cursor-pointer w-full py-2 px-4 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isRemoving ? "Removing…" : "Remove"}
                </button>
              </div>
            </section>
          </motion.div>
        </AnimatePresence>,
        document.body,
      )}
    </div>
  )
}

type SortableStopProps = {
  stop: ClientEventStop;
  index: number;
  onSelectStop: (stop: ClientEventStop) => void;
  isSelected: boolean;
  isActive: boolean;
};

function SortableStop({ stop, index, onSelectStop, isSelected, isActive }: SortableStopProps) {
  const ability = useAbility<AppAbility>();

  const id = stop.mapbox_id
  const handleRef = useRef<HTMLButtonElement | null>(null)
  const { ref, isDragging } = useSortable({ id, index, handle: handleRef, disabled: ability.cannot('update', 'Stop') || !stop.id || !stop.fractional_index });

  return (
    <div
      ref={ref}
      onClick={() => onSelectStop(stop)}
      className={
        clsx(
          "bg-bg-secondary border-l-3 h-[108px] transition-colors duration-100 ease-in p-3 flex justify-between gap-1 rounded-lg",
          isSelected ? "border-border-active" : "border-border-transparent",
          ability.can('update', 'Stop') && "hover:cursor-pointer",
          isDragging && 'opacity-50'
        )
      }
    >
      <div className={`flex flex-col justify-between gap-1`}>
        <div className="flex flex-col">
          <h3 className={`text-lg font-semibold transition-colors duration-100 ease-in`}>{stop.name}</h3>
          <p className={`text-md transition-colors duration-100 ease-in`}>{stop.address}</p>
        </div>
        {isActive && (
          <span className="w-fit flex items-center gap-1 bg-bg-active text-text-active text-xs font-medium rounded-md px-2 py-1">
            Active
          </span>
        )}
      </div>
      <button ref={handleRef}>
        <GripVertical size={20} className={clsx("my-auto", ability.can('update', 'Stop') ? "hover:cursor-pointer" : "text-text-secondary/50")} />
      </button>
    </div>
  )
}