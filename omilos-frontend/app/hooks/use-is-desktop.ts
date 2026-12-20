"use client";

import { useSyncExternalStore } from "react";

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
export function useIsDesktop() {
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
