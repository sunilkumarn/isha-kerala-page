"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { CHIP_FILTERS, type ChipFilter } from "@/lib/ishangaSheet";
import { Ic } from "./Icons";
import StateIcon, { NeqIcon } from "./ishangas/StateIcon";

/** The pencil: planned in the app only. */
export const pencil = <svg className="chi" viewBox="0 0 24 24" aria-hidden="true"><path vectorEffect="non-scaling-stroke" d="M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4M13.5 6.5l4 4" /></svg>;
const icon = (f: { k: ChipFilter }) => (f.k === "unassigned" ? <Ic n="person" /> : f.k === "norequest" ? <StateIcon s="nq" /> : f.k === "received" ? <StateIcon s="rr" /> : f.k === "confirmed" ? <StateIcon s="cf" /> : f.k === "apponly" ? pencil : <NeqIcon />);

/** The Filter button and its overlay, the same on the Ishanga calendar and the Program calendar (the Requests screen's markup and classes: a
 *  bottom sheet on phones, a popover on desktop). icons: the chips carry these icons. n: how many are on. children: more groups under the list. */
export default function CalendarFilter({ what, icons, show, counts, n, open, setOpen, toggle, clear, children }: {
  what: "chips" | "programs"; icons?: boolean; show: ChipFilter[]; counts: Record<ChipFilter, number>; n: number; open: boolean; setOpen: (v: boolean) => void;
  toggle: (k: ChipFilter) => void; clear: () => void; children?: ReactNode;
}) {
  const btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  const shut = useRef(setOpen);
  useEffect(() => { shut.current = setOpen; });
  // Escape closes it, focus starts on its first toggle and goes back to the Filter button.
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>(".fsb, button")?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); shut.current(false); btn.current?.focus(); } };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open]);
  const done = () => { setOpen(false); btn.current?.focus(); };
  return (
    <div className="igfltw">
      <button type="button" ref={btn} className={`igkbtn igfbtn${open || n ? " on" : ""}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Ic n="filter" />Filter{n > 0 && <i className="igdot igfn" aria-label={`${n} on`}>{n}</i>}
      </button>
      {open && (
        <div className="mfs igflt" role="dialog" aria-modal="true" aria-label="Filter">
          <div className="mfsb" onClick={() => setOpen(false)} />
          <div className="mfsp" ref={box}>
            <div className="mfsh"><b>Filter</b><button type="button" className="mfsx" onClick={done} aria-label="Close">&times;</button></div>
            <div className="mfl"><span>Show {what} that are</span>
              <span className="mfc igfltc">
                {CHIP_FILTERS.map((f) => (
                  <button key={f.k} type="button" className={`fsb${show.includes(f.k) ? " on" : ""}`} aria-pressed={show.includes(f.k)} onClick={() => toggle(f.k)}>
                    {icons && <i className="igki" aria-hidden="true">{icon(f)}</i>}
                    <span className="igfl1">{f.label}</span><span className="fcn">{counts[f.k]}</span>
                  </button>
                ))}
              </span>
            </div>
            {children}
            <div className="mfsf">
              <button type="button" className="o" disabled={!n} onClick={clear}>Clear</button>
              <button type="button" className="mfdn" onClick={done}>Done</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
