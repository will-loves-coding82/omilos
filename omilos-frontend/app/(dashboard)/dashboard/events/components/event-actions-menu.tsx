"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { AnimatePresence, motion } from "motion/react";
import { Ellipsis, SquareArrowOutUpRight, Trash2, UserGroup, X } from "lucide-react";
import clsx from "clsx";
import { ClientEvent } from "@/app/types/client-types";

type EventActionsMenuProps = {
  event: ClientEvent,
  isHost: boolean, // only hosts can delete an event
  onView: () => void,
  onDelete: () => void,
  placement: "above" | "below", // which side of the trigger the menu opens on
}

// The ⋯ menu shared by the grid card and the list row, along with the members modal it opens
export function EventActionsMenu({ event, isHost, onView, onDelete, placement }: EventActionsMenuProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isMembersModalOpen, setIsMembersModalOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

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

  const offset = placement === "above" ? 4 : -4;

  return (
    <>
      <EventMembersModal event={event} isOpen={isMembersModalOpen} onClose={() => setIsMembersModalOpen(false)} />

      <div ref={menuRef} className="relative">
        <button
          onClick={(e) => {
            e.stopPropagation();
            setIsMenuOpen(prev => !prev);
          }}
          aria-label="Event options"
          aria-expanded={isMenuOpen}
          className="bg-bg-secondary hover:bg-bg-tertiary hover:cursor-pointer shadow-md p-1 rounded-md"
        >
          <Ellipsis size={18} />
        </button>

        <AnimatePresence>
          {isMenuOpen && (
            <motion.div
              className={clsx(
                "absolute right-0 w-44 bg-bg-primary border border-border-transparent shadow-md rounded-xl z-10 overflow-hidden",
                placement === "above" ? "bottom-full mb-2" : "top-full mt-2"
              )}
              initial={{ opacity: 0, scale: 0.95, y: offset }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: offset }}
              transition={{ duration: 0.12 }}
            >
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMenuOpen(false);
                  setIsMembersModalOpen(true);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-sm font-medium text-text-secondary hover:bg-bg-secondary hover:cursor-pointer"
              >
                <UserGroup size={16} />
                Members
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onView();
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-sm font-medium text-text-secondary hover:bg-bg-secondary hover:cursor-pointer"
              >
                <SquareArrowOutUpRight size={16} />
                View details
              </button>
              {isHost &&
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMenuOpen(false);
                    onDelete();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-sm font-medium text-text-danger hover:bg-bg-secondary hover:cursor-pointer"
                >
                  <Trash2 size={16} />
                  Delete
                </button>
              }
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  )
}


function EventMembersModal({ event, isOpen, onClose }: { event: ClientEvent, isOpen: boolean, onClose: () => void }) {
  return (
    <AnimatePresence>
      {isOpen &&
        <>
          {/* Darkens the background and allows the user to dismiss the modal by clicking outside it */}
          <motion.div
            className="fixed inset-0 bg-black/50 z-40"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
          />

          <motion.div
            className="fixed top-1/2 left-1/2 z-50 flex flex-col gap-8 h-[500px] w-[calc(100%-2rem)] max-w-[500px] bg-bg-primary border border-border-transparent shadow-md rounded-xl overflow-hidden px-5 sm:px-8 py-6"
            initial={{ opacity: 0, scale: 0.95, x: "-50%", y: "-50%" }}
            animate={{ opacity: 1, scale: 1, x: "-50%", y: "-50%" }}
            exit={{ opacity: 0, scale: 0.95, x: "-50%", y: "-50%" }}
            transition={{ duration: 0.15 }}
          >
            <header className="flex items-center justify-between gap-3 w-full">
              <h2 className="text-lg sm:text-2xl font-medium">Event Members</h2>
              <button type="button" onClick={onClose} aria-label="Dismiss" className="hover:cursor-pointer hover:bg-bg-tertiary bg-bg-secondary rounded-md p-2 w-fit h-fit shrink-0">
                <X strokeWidth={3} size={16} />
              </button>
            </header>

            <ul className="flex flex-1 flex-col gap-4 min-h-0 overflow-y-auto">
              {event.members.map(member => (
                <li className="flex justify-between items-center w-full" key={member.user.id}>
                  <div className="flex gap-2 min-w-0">
                    <div className="w-[24px] h-[24px] pt-1 shrink-0">
                      <Image
                        width={24}
                        height={24}
                        className="rounded-full"
                        alt="user profile"
                        src={member.user.image_url!}
                      />
                    </div>

                    <div className="flex flex-col min-w-0">
                      <p className="text-text-primary text-md truncate">{member.user.username}</p>
                      <p className="text-text-secondary text-sm truncate">{member.user.email}</p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </motion.div>
        </>
      }
    </AnimatePresence>
  )
}
