"use client";

import Link from "next/link";
import { Who, plainName } from "../whoName";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Pager from "../Pager";
import { supabase } from "@/lib/supabase";
import { ACTIVE_STATUSES, daysBetween, canPlanFor, isAdmin, isoAddDays, isStaff, labelForRequest, onCalendar, REQUEST_COLS, type RequestRow } from "@/lib/scheduling";
import { CAL_DAYS, CHIP_INK, canSyncRoles, chipCols, dragColumns, dragRelease, dragSpan, dragStarts, edgeScroll, syncStatus, calendarCells, calendarMarks, clearedDays, cardRequests, cellFilterKeys, cellView, chipInk, chipState, CHIP_FILTERS, expectsRequest, filterCounts, matchesAny, parseShow, type ChipFilter, type ChipState, type FilterCell, extraSpans, extrasByRequest, matchMark, openCircles, planOverlaps, planRuns, requestMatches, sheetChip, sheetPrefill, type CalEntry, type CityName, type SyncNotice, type PlaceMap, type SheetChip } from "@/lib/ishangaSheet";
import { useRouter } from "next/navigation";
import { useMe } from "../MeContext";
import { Ic } from "../Icons";
import { cached, invalidate } from "@/lib/refcache";
import { shortNames } from "@/lib/shortName";
import RequestPanel from "../RequestPanel";
import SyncHistory from "./SyncHistory";
import ProgramSheet, { type SheetStart } from "../ProgramSheet";
import { loadCalendarData, withVolunteer, type CalendarData } from "@/lib/calendarData";
import StateIcon, { NeqIcon, STATE_TITLE } from "./StateIcon";
import { useDetailScreen } from "../useDetailScreen";

type Teacher = { id: string; name: string; capabilities: string[]; full_time: boolean; tags: string[] };
type Label = { id: string; name: string; colour: string; kind: string; days: number; program: string; progDays: number; language: string };
type Plan = { id: string; teacher_id: string; label_id: string | null; start_date: string; end_date: string | null; place: string | null; status: "Planned" | "Confirmed" };
type Req = { id: string; program_name: string; status: string; start_date: string | null; end_date: string | null; language: string | null; teacher_id: string | null; city_id?: string | null; place?: string | null; created_at?: string | null; cities: { name: string } | null };
type SheetCell = { program_text: string; place_text: string };

type Log = { id: number; at: string; by_email: string | null; kind: string; text: string };
type Entry = CalEntry<Plan, Req>;
/** The request view: the card's requests (several: a list first), the one open, and where the card came from (its quiet top line). */
type RqView = { list: Req[]; open: string; src: "sheet" | "app" | "req"; tid: string; d: string; entry?: Entry };
type Comp = { mode: "new" | "edit"; id: string; label: string; place: string; start: string; end: string; touched: boolean; status: "Planned" | "Confirmed"; people: string[]; req?: Req; noRequest?: boolean; fromSheet?: { prog: string; place: string } };

const IGN = CAL_DAYS;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONF = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const base = (n: string) => n.replace(/\s*\(Private institution\)\s*$/i, "");
const endOf = (s: string, e: string | null) => e ?? s;
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const short = (s: string) => { const p = s.split("-"); return `${+p[2]} ${MON[+p[1] - 1]}`; };
const rng = (a: string, b: string) => (a === b ? short(a) : `${short(a)} to ${short(b)}`);
const tags = (p: Teacher) => { const o: string[] = []; if (p.full_time) o.push("Full time"); (p.tags ?? []).forEach((x) => o.push(x)); if (p.capabilities.some((c) => c.toLowerCase() === "guru pooja")) o.push("Guru Pooja"); if (p.capabilities.some((c) => c.toLowerCase() === "ie")) o.push("IE"); return o; };
const typeOf = (p: Teacher) => { const a = tags(p); return a.length ? a.join(" · ") : p.capabilities[0] || "Other"; };
const inFilter = (p: Teacher, k: string) => { const a = tags(p); return k === "All" || (k === "IE & Full time" ? a.includes("Full time") || a.includes("IE") : a.includes(k)); };
const ini = (n: string) => n.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
const txt = (e: { label: string; place: string }) => (e.place ? `${e.label} at ${e.place}` : e.label);
const KIND_ICON: Record<string, [string, string]> = { a: ["check", "a"], p: ["calendar", "p"], e: ["edit", ""], r: ["trash", "r"] };
/** The "ishangas free" number under each date: true = an Ishanga with a non-blank sheet entry that day counts as busy.
 *  false = only the app's own plans and assigned requests make someone busy. */
const SHEET_ENTRY_MAKES_BUSY = true;
/** After this many days without a sync the header says so. */
/** The filters. "IE & Full time" lists everyone who is full time or has the IE capability (the existing tags), in one list. */
const FILTERS = ["All", "IE & Full time", "90 day", "Guru Pooja"];
/** A fresh visit (no ?type=) opens this filter. */
const DEFAULT_TYPE = "IE & Full time";
/** Old filter names in links (?type=Full time, ?type=IE) open the combined filter; ?type=90 day the 90 day filter; no type the default. */
const normType = (v: string | null | undefined) => { const t = (v ?? "").trim(); if (!t) return DEFAULT_TYPE; return t === "Full time" || t === "IE" ? "IE & Full time" : FILTERS.includes(t) ? t : "All"; };
const sheetLine = (e: SheetCell) => [e.program_text, e.place_text].filter((x) => x.trim()).join(" · ");

export default function IshangaScheduling() {
  const me = useMe();
  const canPlan = isStaff(me) && (isAdmin(me) || !!me?.roles.includes("scheduling"));
  const okFor = (t?: Pick<Teacher, "capabilities" | "full_time" | "tags"> | null) => canPlan && !!t && canPlanFor(me, t);
  const [tab, setTab] = useState<"cal" | "log" | "hist">("cal");
  const [type, setType] = useState(DEFAULT_TYPE);
  const [keyOpen, setKeyOpen] = useState(false);          // phone: the "Key" note under the chips
  const [addOwn, setAddOwn] = useState(false);            // "+ Add your own" box inside a group of programs
  const [fromReq, setFromReq] = useState<{ a: string; b: string } | null>(null);   // opened from a request: which dates are shown
  // The state filter (Filter button), kept in the address: ?show=norequest,differs. Several: a chip matching ANY stays. None: everything shows.
  // progs: the dashboard's "Planned, no request yet" for some programmes (?prog=…), listed in the Filter overlay so Clear removes it too.
  const [show, setShowRaw] = useState<ChipFilter[]>([]);
  const [progs, setProgs] = useState<string[]>([]);
  const [fltOpen, setFltOpen] = useState(false);
  const fltBtn = useRef<HTMLButtonElement>(null);
  const fltBox = useRef<HTMLDivElement>(null);
  const setShow = (s: ChipFilter[], p: string[] = progs) => {
    setShowRaw(s); setProgs(p);
    try {
      const sp = new URLSearchParams(window.location.search);
      sp.delete("nrq"); sp.delete("prog"); sp.delete("show");
      if (s.length) sp.set("show", s.join(","));
      p.forEach((x) => sp.append("prog", x));
      const qs = sp.toString().replace(/%2C/g, ",");
      window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
    } catch { /* the address is only a convenience */ }
  };
  const [more, setMore] = useState(false);                // phone: more people to the right of the grid
  const [hinted, setHinted] = useState(false);            // phone: the swipe hint has been used
  const gridRef = useRef<HTMLDivElement>(null);
  const [hide, setHide] = useState<string[]>([]);   // programs switched off in the Key panel or the chips: they are dimmed in the grid. Everything is on by default.
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [places, setPlaces] = useState<string[]>([]);
  const [log, setLog] = useState<Log[]>([]);
  // The Ishanga calendar sheet as last synced: entries for the dates in view, the place mapping and the latest sync. No Google calls here.
  const [sheet, setSheet] = useState<Map<string, SheetCell>>(new Map());
  const [placeMap, setPlaceMap] = useState<PlaceMap>({});
  const [syncLoaded, setSyncLoaded] = useState(false);   // the sync line waits for the first load, so "Not synced yet" never flashes
  const router = useRouter();
  // ?at=<date>: back from Sync now, scroll the grid to the day that was at the top (no highlight, no "from the request" bar).
  const [atDay, setAtDay] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<{ at: string; by_name: string; age: number } | null>(null);   // age: whole days since the sync, worked out when loaded
  const [cleared, setCleared] = useState<Set<string>>(new Set());   // days a sync took away from a request
  const [coveredTo, setCoveredTo] = useState("");      // the last date with any sheet entry in view: blanks after it are not "missing"
  const [cityIds, setCityIds] = useState<Map<string, string>>(new Map());
  // Extra Ishangas on requests (SQL 174). Null when the table cannot be read: then each request has only its main Ishanga, as before.
  const [ishRows, setIshRows] = useState<{ request_id: string; teacher_id: string }[] | null>(null);
  const [cityNames, setCityNames] = useState<Record<string, CityName>>({});   // a mapped sheet place shows the centre's short name, else its name
  const [markAt, setMarkAtRaw] = useState<{ tid: string; d: string } | null>(null);   // the marked day whose details show in the strip
  const [elseAt, setElseAtRaw] = useState<{ tid: string; d: string } | null>(null);   // a planned day whose request is assigned to another Ishanga
  const [shAt, setShAtRaw] = useState<{ tid: string; d: string } | null>(null);   // a sheet card whose "From the sheet" details show in the strip
  const setMarkAt = (v: { tid: string; d: string } | null) => { setMarkAtRaw(v); if (v) { setElseAtRaw(null); setShAtRaw(null); } };
  const setElseAt = (v: { tid: string; d: string } | null) => { setElseAtRaw(v); if (v) { setMarkAtRaw(null); setShAtRaw(null); } };
  const setShAt = (v: { tid: string; d: string } | null) => { setShAtRaw(v); if (v) { setMarkAtRaw(null); setElseAtRaw(null); } };
  const [inApp, setInApp] = useState<Set<string>>(new Set());   // programs marked "Scheduled in the app": no "No request yet" mark
  const [assignedBy, setAssignedBy] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);       // phone: the ··· menu
  const [logPage, setLogPage] = useState(0);
  const [comp, setComp] = useState<Comp | null>(null);
  const [rqv, setRqv] = useState<RqView | null>(null);
  // The programs of these dates (lib/calendarData) and the edit sheet over them (ProgramSheet). Before SQL 202 is run, or for someone who only
  // looks, the plan editor and the strips below work as before.
  const [cd, setCd] = useState<CalendarData | null>(null);
  const [ps, setPs] = useState<SheetStart | null>(null);
  const [rqRow, setRqRow] = useState<RequestRow | null>(null);   // the open request, loaded in full only when the view opens
  const [rqErr, setRqErr] = useState("");
  const SW = ["#D9EAD3", "#FFD6A5", "#D9CCF5", "#D4F1F0", "#F5C6D0", "#FFE59A", "#C9D8F5", "#E8D5C4"];
  const [pgrp, setPgrp] = useState<"c" | "r" | "o">("c");   // which group of programs the drawer shows
  const [custom, setCustom] = useState<{ name: string; colour: string }>({ name: "", colour: SW[0] });
  const [whoOpen, setWhoOpen] = useState(false);
  const [whoQ, setWhoQ] = useState("");
  const [freeOnly, setFreeOnly] = useState(false);
  useEffect(() => {
    if (!comp) return;
    const l = labels.find((q) => q.name === comp.label);
    setPgrp(l && (l.kind === "c" || l.kind === "r" || l.kind === "o") ? l.kind : "c");
    setCustom({ name: "", colour: SW[0] }); setAddOwn(false);
    setWhoOpen(false); setWhoQ(""); setFreeOnly(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!comp, comp?.mode, comp?.id]);
  const [sel, setSel] = useState<{ p: string; ps?: string[]; a: string; b: string } | null>(null);   // ps: several Ishangas (a drag across columns)
  const [toast, setToast] = useState("");
  const [jump, setJump] = useState<{ a: string; b: string; t: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // A drag in progress (drag to plan): set on the press, cleared on release. Painted straight on the cells (class igdrag), so moving the
  // pointer never re-renders the table; the editor opens on release.
  const drag = useRef<{ end: () => void } | null>(null);
  useEffect(() => () => drag.current?.end(), []);
  const sup = useRef(false);

  const today = iso(new Date());
  const day = useCallback((i: number) => isoAddDays(today, i), [today]);
  const last = day(IGN - 1);

  // Opened from a request: ?date=2027-01-10&to=2027-01-12&teacher=<id> scrolls the calendar to that date and teacher.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("view") === "sat") { window.location.replace(`/scheduling/satsang?${q.toString()}`); return; }
    const tp = q.get("type");
    if (tp) setType(normType(tp));
    // ?show=…: the state filter. ?nrq=1 (older dashboard links) is ?show=norequest. With &prog=<program> (the dashboard's Planned stage or
    // segment) only those programmes; both open All Ishangas.
    const sh = parseShow(q.get("show")), pg = q.getAll("prog").filter(Boolean);
    if (q.get("nrq") === "1" && !sh.includes("norequest")) sh.unshift("norequest");
    if (sh.length || pg.length) { setShowRaw(sh); setProgs(pg); }
    if (q.get("nrq") === "1" || pg.length) setType("All");
    const at = q.get("at");
    if (at && /^\d{4}-\d{2}-\d{2}$/.test(at)) {
      setAtDay(at);
      try { q.delete("at"); const qs = q.toString().replace(/%2C/g, ","); window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`); } catch { /* the address is only a convenience */ }
    }
    const a = q.get("date");
    if (!a) return;
    setJump({ a, b: q.get("to") || a, t: q.get("teacher") ?? "" });
    setFromReq({ a, b: q.get("to") || a });
  }, []);
  // The Calendars menu sets the type while this page is already open.
  useEffect(() => {
    const h = (e: Event) => { const v = (e as CustomEvent<string>).detail; setType(normType(v)); setKeyOpen(false); gridRef.current?.scrollTo({ left: 0 }); };
    window.addEventListener("sch:ctype", h);
    return () => window.removeEventListener("sch:ctype", h);
  }, []);
  const chooseType = (k: string) => {
    setType(k);
    try {
      const sp = new URLSearchParams(window.location.search);
      if (k === DEFAULT_TYPE) sp.delete("type"); else sp.set("type", k);
      const qs = sp.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
    } catch { /* the address is only a convenience */ }
  };

  const load = useCallback(async () => {
    loadCalendarData(today, last).then(setCd, () => { /* without it the calendar still shows; editing stays as it was */ });
    invalidate("teachers-", "plan-labels");   // these pages reload after every save, so the lists other pages keep in memory are refreshed too
    const [t, l, p, r, c, g, se, sl, sp, ri, nt] = await Promise.all([
      supabase.from("teachers").select("id, name, capabilities, full_time, tags").eq("active", true).order("name"),
      supabase.from("plan_labels").select("id, label, colour, kind, default_days, program_name, days, language").order("label"),
      supabase.from("teacher_plans").select("id, teacher_id, label_id, start_date, end_date, place, status").lte("start_date", last),
      supabase.from("requests").select("id, program_name, status, start_date, end_date, language, teacher_id, city_id, created_at, place:details->>place, cities(name)").in("status", ACTIVE_STATUSES).lte("start_date", last).limit(3000),
      // The optional short name (SQL 172); before it exists, names only.
      supabase.from("cities").select("id, name, short_name").order("name").then(async (x) => (x.error ? await supabase.from("cities").select("id, name").order("name") : x)),
      supabase.from("plan_log").select("id, at, by_email, kind, text").order("at", { ascending: false }).limit(200),
      supabase.from("ishanga_calendar_entries").select("teacher_id, entry_date, program_text, place_text").gte("entry_date", today).lte("entry_date", last).order("entry_date").limit(5000),
      supabase.from("ishanga_calendar_sync_log").select("at, by_name").eq("kind", "sync").order("at", { ascending: false }).limit(1),
      supabase.from("ishanga_calendar_place_map").select("place_key, kind, city_id"),
      supabase.from("request_ishangas").select("request_id, teacher_id, added_at").limit(10000),
      // The days earlier syncs took away from a request (clearedDays); unreadable means none.
      supabase.from("request_history").select("request_id, at, changes").eq("action", "Ishanga calendar changed").not("changes->days", "is", null).order("at", { ascending: false }).limit(1000),
    ]);
    setIshRows(ri.error ? null : ((ri.data ?? []) as { request_id: string; teacher_id: string }[]));
    setCleared(clearedDays(nt.error ? null : (nt.data as SyncNotice[] | null), ri.error ? null : ri.data));
    const e = t.error ?? l.error ?? p.error ?? r.error ?? c.error ?? g.error;
    setErr(e ? e.message : null);
    setTeachers(((t.data ?? []) as Teacher[]).filter(onCalendar));
    setLabels(((l.data ?? []) as { id: string; label: string; colour: string | null; kind: string | null; default_days: number | null; program_name: string | null; days: number | null; language: string | null }[]).map((x) => ({ id: x.id, name: x.label, colour: x.colour ?? "#E6E6E6", kind: x.kind ?? "c", days: x.default_days ?? 1, program: x.program_name ?? "", progDays: x.days ?? 0, language: x.language ?? "" })));
    setPlans(((p.data ?? []) as Plan[]).filter((x) => endOf(x.start_date, x.end_date) >= today));
    setReqs(((r.data ?? []) as unknown as Req[]).filter((x) => x.start_date && endOf(x.start_date, x.end_date) >= today));
    setPlaces(((c.data ?? []) as { name: string }[]).map((x) => x.name));
    setCityIds(new Map(((c.data ?? []) as { id: string; name: string }[]).map((x) => [x.name.trim().toLowerCase(), x.id])));
    setCityNames(Object.fromEntries(((c.data ?? []) as { id: string; name: string; short_name?: string | null }[]).map((x) => [x.id, { name: x.name, short_name: x.short_name ?? null }])));
    setLog((g.data ?? []) as Log[]);
    // The sheet is optional: before the sync exists (or if it cannot be read) the calendar shows only the app's own items.
    const rows = se.error ? [] : ((se.data ?? []) as ({ teacher_id: string; entry_date: string } & SheetCell)[]);
    setSheet(new Map(rows.map((x) => [`${x.teacher_id}|${x.entry_date}`, { program_text: x.program_text ?? "", place_text: x.place_text ?? "" }])));
    setCoveredTo(rows.reduce((m, x) => (x.entry_date > m ? x.entry_date : m), ""));
    const ls = sl.error ? null : ((sl.data ?? []) as { at: string; by_name: string }[])[0] ?? null;
    setLastSync(ls ? { ...ls, age: Math.floor((Date.now() - new Date(ls.at).getTime()) / 864e5) } : null);
    setSyncLoaded(true);
    setPlaceMap(sp.error ? {} : Object.fromEntries(((sp.data ?? []) as { place_key: string; kind: PlaceMap[string]["kind"]; city_id: string | null }[]).map((x) => [x.place_key, { kind: x.kind, city_id: x.city_id }])));
  }, [last, today]);
  useEffect(() => { load(); }, [load]);
  // Which programs are scheduled in the app: from the program list the request form keeps cached (the same key and read), so usually no new query.
  useEffect(() => {
    let live = true;
    cached("ps-form", async () => { const r = await supabase.from("program_setup").select("*").eq("active", true); if (r.error) throw new Error(r.error.message); return r.data; })
      .then((d) => { if (!live) return; const s = new Set<string>(); ((d ?? []) as { name: string; scheduled_in_app?: boolean | null }[]).forEach((x) => { if (x.scheduled_in_app) { s.add(x.name); s.add(base(x.name)); } }); setInApp(s); })
      .catch(() => { /* without it the mark still shows; the sync's own rules are unchanged */ });
    return () => { live = false; };
  }, []);


  const synced = !!lastSync;
  const ready = canPlan && !!cd?.ready;
  const edited = useMemo(() => { const s = new Set<string>(); cd?.rows.forEach((r, k) => { if (r.edited_in_app) s.add(k); }); return s; }, [cd]);
  /** What each Ishanga-day belongs to: its organisation, shown after the place. */
  const orgs = useMemo(() => { const m = new Map<string, string>(); cd?.blocks.forEach((b) => { if (b.organisation) b.members.forEach((x) => x.days.forEach((d) => m.set(`${x.teacher_id}|${d}`, b.organisation))); }); return m; }, [cd]);
  // Extra Ishangas on a request: each is assigned on the days their plan for it covers (all its days with no such plan), and on days the sheet has them on something else or no longer has them (≠). The main one as before.
  const extras = useMemo(() => extrasByRequest(ishRows, new Map(reqs.map((r) => [r.id, r.teacher_id]))), [ishRows, reqs]);
  const spans = useMemo(() => (extras.size ? extraSpans(reqs, extras, planRuns({ plans, sheet: synced ? sheet : new Map(), labels, places: placeMap, cityIds }), (r: Req) => labelForRequest(r, labels), { sheet: synced ? sheet : new Map(), labels, places: placeMap, cleared }) : new Map()), [cleared, extras, reqs, plans, synced, sheet, labels, placeMap, cityIds]);
  // one entry per Ishanga per day: assigned requests (Confirmed) replace the plan they fulfil (shared with the dashboard's count)
  const cells = useMemo(() => calendarCells({ plans, reqs, labels, reqLabel: (r: Req) => labelForRequest(r, labels), today, last, inApp: (p) => inApp.has(p), spans }), [plans, reqs, labels, today, last, inApp, spans]);

  // Every Ishanga-day with an app plan or an assigned request, compared with the sheet (the sheet is the source of truth).
  const syncDay = lastSync ? iso(new Date(lastSync.at)) : "";
  const marks = useMemo(() => calendarMarks({ cells, labels, reqLabel: (r: Req) => labelForRequest(r, labels), synced, syncDay, coveredTo, sheet, cityIds, places: placeMap, cleared, edited }), [edited, cleared, synced, syncDay, cells, labels, cityIds, sheet, coveredTo, placeMap]);
  // Each sheet entry as a chip: its plan label's name and colour (raw text in neutral grey when none matches), the centre's own name when mapped.
  const sheetChips = useMemo(() => {
    const m = new Map<string, SheetChip>();
    if (!synced) return m;
    sheet.forEach((e, k) => { const c = sheetChip(e, labels, placeMap, cityNames); if (c) m.set(k, c); });
    return m;
  }, [synced, sheet, labels, placeMap, cityNames]);
  // App plans and sheet runs that an arrived request stands for (same programme, centre and dates; assigned or not), shared with the dashboard.
  // Those days show no ○; when the request is assigned to someone else, the chip shows ≠.
  const matched = useMemo(() => requestMatches({ plans, sheet: synced ? sheet : new Map(), labels, places: placeMap, cityIds, reqs, reqLabel: (r: Req) => labelForRequest(r, labels), from: today, to: last, active: ACTIVE_STATUSES, extras }), [plans, synced, sheet, labels, placeMap, cityIds, reqs, today, last, extras]);
  // "No request yet": a chip whose plan label belongs to a request program, with no active request for this Ishanga on this date (today or later,
  // not scheduled in the app, on the calendar). Worked out here from what the page already holds; one map for sheet chips, one for app plan chips.
  const circles = useMemo(() => {
    const onCal = new Map(teachers.map((t) => [t.id, onCalendar(t)]));
    return openCircles({ cells, marks, sheetChips, labels, onCal: (tid) => !!onCal.get(tid), requests: reqs, active: ACTIVE_STATUSES, inApp: (p) => inApp.has(p), today, cityIds, cities: cityNames, matched });
  }, [cells, marks, sheetChips, labels, teachers, reqs, inApp, today, cityIds, cityNames, matched]);
  // Ishangas with any sheet entry in view: only their app plans can be "planned in the app only" (no pencil on every chip of someone with no sheet column).
  const sheetCols = useMemo(() => { const out = new Set<string>(); if (synced) sheet.forEach((e, k) => { if (e.program_text.trim() || e.place_text.trim()) out.add(k.slice(0, k.indexOf("|"))); }); return out; }, [synced, sheet]);
  const sheetBusy = (tid: string, d: string) => { const e = synced ? sheet.get(`${tid}|${d}`) : undefined; return !!e && !!(e.program_text.trim() || e.place_text.trim()); };

  const shortNm = useMemo(() => shortNames(teachers), [teachers]);
  const types = useMemo(() => FILTERS.filter((k) => k === "All" || teachers.some((p) => inFilter(p, k))), [teachers]);
  const jumped = useRef(false);
  useEffect(() => {
    if (!jump || jumped.current) return;
    const jt = jump.t ? teachers.find((x) => x.id === jump.t) : undefined;
    if (jt && !inFilter(jt, type)) return;   // wait until the filter shows this Ishanga's column
    const row = document.querySelector(`tr[data-d="${jump.a}"]`);
    if (!row) return;
    jumped.current = true;
    const cell = jump.t ? row.querySelector(`td[data-t="${jump.t}"]`) : null;
    (cell ?? row).scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
    window.setTimeout(() => setJump(null), 4000);
  });
  // Back from Sync now (?at=): put that day at the top of the grid once its row is there (with a filter on, after the data has loaded).
  useEffect(() => {
    if (!atDay) return;
    const g = gridRef.current, row = g?.querySelector<HTMLElement>(`tr[data-d="${atDay}"]`);
    if (!g || !row) return;
    g.scrollTop = Math.max(0, row.offsetTop - (g.querySelector("thead")?.offsetHeight ?? 0));
    setAtDay(null);
  });
  // Opened for one Ishanga (a request's "View in Ishanga Calendar"): if the filter hides them, switch to a filter that shows them, else All.
  const jumpT = jump?.t ? teachers.find((x) => x.id === jump.t) : undefined;
  useEffect(() => {
    if (!jumpT || inFilter(jumpT, type)) return;
    setType(FILTERS.find((k) => k !== "All" && inFilter(jumpT, k)) ?? "All");
  }, [jumpT, type]);
  const ty = types.includes(type) ? type : "All";
  const shown = teachers.filter((p) => inFilter(p, ty));
  // Every chip cell in view (this programme chip's Ishangas, the whole window), worked out once: its state icon (chipState), the filters it
  // answers to, and its label, place and programme. The grid draws from it and the Filter counts come from it, so the two always agree.
  type CellInfo = { look: ChipState | null; keys: ChipFilter[]; label: string; place: string; prog: string };
  const info = useMemo(() => {
    const m = new Map<string, CellInfo>();
    for (const p of teachers) {
      if (!inFilter(p, ty)) continue;
      for (let i = 0; i < IGN; i++) {
        const d = day(i), k = `${p.id}|${d}`;
        const x = cells.get(k), scx = sheetChips.get(k), mk = marks.get(k);
        const v = cellView(!!x, mk, !!scx);
        if (v === "none") continue;
        const mm = matchMark(matched.get(k), p.id), circ = circles.get(k)?.src;
        const xLab = x?.plan?.label_id ? labels.find((l) => l.id === x.plan!.label_id) : undefined;
        const look = x ? chipState({ src: "app", req: !!x.req, confirmed: x.status === "Confirmed", expects: expectsRequest(xLab, (g) => inApp.has(g)), mark: mm, circle: circ })
          : scx ? chipState({ src: "sheet", expects: scx.matched && expectsRequest(scx, (g) => inApp.has(g)), mark: mm, circle: circ }) : null;
        const pen = !!x && v === "missing" && sheetCols.has(p.id);
        const prog = xLab?.program || (x?.req ? labelForRequest(x.req, labels)?.program ?? "" : "") || scx?.program || "";
        m.set(k, { look, keys: cellFilterKeys({ state: look, differs: !!mk, appOnly: pen }), label: x ? x.label : scx?.label ?? "", place: x ? x.place : scx?.place ?? "", prog });
      }
    }
    return m;
  }, [teachers, ty, day, cells, sheetChips, marks, matched, circles, labels, inApp, sheetCols]);
  const filtering = show.length > 0 || progs.length > 0;
  const keep = (k: string) => { const f = info.get(k); return !filtering || (!!f && matchesAny(f.keys, show) && (!progs.length || progs.includes(f.prog))); };
  // The count beside each filter: the cells in view (and the dashboard's programmes, when it sent some), as items.
  const fCounts = useMemo(() => {
    const list: FilterCell[] = [];
    info.forEach((f, k) => { if (progs.length && !progs.includes(f.prog)) return; const i = k.indexOf("|"); list.push({ teacher_id: k.slice(0, i), date: k.slice(i + 1), label: f.label, place: f.place, keys: f.keys }); });
    const circ = progs.length ? new Map(Array.from(circles).filter(([, c]) => progs.includes(c.program))) : circles;
    return filterCounts(list, circ);
  }, [info, circles, progs]);
  const fN = show.length + (progs.length ? 1 : 0);
  // The Filter overlay: Escape closes it, focus starts on its first toggle and goes back to the Filter button.
  useEffect(() => {
    if (!fltOpen) return;
    fltBox.current?.querySelector<HTMLElement>(".fsb, button")?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setFltOpen(false); fltBtn.current?.focus(); } };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [fltOpen]);
  const toggleShow = (k: ChipFilter) => setShow(show.includes(k) ? show.filter((x) => x !== k) : CHIP_FILTERS.map((f) => f.k).filter((x) => x === k || show.includes(x)));
  // Phone: show a soft edge and a hint while there are more people to the right of the grid.
  const checkMore = () => { const g = gridRef.current; if (!g) return; setMore(g.scrollLeft + g.clientWidth < g.scrollWidth - 4); };
  useEffect(() => {
    checkMore();
    try { if (sessionStorage.getItem("sch.igswiped") === "1") setHinted(true); } catch { /* hint shows again */ }
    window.addEventListener("resize", checkMore);
    return () => window.removeEventListener("resize", checkMore);
  }, [shown.length, tab]);   // eslint-disable-line react-hooks/exhaustive-deps
  const usedLabels = useMemo(() => {
    const u = new Map<string, Label>();
    cells.forEach((e) => { const l = labels.find((x) => x.name === e.label); if (l) u.set(l.name, l); });
    sheetChips.forEach((c) => { if (!c.matched) return; const l = labels.find((x) => x.name === c.label); if (l) u.set(l.name, l); });
    return Array.from(u.values());
  }, [cells, sheetChips, labels]);
  const hidN = usedLabels.filter((l) => hide.includes(l.name)).length;
  const toggleProg = (n: string) => setHide((h) => (h.includes(n) ? h.filter((x) => x !== n) : [...h, n]));

  const planAt = (tid: string, d: string) => cells.get(`${tid}|${d}`) ?? null;
  // App plans and requests only: a sheet card never blocks planning (lib/ishangaSheet planOverlaps).
  const busyFor = (tid: string, a: string, b: string, ex?: string) => planOverlaps(cells, tid, a, b, ex);
  // A cell with chips shows its add-plan patch only in the free space under the last chip, and only when that space is at least 10px high.
  // Measured on hover and focus (--free-top: where the free space starts); data-room and --free-top are not managed by React, so they stay
  // until the next hover and never re-render the row.
  const roomFor = (td: HTMLElement) => {
    if (!td.classList.contains("igfl")) return;
    let low = 0;
    Array.from(td.children).forEach((el) => { if (!el.classList.contains("igpatch")) low = Math.max(low, el.getBoundingClientRect().bottom); });
    const r = td.getBoundingClientRect();
    td.dataset.room = r.bottom - low >= 10 ? "1" : "";
    td.style.setProperty("--free-top", `${Math.round(low - r.top)}px`);
  };
  const say = (m: string) => { setToast(m); setTimeout(() => setToast(""), 2600); };

  const writeLog = async (kind: string, text: string) => { await supabase.from("plan_log").insert({ by_email: me?.email, kind, text }); };

  /** The edit sheet on the program of this Ishanga and day; false when it cannot be (then the older editor opens). */
  const openBlock = (tid: string, d: string, is: (m: { src: string; planId?: string }, b: { requestId: string | null }) => boolean) => {
    const b = ready ? cd!.blocks.find((x) => x.members.some((m) => m.teacher_id === tid && m.days.includes(d) && is(m, x))) : undefined;
    if (!b) return false;
    setMarkAt(null); setElseAtRaw(null); setShAtRaw(null); setComp(null);
    setPs({ block: b });
    return true;
  };
  const openNew = (o?: { p: string; ps?: string[]; a: string; b: string; touched?: boolean }) => {
    if (ready) {
      const names = o ? (o.ps?.length ? o.ps : [o.p]) : [];
      setSel(o ? { p: o.p, ps: o.ps, a: o.a, b: o.b } : null);
      return setPs({ block: null, people: names.map((n) => teachers.find((t) => t.name === n)?.id ?? "").filter(Boolean), start: o?.a ?? today, end: o?.b ?? o?.a ?? today });
    }
    setComp({ mode: "new", id: "", label: "", place: "", start: o?.a ?? today, end: o?.b ?? o?.a ?? today, touched: !!o?.touched, status: "Planned", people: o ? (o.ps?.length ? o.ps : [o.p]) : [] });
    setSel(o ? { p: o.p, ps: o.ps, a: o.a, b: o.b } : null);
  };
  const openEntry = (e: Entry, name: string) => {
    if (e.plan && openBlock(e.plan.teacher_id, e.start < today ? today : e.start, (m) => m.planId === e.plan!.id)) return;
    setComp({ mode: "edit", id: e.plan?.id ?? "", label: e.label, place: e.place, start: e.start, end: e.end, touched: true, status: e.status, people: [name], req: e.req, noRequest: e.noRequest });
    setSel({ p: name, a: e.start, b: e.end });
  };
  const close = () => { setComp(null); setSel(null); };
  const closePs = useCallback(() => { setPs(null); setSel(null); }, []);
  // A plan in the app from a sheet card: the plan editor as for an empty cell, prefilled with the card's label, the run of days it belongs to
  // and the centre when the sheet place is mapped to one. The sheet card itself stays as it is.
  const openFromSheet = (p: Teacher, d: string) => {
    if (ready) { setShAtRaw(null); return openNew({ p: p.name, a: d, b: d }); }
    const k = `${p.id}|${d}`, sc = sheetChips.get(k), se = sheet.get(k);
    const pre = sheetPrefill({ teacherId: p.id, date: d, sheet, labels, places: placeMap, cityName: (id) => cityNames[id]?.name ?? null });
    const a = pre?.start ?? d, b = pre?.end ?? d;
    setShAtRaw(null); setMarkAtRaw(null); setElseAtRaw(null);
    setComp({ mode: "new", id: "", label: pre && labels.some((l) => l.name === pre.label) ? pre.label : "", place: pre?.place && places.includes(pre.place) ? pre.place : "", start: a, end: b, touched: true, status: "Planned", people: [p.name],
      fromSheet: { prog: sc?.label || se?.program_text.trim() || "", place: sc?.place || se?.place_text.trim() || "" } });
    setSel({ p: p.name, a, b });
  };
  useEffect(() => {
    if (!menuOpen) return;
    const away = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest?.(".igmore")) setMenuOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [menuOpen]);
  // A marked day opened from a request: who assigned this Ishanga, from the request's history (by name). Read only when such a day is opened.
  const markReq = markAt ? cells.get(`${markAt.tid}|${markAt.d}`)?.req : undefined;
  useEffect(() => {
    setAssignedBy(null);
    if (!markReq) return;
    let live = true;
    supabase.from("request_history").select("by_name, by_email, action, changes").eq("request_id", markReq.id).order("at", { ascending: false }).limit(50).then(({ data }) => {
      if (!live) return;
      const h = ((data ?? []) as { by_name: string | null; by_email: string | null; action: string | null; changes: Record<string, unknown> | null }[])
        .find((x) => x.action === "Teacher changed" || (!!x.changes && "teacher_id" in x.changes));
      setAssignedBy(h ? h.by_name || plainName(h.by_email) : "");
    });
    return () => { live = false; };
  }, [markReq]);

  const pick = (n: string) => {
    if (!comp) return;
    const l = labels.find((q) => q.name === n);
    const c = { ...comp, label: n };
    if (c.mode === "new" && !c.touched && c.start === c.end && l) c.end = isoAddDays(c.start, (l.days || 1) - 1);
    setComp(c);
  };

  const save = async () => {
    if (!comp) return;
    if (!addOwn && !comp.label) return alert("Choose a program first.");
    if (!comp.people.length) return alert("Choose at least one ishanga.");
    const blocked = comp.people.filter((n) => !okFor(teachers.find((x) => x.name === n)));
    if (blocked.length) return alert(`You are not set up to plan for ${blocked.join(", ")}. Full-time and Satsang ishangas are planned by specific people.`);
    let lab: { id: string; name: string } | undefined;
    if (addOwn) {
      // A program that is not in the list (a book launch, a one-off event): saved as a new label so it can be picked again later.
      const nm = custom.name.trim();
      if (!nm) return alert("Type a name for the program.");
      const ex = labels.find((l) => l.name.toLowerCase() === nm.toLowerCase());
      if (ex) lab = ex;
      else {
        const r = await supabase.from("plan_labels").insert({ label: nm, colour: custom.colour, kind: pgrp, default_days: null }).select("id, label").single();
        if (r.error) return alert(r.error.message);
        lab = { id: r.data.id as string, name: r.data.label as string };
      }
    } else lab = labels.find((l) => l.name === comp.label);
    if (!lab) return alert("Choose the label from the list.");
    if (daysBetween(comp.start, comp.end) > 60) return alert("A plan longer than 60 days? Please check the dates.");
    // check everybody first, so nothing is half saved
    const release: Plan[] = [];
    for (const name of comp.people) {
      const t = teachers.find((x) => x.name === name)!;
      for (const e of busyFor(t.id, comp.start, comp.end, comp.id ? `p${comp.id}` : undefined)) {
        if (e.req) return alert(`${name} is already on ${e.label} at ${e.place} (${rng(e.start, e.end)}), which is a centre request. Change the person from that request first.`);
        if (e.plan) release.push(e.plan);
      }
    }
    if (release.length && !confirm(`Someone you chose is already planned on these dates.\n\nRelease them from it and add this plan?\nDo this only after agreeing it with the scheduling admin.`)) return;
    if (release.length) await supabase.from("teacher_plans").delete().in("id", Array.from(new Set(release.map((p) => p.id))));
    for (const name of comp.people) {
      const t = teachers.find((x) => x.name === name)!;
      const body = { teacher_id: t.id, label_id: lab.id, start_date: comp.start, end_date: comp.end, place: comp.place || null, status: comp.status, days: daysBetween(comp.start, comp.end) + 1 };
      const res = comp.id ? await supabase.from("teacher_plans").update(body).eq("id", comp.id).select("id") : await supabase.from("teacher_plans").insert(body).select("id");
      if (res.error) return alert(res.error.message);
      if (!res.data?.length) return alert("The plan was not saved. Reload the page and try again; if it keeps happening, tell the admin.");
      await writeLog(comp.id ? "e" : comp.status === "Confirmed" ? "a" : "p", comp.id ? `Updated ${name}: ${txt({ label: lab.name, place: comp.place })} (${comp.status.toLowerCase()}).` : `${comp.status === "Confirmed" ? "Confirmed" : "Planned"} ${txt({ label: lab.name, place: comp.place })} for ${name}, ${rng(comp.start, comp.end)}.`);
    }
    close();
    await load();
    say("Saved. The calendar is up to date.");
  };

  const remove = async () => {
    if (!comp || !comp.id || !confirm(`Remove this plan? ${comp.people[0]} will be free again.`)) return;
    const { error } = await supabase.from("teacher_plans").delete().eq("id", comp.id);
    if (error) return alert(error.message);
    await writeLog("r", `Removed ${txt({ label: comp.label, place: comp.place })} for ${comp.people[0]}.`);
    close();
    load();
  };

  // The request view. People who read requests (volunteers) see a matched card's request; the request is read in full only when it opens.
  const readsReq = isStaff(me);
  const openReq = (list: Req[], at: Omit<RqView, "list" | "open">) => {
    if (!readsReq || !list.length) return false;
    close(); setMarkAt(null); setElseAtRaw(null);
    setRqv({ list, open: list.length === 1 ? list[0].id : "", ...at });
    return true;
  };
  const shutRq = useCallback((v: string) => { if (!v) { setRqv(null); setRqRow(null); } }, []);
  // Phones: the view is its own screen; Back returns to the calendar where it was.
  const closeRq = useDetailScreen(rqv ? "rq" : "", shutRq);
  const rqOpen = rqv?.open ?? "";
  const loadRq = useCallback(async (id: string, live: () => boolean = () => true) => {
    const r = await supabase.from("requests").select(REQUEST_COLS).eq("id", id).maybeSingle();
    if (!live()) return;
    setRqErr(r.error ? r.error.message : r.data ? "" : "This request could not be opened.");
    setRqRow((r.data as unknown as RequestRow) ?? null);
  }, []);
  useEffect(() => {
    setRqRow(null); setRqErr("");
    if (!rqOpen) return;
    let on = true;
    loadRq(rqOpen, () => on);
    return () => { on = false; };
  }, [rqOpen, loadRq]);
  // A card's requests: the ones requestMatches found for that Ishanga and day, newest first (none for someone who cannot read requests).
  const hitAt = (tid: string, d: string) => (readsReq ? cardRequests(matched.get(`${tid}|${d}`)) : []);
  // A tap on a plan card: an assigned request opens its request; an app plan an arrived request stands for opens that request; else the plan.
  const tapEntry = (x: Entry, p: Teacher, d: string) => {
    if (openBlock(p.id, d, (m, b) => (x.plan ? m.planId === x.plan.id : !!x.req && b.requestId === x.req.id))) return;
    if (x.req && openReq([x.req], { src: "req", tid: p.id, d })) return;
    // A plan with no place opens its own editor, so its centre can always be set (then it can match a request).
    if (x.plan && !x.plan.place?.trim()) return openEntry(x, p.name);
    if (x.plan && openReq(hitAt(p.id, d), { src: "app", tid: p.id, d, entry: x })) return;
    openEntry(x, p.name);
  };

  // A tap on a sheet card (or its cell). Matched to a request: that request. For someone who can plan, a card with ○ or no place opens the plan
  // editor prefilled from it. Any other card: the "From the sheet" strip, with "Add a plan in the app" for someone who can plan.
  const sheetTap = (p: Teacher, d: string) => {
    if (openBlock(p.id, d, (m) => m.src === "sheet") || openBlock(p.id, d, () => true)) return;
    const k = `${p.id}|${d}`;
    if (openReq(hitAt(p.id, d), { src: "sheet", tid: p.id, d })) return;
    const sc = sheetChips.get(k), se = sheet.get(k);
    const noPlace = !sc?.place && !se?.place_text.trim();
    if (okFor(p) && !matched.get(k) && (circles.get(k)?.src === "sheet" || noPlace)) return openFromSheet(p, d);
    setShAt({ tid: p.id, d });
  };

  // Drag to plan: press on a cell (an empty cell, a sheet chip, or the free area under the chips), drag down or up over days and left or right
  // over Ishangas, release: the plan editor opens for the rectangle, every selected Ishanga from the earliest to the latest day. A label beside
  // the pointer says what is selected. The press is heard on the grid (it bubbles up from the cell, the patch or a sheet chip; never from a ≠
  // button or an app chip), the moves and the release on the document (pointer and mouse events, whichever come), so nothing inside a cell
  // can swallow them and the release counts wherever it happens.
  // - The cell is read from the event's own target cell (its data-d and data-t) whenever the event happened on a cell; otherwise from the
  //   pointer's position at that moment (clamped under the sticky header and right of the date column). Never from positions taken earlier.
  // - The release finishes, never the click: after a drag the click lands on a common ancestor and runs no cell handler. A release on another
  //   cell plans even with no move in between; a press and release on the same cell with no move is a plain click (the cell's click plans it).
  // - Releasing outside the grid, Escape, or a lost release (a real move with the button up) cancels: no editor, no mark, no label.
  // - The grid never scrolls on a press: the native mousedown focus is prevented and no cell is focused from script. It scrolls only while a
  //   drag holds the pointer within 24px of an edge for a moment. Days before today, and Ishangas this person cannot plan, are never selected.
  // - Touch keeps its tap (one day); a touch press never starts a drag.
  const startDrag = (e: React.PointerEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>) => {
    const ne = e.nativeEvent as MouseEvent & { pointerType?: string; sourceCapabilities?: { firesTouchEvents?: boolean } | null };
    if (e.button !== 0 || drag.current || ne.pointerType === "touch" || ne.sourceCapabilities?.firesTouchEvents) return;
    const grid = gridRef.current, el = e.target as HTMLElement;
    if (!grid || el.closest(".igneqi")) return;
    const td = el.closest<HTMLElement>("td.c[data-t]"), a = td?.closest<HTMLElement>("tr[data-d]")?.dataset.d;
    const p0 = td ? shown.find((x) => x.id === td.dataset.t) : undefined;
    if (!td || !a || !p0) return;
    if (!dragStarts({ canPlan: okFor(p0), hasApp: td.classList.contains("has"), onChip: !!el.closest(".ch") })) return;
    const rows = Array.from(grid.querySelectorAll<HTMLElement>("tbody tr[data-d]")).map((tr) => ({ d: tr.dataset.d as string, tr }));
    const days = rows.map((r) => r.d);
    const ids = Array.from(td.closest("tr")!.querySelectorAll<HTMLElement>("td.c[data-t]")).map((x) => x.dataset.t as string);   // left to right
    const who = new Map(shown.map((x) => [x.id, x]));
    const okDay = (d: string) => d >= today, okCol = (id: string) => okFor(who.get(id));
    const cellIn = (r: { tr: HTMLElement }, id: string) => r.tr.querySelector<HTMLElement>(`td.c[data-t="${id}"]`);
    let dz = a, cz = p0.id, moved = false, x = e.clientX, y = e.clientY, raf = 0, edgeSince = 0;
    let run = dragSpan(days, a, a, okDay), cols = dragColumns(ids, p0.id, p0.id, okCol);
    if (!run || !cols.length) return;
    const head = grid.querySelector("thead")?.getBoundingClientRect().height ?? 0;
    const side = rows[0]?.tr.querySelector(".dc")?.getBoundingClientRect().width ?? 0;
    const band = () => { const r = grid.getBoundingClientRect(); return { top: r.top + head, bottom: r.top + grid.clientHeight, left: r.left + side, right: r.left + grid.clientWidth, r }; };
    // the cell an event happened on (its own target), else the cell at the pointer now
    const at = (ev: MouseEvent): { d: string; t: string } | null => {
      const c = (ev.target as HTMLElement | null)?.closest?.<HTMLElement>("td.c[data-t]");
      const cd = c?.closest<HTMLElement>("tr[data-d]")?.dataset.d;
      if (c && cd && grid.contains(c)) return { d: cd, t: c.dataset.t as string };
      const b = band();
      if (!ev.clientX && !ev.clientY) return null;   // an event with no position (made by a script) and not on a cell
      const yy = Math.min(Math.max(ev.clientY, b.top + 1), b.bottom - 1), xx = Math.min(Math.max(ev.clientX, b.left + 1), b.right - 1);
      const r = rows.find((q) => { const k = (cellIn(q, p0.id) ?? q.tr).getBoundingClientRect(); return yy >= k.top && yy < k.bottom; });
      const t = ids.find((id) => { const k = cellIn(rows[0], id)?.getBoundingClientRect(); return !!k && xx >= k.left && xx < k.right; });
      return r && t ? { d: r.d, t } : null;
    };
    const tip = document.createElement("div");
    tip.className = "igdragtip"; tip.setAttribute("aria-hidden", "true");
    (grid.closest(".sch") ?? document.body).appendChild(tip);
    let marked: HTMLElement[] = [];
    const paint = () => {
      marked.forEach((c) => c.classList.remove("igdrag"));
      marked = [];
      if (run) rows.forEach((r) => { if (r.d >= run!.a && r.d <= run!.b) cols.forEach((id) => { const c = cellIn(r, id); if (c) { c.classList.add("igdrag"); marked.push(c); } }); });
      const n = run ? Math.round((Date.parse(run.b) - Date.parse(run.a)) / 864e5) + 1 : 0;
      tip.textContent = run ? `${rng(run.a, run.b)} · ${n} day${n === 1 ? "" : "s"} · ${cols.length === 1 ? who.get(cols[0])?.name ?? "" : `${cols.length} Ishangas`}` : "";
      tip.style.left = `${x + 14}px`; tip.style.top = `${y + 18}px`;
    };
    const go = (c: { d: string; t: string } | null) => {
      if (!c) return;
      if (c.d !== a || c.t !== p0.id) moved = true;
      dz = c.d; cz = c.t;
      run = dragSpan(days, a, dz, okDay) ?? run; cols = dragColumns(ids, p0.id, cz, okCol);
      paint();
    };
    const tick = (now: number) => {
      const b = band();
      const vy = moved ? edgeScroll(y, b.top, b.bottom) : 0, vx = moved ? edgeScroll(x, b.left, b.right) : 0;
      if (!vy && !vx) edgeSince = 0; else if (!edgeSince) edgeSince = now;
      else if (now - edgeSince > 250) { grid.scrollTop += vy; grid.scrollLeft += vx; go(at(new MouseEvent("mousemove", { clientX: x, clientY: y }))); }   // only a pointer held at the edge scrolls
      raf = requestAnimationFrame(tick);
    };
    const move = (ev: MouseEvent) => {
      if (ev.isTrusted && !(ev.buttons & 1)) return end();   // the button came up outside the window: the release was lost
      if (ev.clientX || ev.clientY) { x = ev.clientX; y = ev.clientY; }
      go(at(ev));
    };
    const key = (ev: KeyboardEvent) => { if (ev.key !== "Escape") return; ev.preventDefault(); end(); };
    const end = () => {
      cancelAnimationFrame(raf);
      for (const k of ["pointermove", "mousemove"]) document.removeEventListener(k, move as EventListener);
      for (const k of ["pointerup", "mouseup"]) document.removeEventListener(k, up as EventListener);
      document.removeEventListener("pointercancel", end); document.removeEventListener("keydown", key, true); window.removeEventListener("blur", end);
      marked.forEach((c) => c.classList.remove("igdrag")); marked = []; tip.remove(); grid.classList.remove("igdragging");
      drag.current = null;
    };
    const up = (ev: MouseEvent) => {
      const c = at(ev), b = band().r, onGrid = grid.contains(ev.target as Node) || (ev.clientX >= b.left && ev.clientX < b.right && ev.clientY >= b.top && ev.clientY < b.bottom);
      const changed = !!c && (c.d !== a || c.t !== p0.id);
      const fin = dragRelease({ days, a, z: c?.d ?? null, inGrid: onGrid && !!c, moved: moved || changed, ok: okDay });
      const people = c ? dragColumns(ids, p0.id, c.t, okCol).map((id) => who.get(id)?.name ?? "").filter(Boolean) : [];
      end();
      if (!fin || !people.length) return;   // outside the grid: cancelled; the same cell with no move: the cell's click plans it
      sup.current = true; setTimeout(() => (sup.current = false), 0);   // the click after a drag is ignored, so nothing opens twice
      openNew({ p: people[0], ps: people, a: fin.a, b: fin.b, touched: true });
    };
    drag.current = { end };
    grid.classList.add("igdragging"); paint();
    for (const k of ["pointermove", "mousemove"]) document.addEventListener(k, move as EventListener);
    for (const k of ["pointerup", "mouseup"]) document.addEventListener(k, up as EventListener);
    document.addEventListener("pointercancel", end); document.addEventListener("keydown", key, true); window.addEventListener("blur", end);
    raf = requestAnimationFrame(tick);
  };
  // The press's mousedown: starts a drag when no pointer event came first (some tools send mouse events only); then no native focus and no
  // text selection. Focusing the cell could scroll the grid, and focus set from script after a mouse press leaves a focus ring on the cell.
  const pressFocus = (e: React.MouseEvent<HTMLDivElement>) => { if (!drag.current) startDrag(e); if (drag.current) e.preventDefault(); };

  if (!isStaff(me)) return <div className="card"><h2>Not available</h2><div className="sub">The Ishanga Calendar is for the scheduling volunteers.</div></div>;

  const person0 = comp?.mode === "edit" ? teachers.find((x) => x.name === comp.people[0]) : null;
  const ro = !canPlan || (comp?.mode === "edit" && !okFor(person0));
  const canSave = !ro;
  const linked = !!comp?.req;
  const lab7 = comp ? labels.find((l) => l.name === comp.label) : null;
  const wd = (s: string) => new Date(`${s}T00:00:00Z`).getUTCDay();
  const warn = comp && lab7?.progDays === 7 && comp.start && comp.end && (wd(comp.start) !== 3 || wd(comp.end) !== 2) ? "A 7 day Inner Engineering program usually runs from Wednesday to Tuesday." : "";
  const len = comp ? `${rng(comp.start, comp.end)} · ${daysBetween(comp.start, comp.end) + 1} ${daysBetween(comp.start, comp.end) === 0 ? "day" : "days"}` : "";
  const pageLog = log.slice(logPage * 20, logPage * 20 + 20);

  const allDays = Array.from({ length: IGN }, (_, i) => day(i));
  // With a filter on, only the days with at least one chip that stays.
  const visDays = filtering ? allDays.filter((d) => shown.some((p) => info.has(`${p.id}|${d}`) && keep(`${p.id}|${d}`))) : allDays;
  const fmtAt = (at: string) => new Date(at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  // The header's sync line: "Sheet synced <time>", or in the warning colour "Last synced N days ago" (over 2 days) or "Not synced yet". Everyone sees it.
  const sync = syncLoaded ? syncStatus(lastSync?.at, Date.now(), fmtAt) : null;
  // Sync now: to the sync screen, which starts the check by itself (?run=1). back= is this calendar as it is now: the address (programme chip,
  // Filter) plus the day at the top of the grid, so "Back to calendar" lands in the same place. The calendar loads afresh when shown again.
  const goSync = () => {
    const g = gridRef.current;
    let top = "";
    if (g && tab === "cal") {
      const edge = g.getBoundingClientRect().top + (g.querySelector("thead")?.getBoundingClientRect().height ?? 0);
      top = Array.from(g.querySelectorAll<HTMLElement>("tr[data-d]")).find((r) => r.getBoundingClientRect().bottom > edge + 2)?.dataset.d ?? "";
    }
    const sp = new URLSearchParams(window.location.search);
    sp.delete("at"); sp.delete("date"); sp.delete("to"); sp.delete("teacher");
    if (top) sp.set("at", top);
    const qs = sp.toString();
    router.push(`/scheduling/settings/ishanga-sync?run=1&back=${encodeURIComponent(`${window.location.pathname}${qs ? `?${qs}` : ""}`)}`);
  };
  // The source mark of an app plan with no sheet entry (and the Key's): a thin pencil, 1.5px whatever its size.
  const pencil = <svg className="chi" viewBox="0 0 24 24" aria-hidden="true"><path vectorEffect="non-scaling-stroke" d="M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4M13.5 6.5l4 4" /></svg>;

  // The strip for a marked day: both sides in words, the sync time, who planned it (by name) and a link to the request or plan.
  const detail = (() => {
    if (!markAt) return null;
    const k = `${markAt.tid}|${markAt.d}`;
    const mk = marks.get(k), x = cells.get(k), sh = sheet.get(k);
    const who = teachers.find((t) => t.id === markAt.tid);
    if (!mk || !x || !who) return null;
    const plan = x.plan ? log.find((l) => l.text.includes(`for ${who.name}, ${rng(x.start, x.end)}.`) || l.text.startsWith(`Updated ${who.name}:`)) : undefined;
    return (
      <div className="igdet" role="status">
        <div className="bd">
          <b>{who.name} · {short(markAt.d)}</b>
          <span className="mut">{["Planned in the app", x.label, x.place].filter(Boolean).join(" · ")}</span>
          {mk.kind === "missing" && <span className="mut">Not in the sheet</span>}
          <span>Sheet: {(() => { const sc = sheetChips.get(k); return sc ? [sc.label, sc.place || sh?.place_text.trim()].filter(Boolean).join(" · ") : sh && sheetLine(sh) ? sheetLine(sh) : "nothing planned"; })()}</span>
          <span>App: {x.place ? `${x.label} · ${x.place}` : x.label}</span>
          <span className="mut">
            {lastSync ? `Sheet synced ${fmtAt(lastSync.at)}` : ""}
            {x.req ? <> · Assigned by {assignedBy === null ? "…" : assignedBy || "not recorded"} · <Link href={`/scheduling/${x.req.id}`}>Open request</Link></>
              : <> · Planned by {plan ? <Who email={plan.by_email} /> : "not recorded"} · <button type="button" className="iglk" onClick={() => openEntry(x, who.name)}>Open plan</button></>}
          </span>
        </div>
        <button type="button" className="igdx" aria-label="Close details" onClick={() => setMarkAt(null)}>&times;</button>
      </div>
    );
  })();

  // The same strip for a plan or sheet day whose request is assigned to another Ishanga.
  const elseDetail = (() => {
    if (!elseAt) return null;
    const m = matched.get(`${elseAt.tid}|${elseAt.d}`);
    const who = teachers.find((t) => t.id === elseAt.tid);
    if (!m?.other || !who) return null;
    const other = teachers.find((t) => t.id === m.other)?.name ?? "another Ishanga";
    const centre = m.req.city_id && cityNames[m.req.city_id] ? (cityNames[m.req.city_id].short_name ?? "").trim() || cityNames[m.req.city_id].name : m.req.cities?.name ?? "";
    return (
      <div className="igdet" role="status">
        <div className="bd">
          <b>{who.name} · {short(elseAt.d)}</b>
          <span>The request for {base(m.req.program_name)}{centre ? ` at ${centre}` : ""} is assigned to {other}.</span>
          <span className="mut"><Link href={`/scheduling/${m.req.id}`}>Open request</Link></span>
        </div>
        <button type="button" className="igdx" aria-label="Close details" onClick={() => setElseAt(null)}>&times;</button>
      </div>
    );
  })();

  // The strip for a sheet card that needs no plan here (place set, no request expected): where it comes from, and for someone who can plan,
  // "Add a plan in the app" (the same prefilled editor).
  const sheetDetail = (() => {
    if (!shAt) return null;
    const k = `${shAt.tid}|${shAt.d}`, sc = sheetChips.get(k), who = teachers.find((t) => t.id === shAt.tid);
    if (!sc || !who) return null;
    return (
      <div className="igdet" role="status">
        <div className="bd">
          <b>{who.name} · {short(shAt.d)}</b>
          <span className="mut">{["From the sheet", sc.label, sc.place].filter(Boolean).join(" · ")}</span>
          <span className="mut">{lastSync ? `Synced ${fmtAt(lastSync.at)}. ` : ""}Change it in the sheet.</span>
          {okFor(who) && <span><button type="button" className="iglk" onClick={() => openFromSheet(who, shAt.d)}>Add a plan in the app</button></span>}
        </div>
        <button type="button" className="igdx" aria-label="Close details" onClick={() => setShAt(null)}>&times;</button>
      </div>
    );
  })();


  const drawer = comp && (
    <>
      <div className="dh"><h2>{comp.mode === "edit" ? "Edit plan" : "Add program to the calendar"}</h2><button className="x" aria-label="Close" onClick={close}><svg className="cx" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 4l10 10M14 4L4 14"/></svg><svg className="bk" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 3L5 9l6 6"/></svg></button></div>
      <div className="db">
        {comp.fromSheet && <div className="mut igfromsh">{["From the sheet", comp.fromSheet.prog, comp.fromSheet.place || "place not set"].filter(Boolean).join(" · ")}</div>}
        {comp.mode === "edit" && (
          <>
            <div className="info"><b>{comp.people[0]}</b> · {typeOf(teachers.find((p) => p.name === comp.people[0]) ?? ({ capabilities: [], tags: [], full_time: false } as unknown as Teacher))}</div>
            {linked ? (
              <div className="info" style={{ justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <div>Centre request <b>{comp.req!.id.slice(0, 8)}</b><br />{comp.req!.program_name} · {[comp.req!.cities?.name, comp.req!.place?.trim()].filter(Boolean).join(" · ")}<br /><span className="mut">Change the person or dates from the request.</span></div>
                <Link href={`/scheduling/${comp.req!.id}`} className="o" style={{ textDecoration: "none", padding: "9px 14px", border: "1.5px solid var(--line)", borderRadius: 10, fontWeight: 600 }}>Open request</Link>
              </div>
            ) : <div className="mut">Not linked to a centre request.</div>}
            {canPlan && ro && <div className="info warnb">You can see this plan but not change it. Planning for full-time and Satsang ishangas is done by specific people.</div>}
            {comp.noRequest && <div className="info warnb">No request yet. A centre usually asks a month ahead.</div>}
          </>
        )}
        {warn && <div className="info warnb">{warn}</div>}
        <div><span className="lb">Program</span>
          <div className="igseg igprg" role="tablist">
            {([["c", "Centre"], ["r", "Central"], ["o", "Own time"]] as const).map(([k, t]) => (
              <button key={k} role="tab" aria-pressed={pgrp === k} onClick={() => { setPgrp(k); setAddOwn(false); }}>{t}</button>
            ))}
          </div>
          <div className="pg">
            {labels.filter((l) => l.kind === pgrp).map((l) => <button key={l.id} className="pc" disabled={ro || linked} style={{ ["--c" as string]: l.colour }} aria-pressed={!addOwn && comp.label === l.name} onClick={() => { setAddOwn(false); pick(l.name); }}><i />{l.name}</button>)}
            {!ro && !linked && <button type="button" className="pc add" aria-pressed={addOwn} onClick={() => setAddOwn(!addOwn)}>+ Add your own</button>}
            {!labels.some((l) => l.kind === pgrp) && !addOwn && (ro || linked) && <div className="mut">Nothing here yet.</div>}
          </div>
          {addOwn && (
            <div className="igcust">
              <label className="lb" htmlFor="pl_cn">New program for {pgrp === "c" ? "a centre" : pgrp === "r" ? "central" : "own time"}</label>
              <input id="pl_cn" maxLength={60} placeholder="For example, Death book launch" value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} />
              <span className="lb">Colour on the calendar</span>
              <div className="igsw2">{SW.map((c) => <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={custom.colour === c} style={{ background: c }} onClick={() => setCustom({ ...custom, colour: c })} />)}</div>
              <div className="mut">It is saved to the program list, so you can pick it again next time.</div>
            </div>
          )}
        </div>
        {(linked || pgrp !== "o") && (
          <div><label className="lb" htmlFor="pl_pl">Place</label>
            <select id="pl_pl" disabled={ro || linked} value={comp.place} onChange={(e) => setComp({ ...comp, place: e.target.value })}>
              <option value="">No place</option>{places.map((p) => <option key={p}>{p}</option>)}
            </select>
            {linked && <div className="mut" style={{ marginTop: 6 }}>This entry comes from a centre request, so its place is the request&rsquo;s centre. Change it from the request.</div>}</div>
        )}
        <div>
          <div className="two">
            <label>From<input type="date" value={comp.start} disabled={ro || linked} onChange={(e) => { const a = e.target.value; if (!a) return; const b = comp.end < a ? a : comp.end; setComp({ ...comp, start: a, end: b, touched: true }); if (comp.people[0]) setSel({ p: comp.people[0], ps: comp.people, a, b }); }} /></label>
            <label>To<input type="date" value={comp.end} disabled={ro || linked} onChange={(e) => { const b = e.target.value; if (!b) return; const a = b < comp.start ? b : comp.start; setComp({ ...comp, start: a, end: b < a ? a : b, touched: true }); }} /></label>
          </div>
          {!ro && !linked && (
            <div className="mini" style={{ marginTop: 8, marginBottom: 0 }}>
              {[1, 3, 5, 7].map((n) => <button key={n} type="button" onClick={() => setComp({ ...comp, end: isoAddDays(comp.start, n - 1), touched: true })}>{n === 1 ? "1 day" : `${n} days`}</button>)}
            </div>
          )}
          <div className="mut" style={{ marginTop: 6 }}>{len}</div>
        </div>
        {!linked && !ro && (
          <div><span className="lb">Status</span>
            <div className="igseg" role="group">
              <button aria-pressed={comp.status === "Planned"} onClick={() => setComp({ ...comp, status: "Planned" })}>Planned</button>
              <button aria-pressed={comp.status === "Confirmed"} onClick={() => setComp({ ...comp, status: "Confirmed" })}>Confirmed</button>
            </div>
          </div>
        )}
        {comp.mode === "new" && !ro && (() => {
          const rows = teachers.slice().sort((x, y) => Number(busyFor(x.id, comp.start, comp.end).length > 0) - Number(busyFor(y.id, comp.start, comp.end).length > 0));
          const q = whoQ.trim().toLowerCase();
          const vis = rows.filter((p) => (!q || p.name.toLowerCase().includes(q)) && (!freeOnly || !busyFor(p.id, comp.start, comp.end).length));
          const solo = comp.people.length === 1 && !whoOpen;
          return (
            <div><span className="lb">Who</span>
              {solo ? (
                <div className="igsolo"><span className="av">{ini(comp.people[0])}</span><b>{comp.people[0]}</b><button type="button" className="lk" onClick={() => setWhoOpen(true)}>Change or add people</button></div>
              ) : (
                <>
                  <div className="mini">
                    {teachers.length > 8 && <input type="search" aria-label="Search ishangas" placeholder="Search" value={whoQ} onChange={(e) => setWhoQ(e.target.value)} />}
                    <button type="button" aria-pressed={freeOnly} className={freeOnly ? "on" : ""} onClick={() => setFreeOnly(!freeOnly)}>Free on these dates</button>
                    <button type="button" onClick={() => setComp({ ...comp, people: vis.filter((p) => okFor(p) && !busyFor(p.id, comp.start, comp.end).length).map((p) => p.name) })}>Select all shown</button>
                    <button type="button" onClick={() => setComp({ ...comp, people: [] })}>Clear</button>
                  </div>
                  <div className="who">
                    {vis.map((p) => {
                      const b = busyFor(p.id, comp.start, comp.end), on = comp.people.includes(p.name);
                      return (
                        <label key={p.id} className={`wr${on ? " on" : ""}`} style={okFor(p) ? undefined : { opacity: 0.55 }}>
                          <input type="checkbox" checked={on} disabled={!okFor(p)} onChange={() => { const ppl = on ? comp.people.filter((x) => x !== p.name) : [...comp.people, p.name]; setComp({ ...comp, people: ppl }); setSel(ppl.length ? { p: ppl[0], ps: ppl, a: comp.start, b: comp.end } : null); }} />
                          <span className="av">{ini(p.name)}</span>
                          <span className="nm"><b>{p.name}</b><small className={b.length ? "bz" : ""}>{!okFor(p) ? "Planned by someone else" : b.length ? `On ${txt(b[0])}${b.length > 1 ? ` +${b.length - 1} more` : ""}` : typeOf(p)}</small></span>
                          {b.length > 0 && <span className="st b">Busy</span>}
                        </label>
                      );
                    })}
                    {!vis.length && <div className="mut">No one matches.</div>}
                  </div>
                </>
              )}
            </div>
          );
        })()}
      </div>
      {canSave && !linked && (addOwn ? custom.name.trim() : comp.label) && comp.people.length > 0 && (
        <div className="dsum"><b>{addOwn ? custom.name.trim() : comp.label}</b> · {comp.people.length > 2 ? `${comp.people.length} people` : comp.people.join(", ")} · {rng(comp.start, comp.end)} · {comp.status === "Confirmed" ? "Confirmed" : "Planned"}</div>
      )}
      <div className="df">
        {canSave && !linked && <button className="pri" onClick={save}>{comp.mode === "edit" ? "Save changes" : "Add to calendar"}</button>}
        {comp.mode === "edit" && canSave && !linked && <button className="dng" onClick={remove}>Remove</button>}
        <button className="o" onClick={close}>Cancel</button>
      </div>
    </>
  );

  // The request view: the same request panel the dashboard shows, in a drawer like the plan drawer. A sheet or app plan card says where it came from.
  const rqTop = (() => {
    if (!rqv) return null;
    const who = teachers.find((t) => t.id === rqv.tid)?.name ?? "An Ishanga";
    const k = `${rqv.tid}|${rqv.d}`;
    if (rqv.src === "sheet") {
      const sc = sheetChips.get(k), se = sheet.get(k);
      const prog = sc?.label || se?.program_text.trim() || "";
      const place = sc?.place || se?.place_text.trim() || "";   // as the chip shows it: the centre's short name or name, else the sheet's text
      return <div className="igrqfrom">{["From the sheet", who, place ? `${prog} at ${place}` : prog, lastSync ? `synced ${fmtAt(lastSync.at)}` : ""].filter(Boolean).join(" · ")}</div>;
    }
    if (rqv.src === "app" && rqv.entry) {
      const e = rqv.entry;
      return <div className="igrqfrom">{["Planned in the app", who, txt(e)].join(" · ")} · <button type="button" className="iglk" onClick={() => { const en = e; closeRq(); openEntry(en, who); }}>Open plan</button></div>;
    }
    return null;
  })();
  const rqList = rqv && rqv.list.length > 1 ? rqv.list : null;
  const centreOf = (r: Req) => (r.city_id && cityNames[r.city_id] ? cityNames[r.city_id].name : r.cities?.name ?? "");
  const rqDrawer = rqv && (
    <aside className="igrqd" role="dialog" aria-label={rqOpen ? "Request" : "Requests for this"}>
      <div className="dh"><h2>{rqOpen ? "Request" : `${rqv.list.length} requests match this`}</h2><button className="x" aria-label="Close" onClick={closeRq}><svg className="cx" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 4l10 10M14 4L4 14"/></svg><svg className="bk" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 3L5 9l6 6"/></svg></button></div>
      <div className="rb">
        {rqTop}
        {rqOpen ? (
          <>
            {rqList && <button type="button" className="iglk igrqall" onClick={() => setRqv({ ...rqv, open: "" })}>&lsaquo; All {rqList.length} requests</button>}
            {rqRow && rqRow.id === rqOpen ? <RequestPanel r={rqRow} onChanged={() => { loadRq(rqOpen); load(); }} />
              : <div className="sub">{rqErr || "Opening the request…"}</div>}
          </>
        ) : (
          <div className="igrql">
            {rqv.list.map((r) => (
              <button key={r.id} type="button" onClick={() => setRqv({ ...rqv, open: r.id })}>
                <b>{base(r.program_name)}{centreOf(r) ? ` at ${centreOf(r)}` : ""}</b>
                <small>{[r.start_date ? rng(r.start_date, endOf(r.start_date, r.end_date)) : "", r.status, r.created_at ? `Requested ${fmtAt(r.created_at)}` : ""].filter(Boolean).join(" · ")}</small>
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );

  return (
    <div className="igpage">
      {/* Two slim rows. Phones: the title with a ··· menu, one sync line, the filters in one sideways row. */}
      <div className="ighd">
        <div className="ighd1">
          <h1>Ishanga Calendar</h1>
          <span className="igsyn">
            {sync && <span className={sync.stale ? "igstale" : undefined}>{sync.text}</span>}
            {/* Only for people who may sync (the sync API's own check); hidden for everyone else, never just disabled. */}
            {canSyncRoles(me?.roles) && (
              <button type="button" className="igkbtn igsyncb" onClick={goSync}>
                <svg className="chi" viewBox="0 0 24 24" aria-hidden="true"><path vectorEffect="non-scaling-stroke" d="M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4" /></svg>Sync now
              </button>
            )}
          </span>
          <span className="igsp" />
          {canPlan && <button className="igadd igdesk" onClick={() => openNew()}><Ic n="plus" />Add program</button>}
          {canPlan && (
            <div className="igmore igphone">
              <button type="button" aria-label="More" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>···</button>
              {menuOpen && (
                <div className="igmenu" role="menu">
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); openNew(); }}>Add program</button>
                </div>
              )}
            </div>
          )}
        </div>
        {/* Row 2: the view switch (one line on phones too), then on the Calendar the programme chips, Filter and Key. */}
        <div className="ighd2">
          <div className="igtabs igview" role="tablist" aria-label="View">
            <button role="tab" aria-selected={tab === "cal"} onClick={() => setTab("cal")}><Ic n="calendar" />Calendar</button>
            <button role="tab" aria-selected={tab === "log"} onClick={() => { setTab("log"); setKeyOpen(false); setFltOpen(false); }}><Ic n="clock" />Changes</button>
            <button role="tab" aria-selected={tab === "hist"} onClick={() => { setTab("hist"); setKeyOpen(false); setFltOpen(false); }}><Ic n="refresh" />History</button>
          </div>
          {tab === "cal" && <div className="igchips igtyp" role="group" aria-label="Show">{types.map((k) => <button key={k} className="igchip" aria-pressed={ty === k} onClick={() => chooseType(k)}>{k}</button>)}</div>}
          {tab === "cal" && (
            <div className="igfltw">
              <button type="button" ref={fltBtn} className={`igkbtn igfbtn${fltOpen || fN ? " on" : ""}`} aria-haspopup="dialog" aria-expanded={fltOpen} onClick={() => { setFltOpen(!fltOpen); setKeyOpen(false); }}>
                <Ic n="filter" />Filter{fN > 0 && <i className="igdot igfn" aria-label={`${fN} on`}>{fN}</i>}
              </button>
              {fltOpen && (
                // The Requests screen's filter overlay (the same markup and classes: a bottom sheet on phones, here a popover on desktop).
                <div className="mfs igflt" role="dialog" aria-modal="true" aria-label="Filter">
                  <div className="mfsb" onClick={() => setFltOpen(false)} />
                  <div className="mfsp" ref={fltBox}>
                    <div className="mfsh"><b>Filter</b><button type="button" className="mfsx" onClick={() => { setFltOpen(false); fltBtn.current?.focus(); }} aria-label="Close">&times;</button></div>
                    <div className="mfl"><span>Show chips that are</span>
                      <span className="mfc igfltc">
                        {CHIP_FILTERS.map((f) => (
                          <button key={f.k} type="button" className={`fsb${show.includes(f.k) ? " on" : ""}`} aria-pressed={show.includes(f.k)} onClick={() => toggleShow(f.k)}>
                            <i className="igki" aria-hidden="true">{f.k === "norequest" ? <StateIcon s="nq" /> : f.k === "received" ? <StateIcon s="rr" /> : f.k === "confirmed" ? <StateIcon s="cf" /> : f.k === "apponly" ? pencil : <NeqIcon />}</i>
                            <span className="igfl1">{f.label}</span><span className="fcn">{fCounts[f.k]}</span>
                          </button>
                        ))}
                      </span>
                    </div>
                    {progs.length > 0 && (
                      <div className="mfl"><span>Programmes, from the dashboard</span>
                        <span className="mfc">{progs.map((g) => <button key={g} type="button" className="fsb on" aria-pressed="true" onClick={() => setShow(show, progs.filter((x) => x !== g))}>{g}</button>)}</span>
                      </div>
                    )}
                    <div className="mfsf">
                      <button type="button" className="o" disabled={!fN} onClick={() => setShow([], [])}>Clear</button>
                      <button type="button" className="mfdn" onClick={() => { setFltOpen(false); fltBtn.current?.focus(); }}>Done</button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
          {tab === "cal" && <button type="button" className={`igkbtn${keyOpen ? " on" : ""}`} aria-expanded={keyOpen} onClick={() => { setKeyOpen(!keyOpen); setFltOpen(false); }}>Key{hidN > 0 && <i className="igdot" aria-hidden="true">{hidN}</i>}</button>}
        </div>
        {tab === "cal" && keyOpen && (
          <div className="igkpop" role="dialog" aria-label="Key">
            <div className="igkln"><div className="igkl2">
              <span><i className="igki" aria-hidden="true"><StateIcon s="nq" /></i>no request yet</span>
              <span><i className="igki" aria-hidden="true"><StateIcon s="rr" /></i>request received</span>
              <span><i className="igki" aria-hidden="true"><StateIcon s="cf" /></i>confirmed</span>
              <span><i className="igki pen" aria-hidden="true">{pencil}</i>planned in the app only</span>
              <span><i className="igki" aria-hidden="true"><NeqIcon /></i>the sheet says something else</span>
            </div><button type="button" className="igdx" aria-label="Close the key" onClick={() => setKeyOpen(false)}>&times;</button></div>
            {usedLabels.length > 0 && <div className="igkhr"><b className="igkh">Programs shown</b>{hidN > 0 && <button type="button" className="iglk" onClick={() => setHide([])}>Show all programs</button>}</div>}
            <div className="igkchips">
              {usedLabels.map((l) => <button key={l.id} type="button" className="igchip" style={{ ["--c" as string]: l.colour }} aria-pressed={!hide.includes(l.name)} onClick={() => toggleProg(l.name)}><i />{l.name}</button>)}
            </div>
          </div>
        )}
      </div>
      {err && <div className="err" role="alert">{err}</div>}

      {tab === "cal" ? (
        <>
          {fromReq && <button type="button" className="igfrom" onClick={() => { setFromReq(null); gridRef.current?.scrollTo({ top: 0, left: 0 }); }}><span>{`Showing ${rng(fromReq.a, fromReq.b)} from the request`}</span><span className="igfx">Show all<span aria-hidden="true">&times;</span></span></button>}
          {more && !hinted && <div className="ighint">Swipe sideways to see more people →</div>}
          <div className={`igwrap${more ? " more" : ""}`}>
          <div className="iggrid" ref={gridRef} onPointerDown={startDrag} onMouseDown={pressFocus} onScroll={() => { checkMore(); const g = gridRef.current; if (g && g.scrollLeft > 8 && !hinted) { setHinted(true); try { sessionStorage.setItem("sch.igswiped", "1"); } catch { /* shows again next time */ } } }}>
            <table className="igt">
              <thead><tr><th className="corner">Date</th>{shown.map((p) => <th key={p.id} title={p.name}><b><span className="nfull">{p.name}</span><span className="nshort">{shortNm.get(p.id) ?? p.name}</span></b><i>{typeOf(p)}</i></th>)}</tr></thead>
              <tbody>
                {visDays.map((d, i) => {
                  const dt = new Date(`${d}T00:00:00Z`);
                  const w = dt.getUTCDay(), we = w === 0 || w === 6;
                  const free = shown.filter((p) => !planAt(p.id, d) && !(SHEET_ENTRY_MAKES_BUSY && sheetBusy(p.id, d))).length;
                  const nd = shown.filter((p) => marks.has(`${p.id}|${d}`)).length;
                  const isToday = d === today;
                  return (
                    <FragmentRow key={d} header={i === 0 || visDays[i - 1].slice(0, 7) !== d.slice(0, 7) ? `${MONF[dt.getUTCMonth()]} ${dt.getUTCFullYear()}` : null} cols={shown.length + 1}>
                      <tr data-d={d} className={`${we ? "we " : ""}${isToday ? "today" : ""}`}>
                        <th className="dc" scope="row"><b>{dt.getUTCDate()} {MON[dt.getUTCMonth()]}</b><span>{WD[w]}{isToday && <i className="igtb">Today</i>}</span><span className="igfc"><em className={free ? "" : "z"}>{free}<small className="fw"> free</small></em>{nd > 0 && <small className="igdn" title={`${nd} difference${nd === 1 ? "" : "s"} from the sheet`}>≠ {nd}</small>}</span></th>
                        {shown.map((p) => {
                          const x = planAt(p.id, d);
                          const se = synced ? sheet.get(`${p.id}|${d}`) : undefined;
                          const sl = se ? sheetLine(se) : "";
                          const org = orgs.get(`${p.id}|${d}`) ?? "", trv = !!cd?.travel.has(`${p.id}|${d}`);   // a travel day: words only, it makes nobody busy
                          const tail = [org, trv ? "travel day" : ""].filter(Boolean).join(" · ");
                          const mk = marks.get(`${p.id}|${d}`);
                          const mkText = mk ? (mk.kind === "missing" ? "Not in the sheet" : "Differs from the sheet") : "";
                          const inSel = sel && (sel.ps ? sel.ps.includes(p.name) : sel.p === p.name) && d >= sel.a && d <= sel.b;
                          const filled = cellView(!!x, mk, !!sheetChips.get(`${p.id}|${d}`)) !== "none";
                          // Every chip is filled in its programme colour; its state is one icon in the top-right corner (chipState): nq dashed ring
                          // (no request yet: exactly the ○ days the dashboard counts as Planned), rr clock (request received, not confirmed), cf solid disc with a tick
                          // (confirmed or assigned), none when no request is expected.
                          const scx = sheetChips.get(`${p.id}|${d}`);
                          const look = info.get(`${p.id}|${d}`)?.look ?? null;   // the state icon, from the shared cell model (chipState)
                          const lookWord = look === "rr" ? "request received, not confirmed" : look === "nq" ? "no request yet" : look === "cf" ? "confirmed" : "";
                          // Hidden by the Filter: the chip is not drawn, so the cell looks empty and acts as one: for someone who can plan for this Ishanga it is an
                          // empty plannable cell (pointer, patch, click or drag plans; its label says a chip is hidden), as a cell with chips also takes a new
                          // plan. For anyone else it is inert (no patch, not a button).
                          if (filled && !keep(`${p.id}|${d}`)) return okFor(p) ? (
                            <td key={p.id} data-t={p.id} className={`c free ck cp fh${inSel ? " sel" : ""}`} tabIndex={0} role="button"
                              aria-label={`Add a plan on ${p.name}, ${short(d)}. A chip here is hidden by the filter`}
                              onClick={() => { if (sup.current) return; openNew({ p: p.name, a: d, b: d }); }}
                              onKeyDown={(e) => { if (e.key !== "Enter" && e.key !== " ") return; e.preventDefault(); openNew({ p: p.name, a: d, b: d }); }}>
                              <span className="igpatch" aria-hidden="true" />
                            </td>
                          ) : <td key={p.id} data-t={p.id} className="c fo" aria-label={`${p.name}, ${short(d)}, hidden by the filter`} />;
                          // Only cells whose click does something are buttons: any chip (it opens its request, plan or details), or an empty cell this person can plan.
                          const ck = !!x || !!scx || okFor(p);
                          return (
                            <td key={p.id} data-t={p.id} className={`c ${x ? "has" : "free"}${ck ? " ck" : ""}${filled ? " igfl" : ""}${!x && okFor(p) && sheetChips.get(`${p.id}|${d}`) ? " igsh" : ""}${okFor(p) ? " cp" : ""}${mk ? " dif" : ""}${jump && (!jump.t || jump.t === p.id) && d >= jump.a && d <= jump.b ? " jmp" : ""}${inSel ? " sel" : ""}${(x ? hide.includes(x.label) : !!sheetChips.get(`${p.id}|${d}`)?.matched && hide.includes(sheetChips.get(`${p.id}|${d}`)!.label)) ? " dim" : ""}`} tabIndex={ck ? 0 : undefined} role={ck ? "button" : undefined}
                              style={x ? ({ ["--c" as string]: x.colour, ["--ci" as string]: chipInk(x.colour) } as React.CSSProperties) : undefined}
                              aria-label={`${x ? `${p.name}, ${short(d)}, ${txt(x)}, ${lookWord}` : !filled && okFor(p) ? `Add a plan on ${p.name}, ${short(d)}` : `${p.name}, ${short(d)}, ${lookWord || "free"}`}${sl ? `. Sheet: ${sl}` : ""}${trv ? ". Travel day" : ""}${mkText ? `. ${mkText}` : ""}`}
                              onFocus={(e) => roomFor(e.currentTarget)}
                              onMouseEnter={(e) => roomFor(e.currentTarget)}
                              onClick={() => { if (sup.current) return; if (x) tapEntry(x, p, d); else if (sheetChips.get(`${p.id}|${d}`)) sheetTap(p, d); else if (okFor(p)) openNew({ p: p.name, a: d, b: d }); }}
                              onKeyDown={(e) => { if (e.key !== "Enter" && e.key !== " ") return; e.preventDefault(); if (x) tapEntry(x, p, d); else if (sheetChips.get(`${p.id}|${d}`)) sheetTap(p, d); else if (okFor(p)) openNew({ p: p.name, a: d, b: d }); }}>
                              {/* Where a plan can be started: a soft patch with a "+" on hover and keyboard focus. In an empty cell the cell itself is
                                  the button ("Add a plan on …") and the patch only shows it. In a cell with chips the patch is its own button in the free space
                                  under the last chip (when there is 10px or more), so it never covers a chip; it comes before the chips, out of the flow, so a
                                  row never changes height. A press in the cell or on the patch starts a drag (startDrag, on the grid); Enter, Space or a click plans. */}
                              {okFor(p) && (filled ? (
                                <button type="button" className="igpatch" aria-label={`Add a plan on ${p.name}, ${short(d)}`} title="Add a plan"
                                  onFocus={(e) => roomFor(e.currentTarget.parentElement as HTMLElement)}
                                  onKeyDown={(e) => e.stopPropagation()}
                                  onClick={(e) => { e.stopPropagation(); if (sup.current) return; if (!x && sheetChips.get(`${p.id}|${d}`)) openFromSheet(p, d); else openNew({ p: p.name, a: d, b: d }); }} />
                              ) : <span className="igpatch" aria-hidden="true" />)}
                              {(() => {
                                const sc = sheetChips.get(`${p.id}|${d}`) ?? null;
                                const v = cellView(!!x, mk, !!sc);
                                if (v === "none") return trv ? <span className="igtrv">Travel day</span> : null;
                                // Every chip has two lines, so all chips are the same height: with no place the second line says "Place not set" (quiet).
                                // A sheet entry with only a place shows the place as its first line; its second line is kept, blank.
                                // A chip is a three-column grid: the pencil in the left column, the name and place in the middle, the ≠ and the state icon together in the
                                // right column (≠ first). Both side columns are as wide as the wider one needs (chipCols: class cw0, cw16, cw20, cw38).
                                const first = (label: string) => <span className="chn"><b>{label}</b></span>;
                                const stateIcon = (s: typeof look) => s ? <span className="chs" role="img" aria-label={STATE_TITLE[s]} title={STATE_TITLE[s]}><StateIcon s={s} /></span> : null;
                                // ≠ in the bottom-right corner: the sheet says something else, or nothing; its words are in its title and the details.
                                const neqBtn = (
                                  <button type="button" className="igneqi" aria-label={`${mkText || "Not in the sheet"}: details`} title={mkText || "Not in the sheet"}
                                    onMouseDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}
                                    onClick={(e) => { e.stopPropagation(); setMarkAt({ tid: p.id, d }); }}><NeqIcon /></button>
                                );
                                // The request this plan stands for is assigned to someone else: "≠" too. Its tap opens that request (the details strip for
                                // someone who cannot read requests).
                                const hasElse = !!matched.get(`${p.id}|${d}`)?.other;
                                const elseBtn = (src: "sheet" | "app") => hasElse ? (
                                  <button type="button" className="igneqi" aria-label="The request is assigned to another Ishanga: details" title="Assigned to another Ishanga"
                                    onMouseDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}
                                    onClick={(e) => { e.stopPropagation(); if (!openReq(hitAt(p.id, d), { src, tid: p.id, d, entry: src === "app" && x ? x : undefined })) setElseAt({ tid: p.id, d }); }}><NeqIcon /></button>
                                ) : null;
                                const appSym = x ? (v === "missing" || v === "both" ? neqBtn : x.plan && hasElse ? elseBtn("app") : null) : null;
                                const sheetSym = sc ? elseBtn("sheet") : null;
                                // The pencil: an app plan with no sheet entry, for an Ishanga who has a sheet column.
                                const pen = !!x && v === "missing" && sheetCols.has(p.id);
                                const appChip = x ? (
                                  <div className={`ch${look ? ` st-${look}` : ""} cw${chipCols({ pen, neq: !!appSym, state: !!look })}${chipInk(x.colour) !== CHIP_INK ? " dk" : ""}`}>
                                    {pen && <span className="chp" role="img" aria-label="Planned in the app" title="Planned in the app">{pencil}</span>}
                                    <span className="chm">{first(x.label)}{x.place ? <small>{[x.place, tail].filter(Boolean).join(" · ")}</small> : <small className="nopl">{["Place not set", tail].filter(Boolean).join(" · ")}</small>}</span>
                                    {(appSym || look) && <span className="chig">{appSym}{stateIcon(look)}</span>}
                                  </div>
                                ) : null;
                                // A sheet chip looks like a plan chip and is never changed here. Its tap: sheetTap (the request it stands for, the prefilled plan
                                // editor, or the "From the sheet" strip). A drag across it still plans. Beside an app plan it has no state icon (the app chip has it).
                                const shLook = x ? null : look;
                                const sheetEl = sc ? (
                                  <div className={`ch shc${shLook ? ` st-${shLook}` : ""} cw${chipCols({ pen: false, neq: !!sheetSym, state: !!shLook })}${chipInk(sc.colour) !== CHIP_INK ? " dk" : ""}`} style={{ ["--c" as string]: sc.colour, ["--ci" as string]: chipInk(sc.colour) } as React.CSSProperties}
                                    onClick={(e) => { e.stopPropagation(); if (sup.current) return; sheetTap(p, d); }}>
                                    <span className="chm">{first(sc.label)}{sc.place ? <small>{[sc.place, tail].filter(Boolean).join(" · ")}</small> : se?.place_text.trim() ? <small aria-hidden="true">&nbsp;</small> : <small className="nopl">Place not set</small>}</span>
                                    {(sheetSym || shLook) && <span className="chig">{sheetSym}{stateIcon(shLook)}</span>}
                                  </div>
                                ) : null;
                                if (v === "app") return appChip;
                                if (v === "sheet") return sheetEl;
                                if (v === "missing") return <div className="igmk">{appChip}</div>;
                                // Differs from the sheet: both chips, sheet first; the ≠ in the app chip opens the details.
                                return <div className="igmk">{sheetEl}{appChip}</div>;
                              })()}
                            </td>
                          );
                        })}
                      </tr>
                    </FragmentRow>
                  );
                })}
              </tbody>
            </table>
          </div>
          </div>
          {shown.length === 0 && <div className="sub">No Ishangas match this filter.</div>}
          {filtering && visDays.length === 0 && shown.length > 0 && <div className="sub">No chips match the filter. <button type="button" className="iglk" onClick={() => setShow([], [])}>Clear the filter</button></div>}
          {detail}
          {elseDetail}
          {sheetDetail}
        </>
      ) : tab === "hist" ? (
        <SyncHistory today={today} last={last} onOpen={(tid, d) => { jumped.current = false; setJump({ a: d, b: d, t: tid }); setTab("cal"); }} />
      ) : log.length === 0 ? (
        <div className="card"><div className="sub">Nothing has changed yet. Plans you add, confirm or remove will be listed here.</div></div>
      ) : (
        <>
          <div className="pgtopw"><Pager total={log.length} page={logPage} size={20} onPage={setLogPage} label="changes" /></div>
          <div className="iglog">
            {pageLog.map((l) => { const k = KIND_ICON[l.kind] ?? KIND_ICON.e; return (
              <div className="ev" key={l.id}><span className={`icn ${k[1]}`}><Ic n={k[0]} /></span><div className="bd"><time>{new Date(l.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</time><b><Who email={l.by_email} /></b> {l.text}</div></div>
            ); })}
          </div>
          <div className="pgbotw"><Pager total={log.length} page={logPage} size={20} onPage={(n) => { setLogPage(n); window.scrollTo({ top: 0 }); }} label="changes" /></div>
        </>
      )}

      <div className={`igbk${comp ? " on" : ""}`} onClick={close} />
      <aside className={`igdr${comp ? " on" : ""}`} role="dialog" aria-label="Plan a program">{drawer}</aside>
      {ps && cd && <ProgramSheet key={ps.block ? ps.block.key : `new|${ps.start}`} data={cd} open={ps} canPlan={canPlan} onClose={closePs}
        onSaved={(m) => { closePs(); load(); say(m); }} onVolunteer={(v) => setCd((d) => d && withVolunteer(d, v))}
        onRequest={(id) => { const r = cd.reqs.find((x) => x.id === id); if (!r) return; const b = ps.block; closePs(); openReq([r as Req], { src: "req", tid: b?.members[0]?.teacher_id ?? "", d: b?.start ?? today }); }} />}
      {rqv && <div className="igbk on" onClick={closeRq} />}
      {rqDrawer}
      <div className={`igtoast${toast ? " on" : ""}`} role="status">{toast}</div>
    </div>
  );
}

function FragmentRow({ header, cols, children }: { header: string | null; cols: number; children: React.ReactNode }) {
  return (
    <>
      {header && <tr className="mrow"><td colSpan={cols}><span className="mrt">{header}</span></td></tr>}
      {children}
    </>
  );
}
