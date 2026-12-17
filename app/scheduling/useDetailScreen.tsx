"use client";

import { useEffect, useRef } from "react";

/** On a phone an open request is its own screen. This locks the page behind it, puts the scroll position back on close,
 *  and takes one history step so the phone's Back button returns to the list. Returns the function that closes it.
 *  Wider screens are left alone. */
export function useDetailScreen(openId: string, setOpen: (id: string) => void) {
  const cur = useRef(openId);
  cur.current = openId;
  useEffect(() => {
    if (!openId || typeof window === "undefined" || !window.matchMedia("(max-width:719px)").matches) return;
    const bar = document.querySelector(".sch .bar") as HTMLElement | null;
    const root = document.querySelector(".sch") as HTMLElement | null;
    if (bar && root) root.style.setProperty("--barh", `${bar.offsetHeight}px`);
    const y = window.scrollY;
    const html = document.documentElement, body = document.body;
    const was = [html.style.overflow, body.style.overflow];
    window.scrollTo(0, 0);
    html.style.overflow = "hidden"; body.style.overflow = "hidden";
    try { window.history.pushState({ ...(window.history.state ?? {}), rq: 1 }, ""); } catch { /* the address is unchanged either way */ }
    const h = () => { if (cur.current) setOpen(""); };
    window.addEventListener("popstate", h);
    return () => {
      window.removeEventListener("popstate", h);
      html.style.overflow = was[0]; body.style.overflow = was[1];
      window.scrollTo(0, y);
    };
  }, [openId, setOpen]);
  return () => { if (typeof window !== "undefined" && window.history.state?.rq) window.history.back(); else setOpen(""); };
}

/** The ‹ button in the header of an open request. Only phones show it. */
export function DetailBack({ onBack }: { onBack: () => void }) {
  return <button type="button" className="mback" aria-label="Back to the list" onClick={(e) => { e.stopPropagation(); onBack(); }}>&#8249;</button>;
}
