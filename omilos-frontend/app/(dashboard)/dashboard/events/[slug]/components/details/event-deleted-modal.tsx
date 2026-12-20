"use client";

import { AnimatePresence, motion } from "motion/react";
import { Info, RefreshCw } from "lucide-react";
import { BodyPortal } from "@/app/components/body-portal";

type EventDeletedModalProps = {
  eventTitle: string;
  isOpen: boolean;
};

/**
 * Shown when the host deletes the event while we have it open. There's no way to dismiss it,
 * because nothing on the page works once the event is gone.
 */
export function EventDeletedModal({ eventTitle, isOpen }: EventDeletedModalProps) {
  return (
    <BodyPortal>
      <AnimatePresence>
        {isOpen &&
          <>
            <motion.div
              className="fixed inset-0 bg-black/60 z-50"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
            />

            <motion.div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="event-deleted-title"
              aria-describedby="event-deleted-description"
              className="fixed top-1/2 left-1/2 z-50 h-fit w-[400px] max-w-[calc(100vw-2rem)] bg-bg-primary border-1 border-border-primary rounded-xl shadow-md overflow-hidden p-4"
              initial={{ opacity: 0, scale: 0.95, x: "-50%", y: "-50%" }}
              animate={{ opacity: 1, scale: 1, x: "-50%", y: "-50%" }}
              exit={{ opacity: 0, scale: 0.95, x: "-50%", y: "-50%" }}
              transition={{ duration: 0.15 }}
            >
              <section className="flex flex-col gap-8 w-full justify-between">
                <header>
                  <h2 id="event-deleted-title" className="text-xl font-medium">This event was deleted</h2>
                  <p className="text-text-secondary text-md">Refresh to return to your dashboard</p>
                </header>

                <div className="flex w-full gap-4 p-3 bg-bg-secondary rounded-md">
                  <Info size={24} className="text-text-secondary shrink-0" />
                  <p id="event-deleted-description" className="text-text-primary min-w-0 break-words">
                    The host deleted <span className="font-medium">{eventTitle}</span>, so it&apos;s no longer available
                  </p>
                </div>

                <button
                  autoFocus
                  onClick={returnToDashboard}
                  className="flex items-center justify-center gap-2 bg-button-primary text-white hover:cursor-pointer w-full py-2 text-sm px-4 rounded-md"
                >
                  <RefreshCw size={16} />
                  Refresh and return to dashboard
                </button>
              </section>
            </motion.div>
          </>
        }
      </AnimatePresence>
    </BodyPortal>
  );
}

// A full page load rather than router.replace(), so no cached page still lists the deleted
// event. replace() keeps the Back button from returning to the deleted event's URL.
export function returnToDashboard() {
  window.location.replace("/dashboard/events");
}
