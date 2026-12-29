"use client";

import { Fragment, useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { ACTIVE_STATUSES, isoAddDays, labelForRequest, onCalendar } from "@/lib/scheduling";
import {
  CAL_DAYS, CHIP_FILTERS, blockFilterKeys, blockPeople, blockSpan, canSyncRoles, chipInk, clearedDays, isProgramBlock, isTravelDay, isUnassigned, matchesAny, parseShow,
  type Block, type ChipFilter, type SyncNotice,
} from "@/lib/ishangaSheet";
import { supabase } from "@/lib/supabase";
import { cached } from "@/lib/refcache";
import { loadCalendarData, withVolunteer, type CalendarData } from "@/lib/calendarData";
import { useMe } from "../MeContext";
import { Ic } from "../Icons";
import CalendarFilter from "../CalendarFilter";
import ProgramSheet, { type SheetStart } from "../ProgramSheet";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONF = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = (n: number) => String(n).padStart(2, "0");

/** The Program calendar: one row per date, every program of an Ishanga or a volunteer as a block on its dates. The scheduling team and admins only. */
export default function ProgramCalendar() {
  const me = useMe();
  const may = canSyncRoles(me?.roles);
  const [data, setData] = useState<CalendarData | null>(null);
  const [open, setOpen] = useState<SheetStart | null>(null);
  const [q, setQ] = useState(""), [toast, setToast] = useState("");
  const [today] = useState(() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; });
  const last = isoAddDays(today, CAL_DAYS - 1);
  // The Filter button, as on the Ishanga calendar and kept in the address the same way (?show=…). Several: a program matching any of them stays.
  const [show, setShowRaw] = useState<ChipFilter[]>([]), [fltOpen, setFltOpen] = useState(false);
  const [notices, setNotices] = useState<SyncNotice[] | null>(null), [inApp, setInApp] = useState<Set<string>>(new Set());
  const load = useCallback(async () => {
    const [d, n] = await Promise.all([
      loadCalendarData(today, last),
      supabase.from("request_history").select("request_id, at, changes").eq("action", "Ishanga calendar changed").not("changes->days", "is", null).order("at", { ascending: false }).limit(1000),
    ]);
    setNotices(n.error ? null : (n.data as SyncNotice[] | null)); setData(d);
  }, [today, last]);
  useEffect(() => { setShowRaw(parseShow(new URLSearchParams(window.location.search).get("show"))); }, []);
  // The programs scheduled in the app expect no request: the list the Ishanga calendar and the request form keep cached.
  useEffect(() => {
    if (!may) return;
    let live = true;
    cached("ps-form", async () => { const r = await supabase.from("program_setup").select("*").eq("active", true); if (r.error) throw new Error(r.error.message); return r.data; })
      .then((d) => { if (live) setInApp(new Set(((d ?? []) as { name: string; scheduled_in_app?: boolean | null }[]).filter((x) => x.scheduled_in_app).flatMap((x) => [x.name, x.name.replace(/\s*\(Private institution\)\s*$/i, "")]))); })
      .catch(() => { /* without it such a program only counts as "No request yet" */ });
    return () => { live = false; };
  }, [may]);
  const setShow = (s: ChipFilter[]) => {
    setShowRaw(s);
    try {
      const sp = new URLSearchParams(window.location.search);
      if (s.length) sp.set("show", s.join(",")); else sp.delete("show");
      const qs = sp.toString().replace(/%2C/g, ",");
      window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
    } catch { /* the address is only a convenience */ }
  };
  useEffect(() => { if (may) load(); }, [may, load]);
  const close = useCallback(() => setOpen(null), []);

  // The filters each program answers to, by the Ishanga calendar's own rules over the same dates.
  const keys = useMemo(() => {
    if (!data) return new Map<string, ChipFilter[]>();
    const w = data.raw, within = (a: string, b: string | null) => a <= last && (b ?? a) >= today;
    const rows = w.entries.filter((x) => x.entry_date >= today && x.entry_date <= last), sync = w.sync ? new Date(w.sync.at) : null;
    const cal = new Set(w.teachers.filter(onCalendar).map((t) => t.id));
    return blockFilterKeys({
      blocks: data.blocks, plans: w.plans.filter((x) => within(x.start_date, x.end_date)), reqs: data.reqs.filter((x) => within(x.start_date!, x.end_date)), labels: data.labels, reqLabel: (r) => labelForRequest(r, data.labels),
      sheet: new Map(rows.map((x) => [`${x.teacher_id}|${x.entry_date}`, x])), synced: !!sync, syncDay: sync ? `${sync.getFullYear()}-${pad(sync.getMonth() + 1)}-${pad(sync.getDate())}` : "", coveredTo: rows.reduce((m, x) => (x.entry_date > m ? x.entry_date : m), ""),
      places: w.places, cities: data.ctx.cities, cityIds: data.ctx.cityIds, extraRows: w.extras, cleared: clearedDays(notices, w.extras), edited: new Set(rows.filter((x) => x.edited_in_app).map((x) => `${x.teacher_id}|${x.entry_date}`)),
      inApp: (p) => inApp.has(p), onCal: (id) => cal.has(id), active: ACTIVE_STATUSES, today, last,
    });
  }, [data, notices, inApp, today, last]);

  // The programs of these dates that match the search. Hatha teachers are no Ishangas: their requests are left out.
  const found = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    const labels = new Map(data.labels.map((l) => [l.id, l]));
    return data.blocks.filter((b) => {
      if (!isProgramBlock(b, labels, data.flagged)) return false;   // breaks, volunteering and the like stay on the Ishanga calendar
      const s = blockSpan(b), ids = blockPeople(b);
      if (s.start > last || s.end < today) return false;
      if (ids.length && ids.every((id) => data.hatha.has(id)) && !b.volunteers.length) return false;
      const names = [...ids.map((id) => data.names.get(id) ?? ""), ...b.volunteers.map((id) => data.volunteers.find((v) => v.id === id)?.name ?? "")];
      return !needle || [b.label, b.shown, b.organisation, ...names].join(" ").toLowerCase().includes(needle);
    });
  }, [data, q, today, last]);
  const counts = useMemo(() => Object.fromEntries(CHIP_FILTERS.map((f) => [f.k, found.filter((b) => keys.get(b.key)?.includes(f.k)).length])) as Record<ChipFilter, number>, [found, keys]);
  // Each block that stays, under every date it covers (its dates and its travel days).
  const byDay = useMemo(() => {
    const m = new Map<string, Block[]>();
    for (const b of found) {
      if (!matchesAny(keys.get(b.key) ?? [], show)) continue;
      const s = blockSpan(b);
      for (let d = s.start < today ? today : s.start; d <= s.end && d <= last; d = isoAddDays(d, 1)) m.set(d, [...(m.get(d) ?? []), b]);
    }
    return m;
  }, [found, keys, show, today, last]);

  if (!may) return <div className="card"><h2>Not available</h2><div className="sub">The Program calendar is for the scheduling team.</div></div>;
  const saved = async (m: string) => { setOpen(null); await load(); setToast(m); setTimeout(() => setToast(""), 2600); };
  const days = Array.from({ length: CAL_DAYS }, (_, i) => isoAddDays(today, i)).filter((d) => (!q.trim() && !show.length) || byDay.has(d));
  const canAdd = !!data?.ready;

  const block = (b: Block, d: string) => {
    const s = blockSpan(b), first = d === (s.start < today ? today : s.start), travel = isTravelDay(b, d);
    const total = Math.round((Date.parse(b.end) - Date.parse(b.start)) / 864e5) + 1, nth = Math.round((Date.parse(d) - Date.parse(b.start)) / 864e5) + 1;
    const people = blockPeople(b).filter((id) => b.members.some((m) => m.teacher_id === id && m.days.includes(d))).map((id) => data!.names.get(id) ?? "An Ishanga");
    const vols = b.volunteers.map((id) => data!.volunteers.find((v) => v.id === id)?.name ?? "A volunteer");
    const pending = b.status === "Planned" && !keys.get(b.key)?.includes("confirmed");
    const none = isUnassigned(b);
    const fill = !travel && (b.members.length > 0 || none);   // the plan label's colour, as on the Ishanga calendar; never on a travel day or a volunteers-only program
    return (
      <button key={b.key} type="button" className={`pcb${b.members.length || none ? "" : " pcv"}${first ? "" : " pcc"}${travel ? " pct" : ""}${fill ? " pck" : ""}`} style={fill ? ({ ["--c" as string]: b.colour, ["--ci" as string]: chipInk(b.colour) } as CSSProperties) : undefined} onClick={() => setOpen({ block: b })}>
        <span className="pcl"><b>{b.label}</b>{b.shown && <span>{b.shown}</span>}{pending && <span className="pcp" role="img" aria-label="Not confirmed yet" title="Not confirmed yet"><Ic n="clock" /></span>}</span>
        <span className="pcm">{[travel ? "Travel day" : total > 1 ? `Day ${nth} of ${total}` : "", b.organisation, b.edited ? "Edited in the app" : b.src === "sheet" ? "Sheet" : ""].filter(Boolean).join(" · ")}</span>
        {none && first && <span className="pcw">No one assigned yet</span>}
        {(people.length > 0 || vols.length > 0) && <span className="pcw">{people.join(", ")}{vols.length > 0 && <>{people.length > 0 && " · "}Volunteers: {vols.join(", ")}</>}</span>}
      </button>
    );
  };

  return (
    <div className="igpage pcpage">
      <div className="ighd"><div className="ighd1">
        <h1>Program Calendar</h1>
        <input type="search" className="pcq" aria-label="Search programs" placeholder="Search program, place or name" value={q} onChange={(e) => setQ(e.target.value)} />
        <CalendarFilter what="programs" show={show} counts={counts} n={show.length} open={fltOpen} setOpen={setFltOpen} clear={() => setShow([])}
          toggle={(k) => setShow(CHIP_FILTERS.map((f) => f.k).filter((x) => (x === k) !== show.includes(x)))} />
        <span className="igsp" />
        {canAdd && <button type="button" className="igadd" onClick={() => setOpen({ block: null, people: [], start: today, end: today })}><Ic n="plus" />Add program</button>}
      </div></div>
      {data?.error && <div className="err" role="alert">{data.error}</div>}
      {data && !data.ready && <div className="sub">Adding and editing here is ready once the database update (202) is run.</div>}
      {!data ? <div className="sub">Loading…</div> : (
        <div className="pcal">
          {days.map((d, i) => {
            const dt = new Date(`${d}T00:00:00Z`), w = dt.getUTCDay(), xs = byDay.get(d) ?? [];
            return (
              <Fragment key={d}>
                {(i === 0 || days[i - 1].slice(0, 7) !== d.slice(0, 7)) && <h2 className="pcmo">{MONF[dt.getUTCMonth()]} {dt.getUTCFullYear()}</h2>}
                <section className={`pcd${xs.length ? "" : " pc0"}${w === 0 || w === 6 ? " we" : ""}`} data-d={d} aria-label={`${dt.getUTCDate()} ${MON[dt.getUTCMonth()]}`}>
                  <div className="pcdt"><b>{dt.getUTCDate()} {MON[dt.getUTCMonth()]}</b><span>{d === today ? "Today" : WD[w]}</span></div>
                  <div className="pcbs">
                    {xs.map((b) => block(b, d))}
                    {canAdd && <button type="button" className="pca" aria-label={`Add a program on ${dt.getUTCDate()} ${MON[dt.getUTCMonth()]}`} title="Add program" onClick={() => setOpen({ block: null, people: [], start: d, end: d })}><Ic n="plus" /></button>}
                  </div>
                </section>
              </Fragment>
            );
          })}
          {!byDay.size && <div className="sub">{q.trim() || show.length ? "No program matches." : "No programs in these dates."}{show.length > 0 && <> <button type="button" className="iglk" onClick={() => setShow([])}>Clear the filter</button></>}</div>}
        </div>
      )}
      {open && data && <ProgramSheet key={open.block?.key ?? "new"} data={data} open={open} canPlan={may && data.ready} programsOnly onClose={close} onSaved={saved} onVolunteer={(v) => setData((d) => d && withVolunteer(d, v))} />}
      <div className={`igtoast${toast ? " on" : ""}`} role="status">{toast}</div>
    </div>
  );
}
