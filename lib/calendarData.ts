import { supabase } from "@/lib/supabase";
import { ACTIVE_STATUSES, isoAddDays, labelForRequest, onCalendar } from "@/lib/scheduling";
import {
  withCentres,
  NEUTRAL_CHIP, TRAVEL_DAYS, buildBlocks, extrasByRequest, planRuns, travelMap,
  type Block, type BlockCtx, type BlockLabel, type CityName, type DayRow, type PlaceMap, type PlanRow, type ProgramRow, type TravelDay,
} from "@/lib/ishangaSheet";

export type CalTeacher = { id: string; name: string; capabilities: string[]; full_time: boolean; tags: string[] };
export type CalVolunteer = { id: string; name: string; phone: string | null; active: boolean };
export type CalendarReq = { id: string; program_name: string; status: string; start_date: string | null; end_date: string | null; language: string | null; teacher_id: string | null; city_id: string | null; created_at: string | null; place: string | null; cities: { name: string } | null };
/** The programs between two dates, as the Program calendar, the Ishanga calendar's edit sheet and the pickers read them. */
export type CalendarData = {
  /** SQL 202 has been run. False: the calendars work as they did before it. Who may edit is the page's own check. */
  ready: boolean; error: string | null;
  /** SQL 203 has been run: a program can be planned before anyone is chosen. */
  noOneOk: boolean;
  /** SQL 204 has been run: labels say whether they are programs. */
  flagged: boolean;
  /** teachers: the Ishangas on the calendar, for the pickers. names: everyone, for showing. hatha: Hatha teachers only, who are no Ishangas. */
  teachers: CalTeacher[]; names: Map<string, string>; hatha: Set<string>; labels: (BlockLabel & { days: number })[]; volunteers: CalVolunteer[]; centres: string[];
  ctx: BlockCtx<BlockLabel & { days: number }>; blocks: Block[]; rows: Map<string, DayRow>; reqs: CalendarReq[]; travel: Map<string, TravelDay>; lastSync: string | null;
  /** The rows as they were read, for the Ishanga calendar, so that page does not read the same lists a second time. */
  raw: CalendarRaw;
};
export type RawLabel = { id: string; label: string; colour: string | null; kind: string | null; default_days: number | null; program_name: string | null; days: number | null; language: string | null; allow_volunteers?: boolean | null; travel_days?: number | null; is_program?: boolean | null };
export type CalendarRaw = {
  teachers: CalTeacher[]; labels: RawLabel[]; plans: PlanRow[]; reqs: CalendarReq[]; cities: { id: string; name: string; short_name?: string | null }[]; entries: DayRow[]; places: PlaceMap;
  /** null: the table could not be read. */
  extras: { request_id: string; teacher_id: string; added_at: string }[] | null; sync: { at: string; by_name: string } | null;
};
/** Days read before and after the ones asked for, so a program that began earlier, and travel days beside a request, are whole. */
const AROUND = 21;

export async function loadCalendarData(from: string, to: string): Promise<CalendarData> {
  const a = isoAddDays(from, -AROUND), b = isoAddDays(to, AROUND);
  const open = `end_date.gte.${a},and(end_date.is.null,start_date.gte.${a})`;
  const entries = async (cols: string) => {
    const all: DayRow[] = [];
    for (let i = 0; ; i += 1000) {
      const r = await supabase.from("ishanga_calendar_entries").select(cols).gte("entry_date", a).lte("entry_date", b).order("entry_date").order("teacher_id").range(i, i + 999);
      if (r.error) return null;
      all.push(...((r.data ?? []) as unknown as DayRow[]));
      if ((r.data ?? []).length < 1000) return all;
    }
  };
  const planCols = "id, teacher_id, label_id, start_date, end_date, place, status", labelCols = "id, label, colour, kind, default_days, program_name, days, language";
  const plansOf = (cols: string) => supabase.from("teacher_plans").select(cols).lte("start_date", b).or(open).limit(5000);
  const progCols = "id, label_id, title, start_date, end_date, place, organisation, status, request_id";
  const programsOf = (cols: string) => supabase.from("calendar_programs").select(cols).lte("start_date", b).gte("end_date", a).order("id").limit(3000);
  const labelsOf = (cols: string) => supabase.from("plan_labels").select(cols).order("label");
  let noOneOk = true, flagged = true;
  // Each read falls back to the columns that were there before SQL 202.
  const [t, l, p, r, c, e, m, x, s, pr, pv, vo] = await Promise.all([
    supabase.from("teachers").select("id, name, capabilities, full_time, tags").eq("active", true).order("name"),
    labelsOf(`${labelCols}, allow_volunteers, travel_days, is_program`).then(async (q) => { if (!q.error) return q; flagged = false; const w = await labelsOf(`${labelCols}, allow_volunteers, travel_days`); return w.error ? await labelsOf(labelCols) : w; }),   // before SQL 204, before SQL 202
    plansOf(`${planCols}, program_id, organisation`).then(async (q) => (q.error ? await plansOf(planCols) : q)),
    supabase.from("requests").select("id, program_name, status, start_date, end_date, language, teacher_id, city_id, created_at, place:details->>place, cities(name)").in("status", ACTIVE_STATUSES).lte("start_date", b).or(open).limit(3000),
    supabase.from("cities").select("id, name, short_name").order("name").then(async (q) => (q.error ? await supabase.from("cities").select("id, name").order("name") : q)),
    entries("teacher_id, entry_date, program_text, place_text, edited_in_app, edited_by, edited_at, program_id, organisation").then(async (q) => q ?? (await entries("teacher_id, entry_date, program_text, place_text"))),
    supabase.from("ishanga_calendar_place_map").select("place_key, kind, city_id"),
    supabase.from("request_ishangas").select("request_id, teacher_id, added_at").limit(10000),
    supabase.from("ishanga_calendar_sync_log").select("at, by_name").eq("kind", "sync").order("at", { ascending: false }).limit(1),
    programsOf(`${progCols}, unassigned`).then(async (q) => { if (!q.error) return q; noOneOk = false; return programsOf(progCols); }),   // before SQL 203
    supabase.from("calendar_program_volunteers").select("program_id, volunteer_id").limit(10000),
    supabase.from("volunteers").select("id, name, phone, active").order("name"),
  ]);
  const rawLabels = (l.data ?? []) as unknown as RawLabel[];
  const labels = rawLabels
    .map((y) => ({ id: y.id, name: y.label, colour: y.colour ?? NEUTRAL_CHIP, kind: y.kind ?? "c", days: y.default_days ?? 1, program: y.program_name ?? "", progDays: y.days ?? 0, language: y.language ?? "", allowVolunteers: !!y.allow_volunteers, travelDays: y.travel_days ?? TRAVEL_DAYS, isProgram: !!y.is_program }));
  const cityRows = (c.data ?? []) as { id: string; name: string; short_name?: string | null }[];
  const cities: Record<string, CityName> = Object.fromEntries(cityRows.map((y) => [y.id, { name: y.name, short_name: y.short_name ?? null }]));
  const cityIds = new Map(cityRows.map((y) => [y.name.trim().toLowerCase(), y.id]));
  const places: PlaceMap = m.error ? {} : withCentres(Object.fromEntries(((m.data ?? []) as { place_key: string; kind: PlaceMap[string]["kind"]; city_id: string | null }[]).map((y) => [y.place_key, { kind: y.kind, city_id: y.city_id }])), cityRows);
  const teachers = (t.data ?? []) as CalTeacher[], plans = (p.data ?? []) as unknown as PlanRow[], reqs = ((r.data ?? []) as unknown as CalendarReq[]).filter((y) => !!y.start_date);
  const sync = s.error ? null : (((s.data ?? []) as { at: string; by_name: string }[])[0] ?? null), lastSync = sync?.at ?? null;
  const extraRows = x.error ? null : ((x.data ?? []) as NonNullable<CalendarRaw["extras"]>);
  const rowList = lastSync ? e ?? [] : (e ?? []).filter((y) => y.edited_in_app);   // before the first sync there is no sheet to show
  const rows = new Map(rowList.map((y) => [`${y.teacher_id}|${y.entry_date}`, y]));
  const extras = extrasByRequest(extraRows, new Map(reqs.map((y) => [y.id, y.teacher_id])));
  const ctx = { labels, places, cities, cityIds }, reqLabel = (y: CalendarReq) => labelForRequest(y, labels);
  const err = t.error ?? l.error ?? p.error ?? r.error ?? c.error;
  return {
    noOneOk, flagged, ready: !pr.error && !pv.error && !vo.error, error: err ? err.message : null,
    teachers: teachers.filter(onCalendar), names: new Map(teachers.map((y) => [y.id, y.name])),
    hatha: new Set(teachers.filter((y) => !y.full_time && y.capabilities.length > 0 && y.capabilities.every((k) => k.toLowerCase() === "hatha teacher")).map((y) => y.id)), labels, volunteers: vo.error ? [] : ((vo.data ?? []) as CalVolunteer[]), centres: cityRows.map((y) => y.name), ctx, rows, reqs, lastSync,
    raw: { teachers, labels: rawLabels, plans, reqs, cities: cityRows, entries: e ?? [], places, extras: extraRows, sync },
    blocks: buildBlocks({ ...ctx, plans, rows: rowList, reqs, reqLabel, active: ACTIVE_STATUSES, extras, programs: pr.error ? [] : ((pr.data ?? []) as unknown as ProgramRow[]), volunteers: pv.error ? [] : ((pv.data ?? []) as { program_id: string; volunteer_id: string }[]) }),
    travel: travelMap({ runs: planRuns({ plans, sheet: rows, labels, places, cityIds }), reqs, reqLabel, extras }),
  };
}

/** The same data with one volunteer added, or replaced, so the edit sheet can offer them without reading everything again. */
export const withVolunteer = (d: CalendarData, v: CalVolunteer): CalendarData => ({ ...d, volunteers: [...d.volunteers.filter((x) => x.id !== v.id), v].sort((a, b) => a.name.localeCompare(b.name)) });
