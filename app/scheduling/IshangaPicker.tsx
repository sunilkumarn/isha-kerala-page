"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Ic } from "./Icons";

export type PickItem = { id: string; name: string; group: "this" | "free" | "else" | "taken"; note?: string };

const GROUPS: { k: PickItem["group"]; label: string }[] = [
  { k: "this", label: "Planned for this program" },
  { k: "free", label: "Free on these dates" },
  { k: "else", label: "Planned for something else" },
  { k: "taken", label: "Confirmed for another program" },
];

/** Picks an Ishanga or Hatha teacher from one grouped list inside the card.
 *  The plan note sits in its own column, so a long name is never cut off. Names confirmed for another program are shown but cannot be picked. */
export default function IshangaPicker({ label, value, onChange, items, noneLabel, loading, disabled, caption }: {
  label: string; value: string; onChange: (id: string) => void; items: PickItem[]; noneLabel: string; loading?: boolean; disabled?: boolean; caption?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const cur = items.find((x) => x.id === value);
  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => items.filter((x) => !needle || x.name.toLowerCase().includes(needle)), [items, needle]);
  const pickIt = (id: string) => { onChange(id); setOpen(false); setQ(""); };
  return (
    <div className="ikp" ref={box}>
      <button type="button" className="ikb" aria-haspopup="listbox" aria-expanded={open} aria-label={label} disabled={disabled} onClick={() => setOpen(!open)}>
        <span className={cur ? "" : "ph"}>{loading ? "Loading the list…" : cur ? cur.name : noneLabel}</span>
        <Ic n="down" />
      </button>
      {!open && cur && caption ? <div className="ikc">{caption}</div> : null}
      {open && (
        <div className="ikl" role="listbox" aria-label={label}>
          {items.length > 12 && <input className="iks" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${label.toLowerCase()}`} aria-label={`Search ${label}`} autoFocus />}
          <div className="iksc">
            <button type="button" role="option" aria-selected={!value} className={`ikr${!value ? " sel" : ""}`} onClick={() => pickIt("")}><span className="ikn">{noneLabel}</span>{!value ? <Ic n="check" /> : null}</button>
            {GROUPS.map((g) => {
              const rows = shown.filter((x) => x.group === g.k);
              if (!rows.length) return null;
              return (
                <div key={g.k}>
                  <div className="ikg"><span>{g.label}</span><span>{rows.length}</span></div>
                  {rows.map((x) => (
                    <button key={x.id} type="button" role="option" aria-selected={x.id === value} aria-disabled={g.k === "taken"} disabled={g.k === "taken"}
                      className={`ikr${x.id === value ? " sel" : ""}${g.k === "taken" ? " dis" : ""}`} onClick={() => pickIt(x.id)}>
                      <span className="ikn">{x.name}</span>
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
