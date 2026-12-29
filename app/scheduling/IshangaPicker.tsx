"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Ic } from "./Icons";
import type { PickGroup } from "@/lib/ishangaSheet";

export type PickItem = { id: string; name: string; group: PickGroup; note?: string; /** A quiet line under the name (travel days). Never stops the choice. */ under?: string };

// In this order. "here", "differ" and "busy" come from the Ishanga calendar sheet; the rest from the app's own plans and requests.
const GROUPS: { k: PickGroup; label: string }[] = [
  { k: "here", label: "Planned at this centre" },
  { k: "this", label: "Planned for this program" },
  { k: "free", label: "Free on these dates" },
  { k: "differ", label: "Plan and sheet differ" },
  { k: "busy", label: "Busy in the Ishanga sheet" },
  { k: "else", label: "Planned for something else" },
  { k: "taken", label: "Confirmed for another program" },
];

/** Picks an Ishanga or Hatha teacher from one grouped list inside the card.
 *  The plan note sits in its own column, so a long name is never cut off. Names confirmed for another program are shown but cannot be picked. */
export default function IshangaPicker({ label, value, onChange, items, noneLabel, clearLabel, loading, disabled, caption, groupLabels, startOpen }: {
  label: string; value: string; onChange: (id: string) => void; items: PickItem[]; noneLabel: string; clearLabel: string; loading?: boolean; disabled?: boolean; caption?: string; groupLabels?: Partial<Record<PickGroup, string>>;
  /** Open the list as soon as it shows ("+ Add Ishanga"). */
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(!!startOpen);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<React.CSSProperties | null>(null);
  // The list floats over the card like a select box: placed from the button's position, and flipped upward when there is no room below.
  useLayoutEffect(() => {
    if (!open || !btn.current) { setPos(null); return; }
    const r = btn.current.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12, above = r.top - 12;
    const up = below < 260 && above > below;
    const room = Math.max(160, Math.min(360, up ? above : below));
    setPos(up ? { position: "fixed", left: r.left, width: r.width, bottom: window.innerHeight - r.top + 4, maxHeight: room } : { position: "fixed", left: r.left, width: r.width, top: r.bottom + 4, maxHeight: room });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    // A fixed list would drift if the page scrolled under it, so scrolling outside the list closes it.
    const sc = (e: Event) => { if (box.current && e.target instanceof Node && box.current.contains(e.target)) return; setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    window.addEventListener("scroll", sc, true); window.addEventListener("resize", sc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", sc, true); window.removeEventListener("resize", sc); };
  }, [open]);
  const cur = items.find((x) => x.id === value);
  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => items.filter((x) => !needle || x.name.toLowerCase().includes(needle)), [items, needle]);
  const pickIt = (id: string) => { onChange(id); setOpen(false); setQ(""); };
  return (
    <div className="ikp" ref={box}>
      <button type="button" ref={btn} className="ikb" aria-haspopup="listbox" aria-expanded={open} aria-label={label} disabled={disabled} onClick={() => setOpen(!open)}>
        <span className={cur ? "" : "ph"}>{loading ? "Loading the list…" : cur ? cur.name : noneLabel}</span>
        <Ic n="down" />
      </button>
      {!open && cur && (caption || cur.under) ? <div className="ikc">{[caption, cur.under].filter(Boolean).join(" · ")}</div> : null}
      {open && (
        <div className="ikl" role="listbox" aria-label={label} style={pos ?? { visibility: "hidden" }}>
          {items.length > 12 && <input className="iks" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${label.toLowerCase()}`} aria-label={`Search ${label}`} autoFocus />}
          <div className="iksc">
            {value ? <button type="button" role="option" aria-selected={false} className="ikr" onClick={() => pickIt("")}><span className="ikn">{clearLabel}</span></button> : null}
            {GROUPS.map((g) => {
              const rows = shown.filter((x) => x.group === g.k);
              if (!rows.length) return null;
              return (
                <div key={g.k}>
                  <div className="ikg"><span>{groupLabels?.[g.k] ?? g.label}</span><span>{rows.length}</span></div>
                  {rows.map((x) => (
                    <button key={x.id} type="button" role="option" aria-selected={x.id === value} aria-disabled={g.k === "taken"} disabled={g.k === "taken"}
                      className={`ikr${x.id === value ? " sel" : ""}${g.k === "taken" ? " dis" : ""}`} onClick={() => pickIt(x.id)}>
                      <span className="ikn">{x.name}{x.under ? <small className="iku">{x.under}</small> : null}</span>
                      {x.note ? <span className="ikt">{x.note}</span> : null}
                      {x.id === value ? <Ic n="check" /> : null}
                    </button>
                  ))}
                </div>
              );
            })}
            {!shown.length && <div className="ikg">No match</div>}
          </div>
        </div>
      )}
    </div>
  );
}
