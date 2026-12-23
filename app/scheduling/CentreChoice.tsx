"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { cached, invalidate } from "@/lib/refcache";
import { Ic } from "./Icons";
import { CONTACT_COLS, CONTACT_DEFAULT, centreParam, contactCells, contactGroups, countByCentre, resolveCentre, viewFilter, type ContactRow, type MyCentre } from "@/lib/scheduling";
import { loadContactSetups } from "./contactGroups";

const todayIst = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);

/** Which list a count is for. */
export type CentreTab = "requests" | "venues" | "contacts";
type Ctx = {
  mine: MyCentre[];          // the person's own centres, by name
  sel: string;               // a centre id, or "all"
  setSel: (v: string) => void;
  counts: Partial<Record<CentreTab, Record<string, number>>>;
  recount: (tab: CentreTab) => void;
  ready: boolean;            // the person's centres and the choice are known; lists wait for it so they read once
};
const CentreCtx = createContext<Ctx>({ mine: [], sel: "all", setSel: () => {}, counts: {}, recount: () => {}, ready: false });
export const useCentreChoice = () => useContext(CentreCtx);

const STORE = "sch.centre";
const readStored = () => { try { return localStorage.getItem(STORE) ?? ""; } catch { return ""; } };
const writeStored = (v: string) => { try { if (v) localStorage.setItem(STORE, v); else localStorage.removeItem(STORE); } catch { /* the address still carries it */ } };
export const tabOf = (path: string): CentreTab | null => (path === "/scheduling" ? "requests" : path.startsWith("/scheduling/venues") ? "venues" : path.startsWith("/scheduling/contacts") ? "contacts" : null);

/** One read per list of the rows' centre ids (the database limits it to the person's centres), counted here; kept for the session. */
async function readCounts(tab: CentreTab, ids: string[]): Promise<Record<string, number>> {
  if (!ids.length) return {};
  if (tab === "requests") {
    // Counted for the default view (upcoming and recent), the one the person sees first; filtered in the query like the list.
    const r = await supabase.from("requests").select("city_id").in("city_id", ids).not("status", "in", "(Archived,Central)").or(viewFilter("current", todayIst())).limit(5000);
    if (r.error) throw new Error(r.error.message);
    return countByCentre((r.data ?? []) as { city_id: string }[]);
  }
  if (tab === "venues") {
    const r = await supabase.from("venues").select("city_id").in("city_id", ids).or("active.is.null,active.eq.true").limit(5000);
    if (r.error) throw new Error(r.error.message);
    return countByCentre((r.data ?? []) as { city_id: string }[]);
  }
  // Contacts: as many as the page lists (one number per contact row some program uses, the default, plus numbers for a place).
  const [r, setups] = await Promise.all([supabase.from("contacts").select(CONTACT_COLS).in("city_id", ids).limit(3000), loadContactSetups()]);
  if (r.error) throw new Error(r.error.message);
  const shown = new Set([...contactGroups(setups), CONTACT_DEFAULT]);
  const { cell, placed } = contactCells((r.data ?? []) as ContactRow[]);
  const n: Record<string, number> = {};
  Object.entries(cell).forEach(([k, c]) => { if (shown.has(k.slice(k.indexOf("|") + 1))) n[c.city_id] = (n[c.city_id] ?? 0) + 1; });
  Object.entries(placed).forEach(([k, v]) => { n[k] = (n[k] ?? 0) + v.length; });
  return n;
}

/** Holds the centre choice for a centre coordinator. The address (?centre=<slug or id>) wins, then what this browser chose last;
 *  a value that is not one of the person's centres falls back to all. The choice goes back into the address on every page change. */
export function CentreChoiceProvider({ ids, pathname, children }: { ids: string[]; pathname: string; children: React.ReactNode }) {
  const key = ids.join(",");
  const [mine, setMine] = useState<MyCentre[]>([]);
  const [sel, setSelState] = useState("all");
  const [ready, setReady] = useState(false);
  const [counts, setCounts] = useState<Ctx["counts"]>({});

  useEffect(() => {
    let on = true;
    const list = key ? key.split(",") : [];
    if (!list.length) { setReady(true); return; }
    cached(`my-centres-${key}`, async () => {
      const r = await supabase.from("cities").select("id, name, slug").in("id", list).order("name");
      if (r.error) throw new Error(r.error.message);
      return (r.data ?? []) as MyCentre[];
    }).then((m) => {
      if (!on) return;
      setMine(m);
      const fromUrl = new URLSearchParams(window.location.search).get("centre");
      setSelState(resolveCentre(fromUrl ?? readStored(), m));
      setReady(true);
    }, () => { if (on) setReady(true); });
    return () => { on = false; };
  }, [key]);

  // The address always shows the choice, on each of the three pages.
  useEffect(() => {
    if (!ready || !tabOf(pathname)) return;
    try {
      const u = new URL(window.location.href);
      const p = centreParam(sel, mine);
      if (p) u.searchParams.set("centre", p); else u.searchParams.delete("centre");
      if (u.href !== window.location.href) window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
    } catch { /* the stored choice is enough */ }
  }, [ready, sel, mine, pathname]);

  const setSel = useCallback((v: string) => {
    const s = resolveCentre(v, mine);
    setSelState(s);
    writeStored(centreParam(s, mine));
  }, [mine]);

  const tab = tabOf(pathname);
  const load = useCallback((t: CentreTab) => {
    if (mine.length < 2) return;
    const list = mine.map((m) => m.id);
    cached(`cc-count-${t}-${t === "requests" ? todayIst() + "-" : ""}${list.join(",")}`, () => readCounts(t, list), 30 * 60 * 1000)
      .then((c) => setCounts((o) => ({ ...o, [t]: c })), () => { /* the chips show without counts */ });
  }, [mine]);
  useEffect(() => { if (tab) load(tab); }, [tab, load]);
  const recount = useCallback((t: CentreTab) => { invalidate(`cc-count-${t}-`); load(t); }, [load]);

  const value = useMemo(() => ({ mine, sel, setSel, counts, recount, ready }), [mine, sel, setSel, counts, recount, ready]);
  return <CentreCtx.Provider value={value}>{children}</CentreCtx.Provider>;
}

/** The centre chips under the main menu: only for a person with more than one centre. More than six centres: one dropdown, styled the same. */
export function CentreChips({ pathname }: { pathname: string }) {
  const { mine, sel, setSel, counts } = useCentreChoice();
  const tab = tabOf(pathname);
  if (!tab || mine.length < 2) return null;
  const c = counts[tab];
  const total = c ? Object.values(c).reduce((a, b) => a + b, 0) : null;
  const opts: [string, string, number | null | undefined][] = [["all", "All my centres", total], ...mine.map((m) => [m.id, m.name, c ? c[m.id] ?? 0 : null] as [string, string, number | null])];
  return (
    <div className="ccbar" role="group" aria-label="Centre">
      <div className="inr">
        {mine.length > 6 ? (
          <label className="ccchip on ccsel"><span className="sr">Centre</span>
            <select value={sel} onChange={(e) => setSel(e.target.value)} aria-label="Centre">
              {opts.map(([id, name, n]) => <option key={id} value={id}>{name}{typeof n === "number" ? ` (${n})` : ""}</option>)}
            </select>
          </label>
        ) : opts.map(([id, name, n]) => (
          <button key={id} type="button" className={`ccchip${sel === id ? " on" : ""}`} aria-pressed={sel === id} onClick={() => setSel(id)}>
            {name}{typeof n === "number" ? <i>{n}</i> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The New request button for a centre coordinator: it carries the chosen centre, so the form starts with it. */
export function CentreNewRequest({ on, go }: { on: boolean; go: (href: string) => void }) {
  const { sel, mine } = useCentreChoice();
  const p = sel !== "all" && mine.some((m) => m.id === sel) ? `?centre=${encodeURIComponent(sel)}` : "";
  return <button className={`tcta${on ? " on" : ""}`} onClick={() => go(`/scheduling/new${p}`)}><Ic n="plus" />New request</button>;
}
