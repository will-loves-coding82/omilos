import Link from "next/link";
import { UserX } from "lucide-react";

// Shown when a host removed the user from an event they try to open.
// The event's details aren't shown, since the user no longer has access to them.
export default function RemovedFromEventPage() {
  return (
    <div className="flex h-full w-full items-center justify-center p-4">
      <section className="flex w-[420px] max-w-full flex-col items-center gap-6 rounded-xl border-1 border-border-primary bg-bg-primary p-6 text-center shadow-md">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-bg-secondary">
          <UserX size={24} className="text-text-secondary" />
        </div>

        <header className="flex flex-col gap-1">
          <h1 className="text-xl font-medium text-text-primary">You were removed from this event</h1>
          <p className="text-md text-text-secondary">
            The host removed you from the event, so you can no longer view its stops or participants.
            If you think this was a mistake, ask the host to invite you again.
          </p>
        </header>

        <div className="flex w-full flex-col gap-3 sm:flex-row">
          <Link
            href="/dashboard/invitations"
            className="w-full rounded-md bg-bg-secondary px-4 py-2 text-sm hover:cursor-pointer hover:bg-bg-tertiary"
          >
            View invitations
          </Link>
          <Link
            href="/dashboard/events"
            className="w-full rounded-md bg-button-primary px-4 py-2 text-sm text-text-inverse hover:cursor-pointer hover:opacity-90"
          >
            Back to events
          </Link>
        </div>
      </section>
    </div>
  );
}
