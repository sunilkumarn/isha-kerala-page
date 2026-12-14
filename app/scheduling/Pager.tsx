"use client";

import { useEffect, useRef, useState } from "react";

export const PAGE_SIZES = [15, 30, 50];

/** The page size a person picked, remembered in this browser. */
export function usePageSize(): [number, (n: number) => void] {
  const [n, setN] = useState(15);
  useEffect(() => {
    try { const v = Number(localStorage.getItem("sch.pagesize")); if (PAGE_SIZES.includes(v)) setN(v); } catch { /* the default stays */ }
  }, []);
  const set = (v: number) => { setN(v); try { localStorage.setItem("sch.pagesize", String(v)); } catch { /* not remembered */ } };
  return [n, set];
}

/** Filters and the page number kept in the address, so Back returns to the same place. Reads once, writes without adding history. */
export function useUrlState<T extends Record<string, string>>(defaults: T): [T, (patch: Partial<T>) => void, () => void, boolean] {
  const read = (): T => {
    const out = { ...defaults } as Record<string, string>;
    try { const sp = new URLSearchParams(window.location.search); for (const k of Object.keys(defaults)) { const v = sp.get(k); if (v !== null) out[k] = v; } } catch { /* defaults */ }
    return out as T;
  };
  const [vals, setVals] = useState<T>(read);
  const write = (next: T) => {
    try {
      const sp = new URLSearchParams(window.location.search);
      for (const k of Object.keys(defaults)) { if (next[k] !== defaults[k]) sp.set(k, next[k]); else sp.delete(k); }
      const qs = sp.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
    } catch { /* the address is only a convenience */ }
  };
  // The address is written after the state has changed, never inside the state updater: an updater can run while the page renders, and the address change then updates Next.js mid-render.
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } write(vals); }, [vals]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<T>) => setVals((prev) => ({ ...prev, ...patch }) as T);
  const clear = () => setVals(() => ({ ...defaults }));
  const active = Object.keys(defaults).some((k) => k !== "p" && vals[k] !== defaults[k]);
  return [vals, set, clear, active];
}

/** One pager for every list: the count, the page size, Previous and Next, always above the list. */
export default function Pager({ total, page, size, onPage, onSize, label }: { total: number; page: number; size: number; onPage: (p: number) => void; onSize?: (n: number) => void; label: string }) {
  const pages = Math.max(1, Math.ceil(total / size));
  const cur = Math.min(page, pages - 1);
  const from = total ? cur * size + 1 : 0;
  const to = Math.min(total, cur * size + size);
  // A list that fits on one page needs no count, page size or Previous and Next: the tab or heading already says how many.
  if (total > 0 && total <= Math.min(size, PAGE_SIZES[0])) return null;
  return (
    <div className="rqpg">
      <span className="sub">{total ? `Showing ${from} to ${to} of ${total} ${label}` : `No ${label}`}</span>
      <div className="acts pg pgr">
        {onSize && (
          <select aria-label="Per page" value={size} onChange={(e) => { onSize(Number(e.target.value)); onPage(0); }} style={{ width: "auto", minHeight: 34 }}>
            {PAGE_SIZES.map((n) => <option key={n} value={n}>{n} per page</option>)}
          </select>
        )}
        <button className="o" disabled={cur <= 0} onClick={() => onPage(cur - 1)}>Previous</button>
        <button className="o" disabled={cur >= pages - 1} onClick={() => onPage(cur + 1)}>Next</button>
      </div>
    </div>
  );
}
