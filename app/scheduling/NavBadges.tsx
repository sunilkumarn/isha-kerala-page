"use client";

import { createContext, useContext, useEffect } from "react";

/* The sub-bar is drawn by the layout from the one menu definition (lib/navTree). A page that has counts for its tabs (Creatives,
   Communication) hands them here, keyed by the tab's href; it never draws a tab strip of its own. */

export type Badges = Record<string, number>;
export const NavBadgeContext = createContext<(b: Badges) => void>(() => {});

/** Show these counts on the sub-bar while the page is open. */
export function useNavBadges(b: Badges) {
  const set = useContext(NavBadgeContext);
  const key = JSON.stringify(b);
  useEffect(() => {
    set(JSON.parse(key) as Badges);
    return () => set({});
  }, [key, set]);
}
