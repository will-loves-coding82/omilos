"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

const subscribe = () => () => {};

/**
 * Renders children directly under <body>, so a modal's backdrop covers the whole screen.
 * Inside the page, a parent's stacking context would leave the header and sidebar on top.
 * Keep it mounted and put <AnimatePresence> inside, so exit animations can still play.
 */
export function BodyPortal({ children }: { children: ReactNode }) {
  // There is no document.body during server rendering, so render nothing until hydrated
  const isClient = useSyncExternalStore(subscribe, () => true, () => false);
  return isClient ? createPortal(children, document.body) : null;
}
