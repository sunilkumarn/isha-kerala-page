import { NextResponse } from "next/server";
import { caller, canSync, todayIst } from "@/lib/ishangaServer";
import { ACTIVE_STATUSES, isoAddDays, labelForRequest, onCalendar } from "@/lib/scheduling";
import {
  withCentres,
  CAL_DAYS, calendarCells, calendarMarks, clearedDays, coverage, extraSpans, extrasByRequest, noFullCover, openCircles, planRuns, plannedItems, requestMatches, sheetChip,
  type CalPlan, type CalReq, type CityName, type SyncNotice, type PlaceMap, type PlannedItem, type SheetChip,
} from "@/lib/ishangaSheet";

// The dashboard's "Planned, no request yet": the Ishanga Calendar's ○ chips (for the All filter, the calendar's own window) grouped into
// planned items, worked out by the same shared code as the calendar. Reads only the database with the person's own sign-in; no Google calls.
// For scheduling and admins. Kept for about five minutes, so a dashboard load costs one read at most.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Label = { id: string; name: string; colour: string; kind: string; program: string; progDays: number; language: string };
type Teacher = { id: string; name: string; full_time: boolean | null; tags: string[] | null; capabilities: string[] | null };
export type PlannedResult = {
  total: number;
  byProgram: Record<string, number>;
  next: { program: string; label: string; teacher_id: string; teacher: string; start: string; end: string; place: string } | null;
  /** Confirmed requests with no Ishanga there for the whole program (worked out live from their plans): how many, and which. */
  noFull: { n: number; ids: string[] };
};

const TTL = 5 * 60 * 1000;
let memo: { at: number; day: string; data: PlannedResult } | null = null;

export async function GET(req: Request) {
  const c = await caller(req);
  if (!c || !canSync(c)) return NextResponse.json({ error: "Only the scheduling volunteers and admins see this." }, { status: 403 });
  const today = todayIst();
  if (memo && memo.day === today && Date.now() - memo.at < TTL) return NextResponse.json(memo.data);
  const last = isoAddDays(today, CAL_DAYS - 1);
  const db = c.db;
  const [t, l, p, r, ci, se, sl, sp, ps, ri, nt] = await Promise.all([
    db.from("teachers").select("id, name, full_time, tags, capabilities").eq("active", true),
    db.from("plan_labels").select("id, label, colour, kind, program_name, days, language"),
    db.from("teacher_plans").select("id, teacher_id, label_id, start_date, end_date, place, status").lte("start_date", last),
    db.from("requests").select("id, program_name, status, start_date, end_date, language, teacher_id, city_id, place:details->>place, cities(name)").in("status", ACTIVE_STATUSES).lte("start_date", last).limit(3000),   // unassigned too: a request that arrived stands for its plan
    db.from("cities").select("id, name, short_name").then(async (x) => (x.error ? await db.from("cities").select("id, name") : x)),
    db.from("ishanga_calendar_entries").select("teacher_id, entry_date, program_text, place_text, edited_in_app").gte("entry_date", today).lte("entry_date", last).limit(5000)
      .then(async (x) => (x.error ? await db.from("ishanga_calendar_entries").select("teacher_id, entry_date, program_text, place_text").gte("entry_date", today).lte("entry_date", last).limit(5000) : x)),   // before SQL 202
    db.from("ishanga_calendar_sync_log").select("at").eq("kind", "sync").order("at", { ascending: false }).limit(1),
    db.from("ishanga_calendar_place_map").select("place_key, kind, city_id"),
    db.from("program_setup").select("name, scheduled_in_app").then(async (x) => (x.error ? await db.from("program_setup").select("name") : x)),
    // Extra Ishangas on requests (SQL 174); unreadable means main Ishangas only, as before.
    db.from("request_ishangas").select("request_id, teacher_id, added_at").limit(10000),
    // The days earlier syncs took away from a request; unreadable means none.
    db.from("request_history").select("request_id, at, changes").eq("action", "Ishanga calendar changed").not("changes->days", "is", null).order("at", { ascending: false }).limit(1000),
  ]);
  const err = t.error ?? l.error ?? p.error ?? r.error ?? ci.error;
  if (err) return NextResponse.json({ error: err.message }, { status: 500 });

  const teachers = ((t.data ?? []) as Teacher[]).filter(onCalendar);
  const onCal = new Set(teachers.map((x) => x.id));
  const labels: Label[] = ((l.data ?? []) as { id: string; label: string; colour: string | null; kind: string | null; program_name: string | null; days: number | null; language: string | null }[])
    .map((x) => ({ id: x.id, name: x.label, colour: x.colour ?? "#E6E6E6", kind: x.kind ?? "c", program: x.program_name ?? "", progDays: x.days ?? 0, language: x.language ?? "" }));
  const plans = ((p.data ?? []) as CalPlan[]).filter((x) => (x.end_date ?? x.start_date) >= today);
  const reqs = ((r.data ?? []) as unknown as CalReq[]).filter((x) => x.start_date && (x.end_date ?? x.start_date) >= today);
  const cityRows = (ci.data ?? []) as { id: string; name: string; short_name?: string | null }[];
  const cityIds = new Map(cityRows.map((x) => [x.name.trim().toLowerCase(), x.id]));
  const cities: Record<string, CityName> = Object.fromEntries(cityRows.map((x) => [x.id, { name: x.name, short_name: x.short_name ?? null }]));
  // The sheet is optional: never synced (or not readable) means app plans only.
  const lastSync = sl.error ? null : (((sl.data ?? []) as { at: string }[])[0] ?? null);
  const rows = se.error || !lastSync ? [] : ((se.data ?? []) as { teacher_id: string; entry_date: string; program_text: string | null; place_text: string | null; edited_in_app?: boolean | null }[]);
  const edited = new Set(rows.filter((x) => x.edited_in_app).map((x) => `${x.teacher_id}|${x.entry_date}`));
  const sheet = new Map(rows.map((x) => [`${x.teacher_id}|${x.entry_date}`, { program_text: x.program_text ?? "", place_text: x.place_text ?? "" }]));
  const coveredTo = rows.reduce((m, x) => (x.entry_date > m ? x.entry_date : m), "");
  const places: PlaceMap = sp.error ? {} : withCentres(Object.fromEntries(((sp.data ?? []) as { place_key: string; kind: PlaceMap[string]["kind"]; city_id: string | null }[]).map((x) => [x.place_key, { kind: x.kind, city_id: x.city_id }])), cityRows);
  const inApp = new Set<string>();
  ((ps.data ?? []) as { name: string; scheduled_in_app?: boolean | null }[]).forEach((x) => { if (x.scheduled_in_app) { inApp.add(x.name); inApp.add(x.name.replace(/\s*\(Private institution\)\s*$/i, "")); } });

  // The calendar's day for the sync time, as the browser in India sees it.
  const syncDay = lastSync ? new Date(new Date(lastSync.at).getTime() + 19800000).toISOString().slice(0, 10) : "";
  const reqLabel = (x: CalReq) => labelForRequest(x, labels);
  const extras = extrasByRequest(ri.error ? null : ((ri.data ?? []) as { request_id: string; teacher_id: string }[]), new Map(reqs.map((x) => [x.id, x.teacher_id])));
  const cleared = clearedDays(nt.error ? null : (nt.data as SyncNotice[] | null), ri.error ? null : ri.data);
  const runs = planRuns({ plans, sheet: lastSync ? sheet : new Map(), labels, places, cityIds });
  const spans = extras.size ? extraSpans(reqs, extras, runs, reqLabel, { sheet, labels, places, cleared }) : undefined;
  const cells = calendarCells({ plans, reqs, labels, reqLabel, today, last, inApp: (x) => inApp.has(x), spans });
  const marks = calendarMarks({ cells, labels, reqLabel, synced: !!lastSync, syncDay, coveredTo, sheet, cityIds, places, cleared, edited });
  const sheetChips = new Map<string, SheetChip>();
  if (lastSync) sheet.forEach((e, k) => { const ch = sheetChip(e, labels, places, cities); if (ch) sheetChips.set(k, ch); });
  const matched = requestMatches({ plans, sheet: lastSync ? sheet : new Map(), labels, places, cityIds, reqs, reqLabel, from: today, to: last, active: ACTIVE_STATUSES, extras });
  const circles = openCircles({ cells, marks, sheetChips, labels, onCal: (id) => onCal.has(id), requests: reqs, active: ACTIVE_STATUSES, inApp: (x) => inApp.has(x), today, cityIds, cities, matched });
  const items: PlannedItem[] = plannedItems(circles);

  const byProgram: Record<string, number> = {};
  items.forEach((x) => { byProgram[x.program] = (byProgram[x.program] ?? 0) + 1; });
  const n = items[0];
  const names = new Map(teachers.map((x) => [x.id, x.name]));
  // Confirmed requests where nobody on them is there for the whole program.
  const noFull = reqs.filter((x) => (x.status === "Awaiting Web Update" || x.status === "Web updated")
    && noFullCover(coverage([...(x.teacher_id ? [x.teacher_id] : []), ...(extras.get(x.id) ?? [])], runs, x, reqLabel(x)))).map((x) => x.id);
  const data: PlannedResult = {
    noFull: { n: noFull.length, ids: noFull },
    total: items.length,
    byProgram,
    next: n ? { program: n.program, label: n.label, teacher_id: n.teacher_id, teacher: names.get(n.teacher_id) ?? "", start: n.start, end: n.end, place: n.place } : null,
  };
  memo = { at: Date.now(), day: today, data };
  return NextResponse.json(data);
}
