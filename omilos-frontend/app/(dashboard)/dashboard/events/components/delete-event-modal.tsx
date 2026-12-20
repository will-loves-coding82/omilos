"use client";

import { useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { TriangleAlert, X } from "lucide-react";
import { ClientEvent } from "@/app/types/client-types";
import { BodyPortal } from "@/app/components/body-portal";

type DeleteEventModalProps = {
  event: ClientEvent | null; // the event to delete; null closes the modal
  onClose: () => void;
  // Deletes the event and throws if that fails. On success the caller closes the modal or
  // navigates away, so the modal stays in its "Deleting..." state until then.
  onConfirm: (event: ClientEvent) => Promise<void>;
};

export function DeleteEventModal({ event, onClose, onConfirm }: DeleteEventModalProps) {
  return (
    <BodyPortal>
      <AnimatePresence>
        {/* Mounted only while open, so the typed name and error reset each time */}
        {event && <DeleteEventDialog key={event.id} event={event} onClose={onClose} onConfirm={onConfirm} />}
      </AnimatePresence>
    </BodyPortal>
  );
}

// Ignores differences the user can't see or control: browsers collapse repeated spaces when
// showing the title, and phone keyboards replace straight quotes with curly ones.
function normalizeName(name: string) {
  return name
    .normalize("NFC")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function DeleteEventDialog({ event, onClose, onConfirm }: DeleteEventModalProps & { event: ClientEvent }) {
  const [typedName, setTypedName] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isNameConfirmed = normalizeName(typedName) === normalizeName(event.title);

  function dismiss() {
    if (!isDeleting) onClose();
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isNameConfirmed || isDeleting) return;

    setIsDeleting(true);
    setError(null);
    try {
      await onConfirm(event);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete event");
      setIsDeleting(false);
    }
  }

  return (
    <>
      {/* Darkens the background and allows the user to dismiss the modal by clicking outside it */}
      <motion.div
        className="fixed inset-0 bg-black/60 z-50"
        onClick={dismiss}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.15 }}
      />

      <motion.div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-event-title"
        aria-describedby="delete-event-warning"
        className="fixed top-1/2 left-1/2 z-50 h-fit w-[400px] max-w-[calc(100vw-2rem)] bg-bg-primary border-1 border-border-primary rounded-xl shadow-md overflow-hidden p-4"
        initial={{ opacity: 0, scale: 0.95, x: "-50%", y: "-50%" }}
        animate={{ opacity: 1, scale: 1, x: "-50%", y: "-50%" }}
        exit={{ opacity: 0, scale: 0.95, x: "-50%", y: "-50%" }}
        transition={{ duration: 0.15 }}
      >
        <form onSubmit={onSubmit} className="flex flex-col gap-6 w-full">
          <div className="flex w-full justify-between">
            <header>
              <h2 id="delete-event-title" className="text-xl font-medium">Delete Event?</h2>
              <p className="text-text-secondary text-md">This action cannot be undone</p>
            </header>

            <button type="button" onClick={dismiss} disabled={isDeleting} aria-label="Dismiss" className="hover:cursor-pointer hover:bg-bg-tertiary bg-bg-secondary rounded-md p-2 w-fit h-fit disabled:opacity-50"><X strokeWidth={3} size={16} /></button>
          </div>

          <div className="flex w-full gap-4 p-3 bg-bg-danger/20 rounded-md">
            <TriangleAlert size={24} className="text-text-danger shrink-0" />
            <p id="delete-event-warning" className="text-text-danger min-w-0 break-words">
              {event.title} and all of its stops and participants will be removed for everyone
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <label htmlFor="delete-event-name" className="text-text-secondary text-sm break-words">
              Type <span className="font-medium text-text-primary">{event.title}</span> to confirm
            </label>
            <input
              id="delete-event-name"
              autoFocus
              value={typedName}
              onChange={(e) => setTypedName(e.target.value)}
              disabled={isDeleting}
              className="bg-bg-secondary w-full rounded-md py-2 px-4 disabled:opacity-60"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
            />
          </div>

          {error && <p role="alert" className="text-text-danger text-sm">{error}</p>}

          <div className="flex gap-4">
            <button type="button" onClick={dismiss} disabled={isDeleting} className="bg-bg-secondary hover:bg-bg-tertiary hover:cursor-pointer w-full py-2 text-sm px-4 rounded-md disabled:opacity-50">Cancel</button>
            <button
              type="submit"
              disabled={!isNameConfirmed || isDeleting}
              className="bg-bg-danger text-white hover:opacity-90 hover:cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed w-full py-2 text-sm px-4 rounded-md"
            >
              {isDeleting ? "Deleting..." : "Delete"}
            </button>
          </div>
        </form>
      </motion.div>
    </>
  );
}
