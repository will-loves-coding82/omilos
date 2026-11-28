"use client";

import Image from "next/image";
import clsx from "clsx";
import { Mail, MapPin, MapPinOff, X } from "lucide-react";
import type { ClientEventMember } from "@/app/types/client-types";
import type { MemberLocation } from "../details/member-location-markers";

export type MemberDetailsSidePanelProps = {
  member: ClientEventMember;
  location: MemberLocation | undefined;
  isOpen: boolean;
  onDismiss: () => void;
  onLocate: () => void;
};

const RSVP_LABELS: Record<ClientEventMember["rsvp_status"], { label: string; className: string }> = {
  accepted: { label: "Going", className: "bg-bg-success text-text-success" },
  pending: { label: "Invite pending", className: "bg-bg-tertiary/50 text-text-secondary" },
  declined: { label: "Declined", className: "bg-bg-danger/20 text-text-danger" },
};

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

// "just now", "3 min ago": relative to when we received the position
function formatUpdatedAgo(receivedAt: number) {
  const minutes = Math.floor((Date.now() - receivedAt) / 60_000);
  return minutes < 1 ? "just now" : `${minutes} min ago`;
}

/** Right-side drawer with basic info about a participant and their live location status. */
export default function MemberDetailsSidePanel({ member, location, isOpen, onDismiss, onLocate }: MemberDetailsSidePanelProps) {
  const { user } = member;
  const fullName = `${user.first_name ?? ""} ${user.last_name ?? ""}`.trim();
  const rsvp = RSVP_LABELS[member.rsvp_status];

  return (
    <aside
      aria-label="Participant details"
      inert={!isOpen}
      className={clsx(
        "absolute z-20 flex flex-col bg-bg-primary transition-transform duration-300 ease-out",
        // Mobile: half-height bottom sheet that slides up, leaving the map (and the member) visible above it
        "inset-x-0 bottom-0 h-1/2 rounded-t-2xl shadow-[0_-4px_12px_rgba(0,0,0,0.12)]",
        isOpen ? "translate-y-0" : "translate-y-full",
        // Desktop: full-height drawer that slides in from the right
        "md:inset-x-auto md:inset-y-0 md:right-0 md:h-auto md:w-[380px] md:rounded-none md:shadow-md md:translate-y-0",
        isOpen ? "md:translate-x-0" : "md:translate-x-full",
      )}
    >
      <div className="flex justify-between w-full shrink-0 border-b-1 p-3 border-border-primary">
        <h3 className="text-lg font-semibold text-text-primary">Participant</h3>
        <button
          onClick={onDismiss}
          aria-label="Close participant details"
          className="bg-button-secondary hover:cursor-pointer hover:bg-bg-tertiary rounded-md p-2 w-fit h-fit flex justify-center items-center"
        >
          <X size={16} strokeWidth={3} />
        </button>
      </div>

      {/* Scrolls on its own so the header stays put in the shorter mobile sheet */}
      <div className="flex-1 gap-3 overflow-y-auto pb-3">
        <div className="flex items-center gap-3 p-3">
          {user.image_url ? (
            <Image width={56} height={56} className="rounded-full" alt="" src={user.image_url} />
          ) : (
            <div className="h-14 w-14 rounded-full bg-bg-tertiary flex items-center justify-center text-lg font-medium text-text-secondary">
              {(user.first_name?.[0] ?? "") + (user.last_name?.[0] ?? "")}
            </div>
          )}
          <div className="flex flex-col min-w-0">
            <p className="text-text-primary text-lg font-medium truncate">{fullName || user.username}</p>
            <p className="text-text-secondary truncate">@{user.username}</p>
          </div>
        </div>

        <div className="flex flex-col gap-2 px-3">
          <div className="bg-bg-secondary w-full rounded-lg flex items-center justify-between p-3">
            <p className="text-text-secondary">Role</p>
            <span className={clsx(
              "text-sm font-medium rounded-lg px-3 py-0.5",
              member.member_role === "host" ? "bg-bg-info text-white" : "bg-bg-tertiary text-text-primary",
            )}>
              {capitalize(member.member_role)}
            </span>
          </div>

          <div className="bg-bg-secondary w-full rounded-lg flex items-center justify-between p-3">
            <p className="text-text-secondary">RSVP</p>
            <span className={clsx("text-xs font-medium rounded-full px-2 py-0.5", rsvp.className)}>{rsvp.label}</span>
          </div>

          {user.email && (
            <a
              href={`mailto:${user.email}`}
              className="bg-bg-secondary hover:bg-bg-tertiary w-full rounded-lg flex items-center justify-between gap-3 p-3"
            >
              <p className="text-text-secondary">Email</p>
              <span className="flex items-center gap-1.5 min-w-0 text-text-primary text-sm">
                <Mail size={14} className="shrink-0" />
                <span className="truncate">{user.email}</span>
              </span>
            </a>
          )}

          <div className="bg-bg-secondary w-full rounded-lg flex items-center justify-between gap-3 p-3">
            <div className="flex items-center gap-2 min-w-0">
              {location ? <MapPin size={16} className="text-text-active shrink-0" /> : <MapPinOff size={16} className="text-text-secondary shrink-0" />}
              <div className="flex flex-col min-w-0">
                <p className="text-text-primary text-sm">{location ? "Sharing location" : "Not sharing location"}</p>
                {location && <p className="text-text-secondary text-xs">Updated {formatUpdatedAgo(location.receivedAt)}</p>}
              </div>
            </div>
            {location && (
              <button
                onClick={onLocate}
                className="shrink-0 text-sm rounded-lg px-3 py-1 bg-bg-tertiary hover:opacity-80 hover:cursor-pointer"
              >
                Locate
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
