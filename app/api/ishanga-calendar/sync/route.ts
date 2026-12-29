import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { readTab, sheetClientEmail } from "@/lib/googleSheets";
import { SHEET_ERROR, caller, canSync, todayIst } from "@/lib/ishangaServer";
import { ACTIVE_STATUSES, isoAddDays, labelForRequest, onCalendar } from "@/lib/scheduling";
import {
  withCentres,
  TRAVEL_DAYS, centreRemark, changeWords, compareDay, dateRuns, diffEntries, entryWords, fingerprint, fingerprintChanges, historyChanges, historyMissing, historySummary, matchSheetLabel, NEUTRAL_CHIP, parseEntries, placeKey, placeText, plannedBefore, readColumns, sheetRuns, travelMap,
  type CityName, type Layout, type PlaceKind, type PlaceMap, type SheetEntry, type ShowCtx, type StoredEntry,
} from "@/lib/ishangaSheet";

// Sync now. "plan" reads the sheet and says what would change; "apply" does it, only if the sheet still gives the same plan.
// Writes go through the person's own sign-in (scheduling or admin, enforced by the database). Never touches teacher_plans or plan_labels.
// A day edited in the app (SQL 202) is never changed: when the sheet says something else, the plan lists it under kept.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Settings = { sheet_id: string | null; tab_name: string; names_row: number | null; subheader_row: number | null; first_data_row: number; date_col: string; structure_fingerprint: string | null };
type Teacher = { id: string; name: string; active: boolean; full_time: boolean | null; tags: string[] | null; capabilities: string[] | null };
type Req = { id: string; program_name: string; start_date: string | null; end_date: string | null; language: string | null; teacher_id: string | null; city_id: string; details: Record<string, unknown> | null; cities: { name: string } | null };

const base = (n: string) => n.replace(/\s*\(Private institution\)\s*$/i, "");
const fail = (error: string, status = 400, extra: object = {}) => NextResponse.json({ error, ...extra }, { status });

export async function POST(req: Request) {
  const c = await caller(req);
  if (!c || !canSync(c)) return fail("Only the scheduling volunteers and admins can sync.", 403);
  let body: { mode?: string; key?: string };
  try { body = await req.json(); } catch { return fail("Bad request."); }
  const apply = body.mode === "apply";
  const db = c.db;

  const [s, cl, pm, tq] = await Promise.all([
    db.from("ishanga_calendar_settings").select("sheet_id, tab_name, names_row, subheader_row, first_data_row, date_col, structure_fingerprint").maybeSingle(),
    db.from("ishanga_calendar_columns").select("first_col, heading, teacher_id"),
    db.from("ishanga_calendar_place_map").select("place_key, place_text, kind, city_id"),
    db.from("teachers").select("id, name, active, full_time, tags, capabilities"),
  ]);
  const dbErr = s.error ?? cl.error ?? pm.error ?? tq.error;
  if (dbErr) return fail(dbErr.message, 500);
  const set = s.data as Settings | null;
  if (!set?.sheet_id || !set.structure_fingerprint || !set.names_row || !set.subheader_row) return fail("The mapping has not been confirmed yet. An admin needs to read the columns and confirm the mapping.", 409);
  const teachers = new Map(((tq.data ?? []) as Teacher[]).map((t) => [t.id, t]));
  const places = new Map(((pm.data ?? []) as { place_key: string; kind: PlaceKind; city_id: string | null }[]).map((p) => [p.place_key, p]));
  // Plan labels (their own names in messages) and centres with their optional short names (before SQL 172, names only).
  const [pl, cq] = await Promise.all([
    db.from("plan_labels").select("label, colour, kind, program_name, days, language, travel_days").then(async (x) => (x.error ? await db.from("plan_labels").select("label, colour, kind, program_name, days, language") : x)),   // before SQL 202
    db.from("cities").select("id, name, short_name").then(async (x) => (x.error ? await db.from("cities").select("id, name") : x)),
  ]);
  const labels = ((pl.data ?? []) as { label: string; colour: string | null; kind: string | null; program_name: string | null; days: number | null; language: string | null; travel_days?: number | null }[]).map((x) => ({ name: x.label, colour: x.colour ?? NEUTRAL_CHIP, kind: x.kind ?? "c", program: x.program_name ?? "", progDays: x.days ?? 0, language: x.language ?? "", travelDays: x.travel_days ?? TRAVEL_DAYS }));
  const placeObj: PlaceMap = withCentres(Object.fromEntries(Array.from(places, ([k, v]) => [k, { kind: v.kind, city_id: v.city_id }])), (cq.data ?? []) as { id: string; name: string; short_name?: string | null }[]);
  const cities: Record<string, CityName> = Object.fromEntries(((cq.data ?? []) as { id: string; name: string; short_name?: string | null }[]).map((x) => [x.id, { name: x.name, short_name: x.short_name ?? null }]));
  const ctx: ShowCtx = { labels, places: placeObj, cities };

  // 1) Re-read the sheet; stop before anything is written if its layout is not the one confirmed.
  let g;
  try { g = await readTab(set.sheet_id, set.tab_name); }
  catch { return fail(SHEET_ERROR(sheetClientEmail()), 502); }
  const layout: Layout = { tab_name: set.tab_name, names_row: set.names_row, subheader_row: set.subheader_row, first_data_row: set.first_data_row, date_col: set.date_col };
  const changed = fingerprintChanges(set.structure_fingerprint, fingerprint(layout, readColumns(g, set.names_row, set.subheader_row)));
  if (changed.length) return NextResponse.json({ stopped: true, layoutChanges: changed });

  // 2) Only calendar Ishangas: a column mapped to anyone else stops the sync.
  const mapped = ((cl.data ?? []) as { first_col: number; heading: string; teacher_id: string | null }[]).filter((x) => x.teacher_id) as { first_col: number; heading: string; teacher_id: string }[];
  const bad = mapped.filter((m) => { const t = teachers.get(m.teacher_id); return !t || !t.active || !onCalendar(t); });
  if (bad.length) return fail(`${bad.map((m) => `${m.heading || "A column"} is mapped to ${teachers.get(m.teacher_id)?.name ?? "someone"}`).join("; ")}, who is not on the Ishanga Calendar. An admin needs to fix the mapping.`, 422);
  if (!mapped.length) return fail("No columns are mapped to an Ishanga yet.", 409);
  const ids = Array.from(new Set(mapped.map((m) => m.teacher_id)));

  // 3) From today onward only; past dates are never touched.
  const today = todayIst();
  const { entries, dates, skipped } = parseEntries(g, layout, mapped, today);
  const stored: StoredEntry[] = [];
  // Before SQL 202 there is no mark: every day follows the sheet, as before.
  const marked = !(await db.from("ishanga_calendar_entries").select("edited_in_app").limit(1)).error;
  const cols = `teacher_id, entry_date, program_text, place_text${marked ? ", edited_in_app" : ""}`;
  for (let from = 0; ; from += 1000) {
    const r = await db.from("ishanga_calendar_entries").select(cols).gte("entry_date", today).in("teacher_id", ids).order("entry_date").order("teacher_id").range(from, from + 999);
    if (r.error) return fail(r.error.message, 500);
    stored.push(...((r.data ?? []) as unknown as StoredEntry[]));
    if ((r.data ?? []).length < 1000) break;
  }
  const diff = diffEntries(stored, entries, dates, ids);
  // Places not mapped yet: shown as the sheet's own text (placeText gives the raw text for an unmapped place).
  const unmatched = Array.from(new Map(entries.filter((e) => e.place_text && !placeObj[placeKey(e.place_text)]).map((e) => [placeKey(e.place_text), e.place_text])).values()).sort();

  // 4) Requests already assigned to these Ishangas on the changed dates (programs the app schedules itself are left out).
  //    A request is notified only when the new sheet entry no longer fits it, by the same rule the calendar marks days with:
  //    the label differs, the place is another centre or not a centre, or the entry became blank.
  // Travel days (a sheet run may start and end a few days around its request): only marked in the review, never a difference.
  let travel = new Map<string, unknown>();
  const notes: { request_id: string; title: string; teacher: string; teacher_id: string; program: string; centre: string; start: string; end: string; lines: string[]; days: string[] }[] = [];
  if (diff.changes.length) {
    const changedIds = Array.from(new Set(diff.changes.map((x) => x.teacher_id)));
    const last = diff.changes[diff.changes.length - 1].entry_date;
    // Requests a little outside the changed days too: a changed day can be the travel day before one starts or after one ends.
    const from = isoAddDays(today, -14), to = isoAddDays(last, 14);
    const reqCols = "id, program_name, start_date, end_date, language, teacher_id, city_id, details, cities(name)";
    const [rq, ps, xr] = await Promise.all([
      db.from("requests").select(reqCols).in("teacher_id", changedIds).in("status", ACTIVE_STATUSES).lte("start_date", to).or(`end_date.gte.${from},and(end_date.is.null,start_date.gte.${from})`).limit(2000),
      db.from("program_setup").select("name, scheduled_in_app"),
      // Extra Ishangas on requests (SQL 174): their sheet changes notify those requests too. Unreadable: main Ishangas only, as before.
      db.from("request_ishangas").select("request_id, teacher_id").in("teacher_id", changedIds).limit(5000),
    ]);
    if (rq.error) return fail(rq.error.message, 500);
    const xrows = xr.error ? [] : ((xr.data ?? []) as { request_id: string; teacher_id: string }[]);
    const have = new Set(((rq.data ?? []) as unknown as Req[]).map((x) => x.id));
    const moreIds = Array.from(new Set(xrows.map((x) => x.request_id))).filter((x) => !have.has(x));
    const more = moreIds.length
      ? await db.from("requests").select(reqCols).in("id", moreIds.slice(0, 500)).in("status", ACTIVE_STATUSES).lte("start_date", to).or(`end_date.gte.${from},and(end_date.is.null,start_date.gte.${from})`)
      : null;
    const allReqs = [...((rq.data ?? []) as unknown as Req[]), ...(more && !more.error ? ((more.data ?? []) as unknown as Req[]) : [])];
    const extras = new Map<string, string[]>();
    for (const x of xrows) extras.set(x.request_id, [...(extras.get(x.request_id) ?? []), x.teacher_id]);
    travel = travelMap({ runs: sheetRuns(entries.filter((e) => changedIds.includes(e.teacher_id)), labels, placeObj), reqs: allReqs, reqLabel: (r) => labelForRequest(r, labels), extras });
    const inApp = new Set(((ps.data ?? []) as { name: string; scheduled_in_app?: boolean | null }[]).filter((x) => x.scheduled_in_app).map((x) => x.name));
    // One note per request and Ishanga on it (main or extra) whose sheet days in the request changed.
    const pairs: [Req, string][] = [];
    for (const r of allReqs) {
      const ids = new Set([...(r.teacher_id ? [r.teacher_id] : []), ...xrows.filter((x) => x.request_id === r.id).map((x) => x.teacher_id)]);
      ids.forEach((tid) => { if (changedIds.includes(tid)) pairs.push([r, tid]); });
    }
    for (const [r, tid] of pairs) {
      if (!r.start_date || inApp.has(r.program_name) || inApp.has(base(r.program_name))) continue;
      const end = r.end_date ?? r.start_date;
      const expected = labelForRequest(r, labels)?.name ?? null;
      const mine = diff.changes.filter((x) => x.teacher_id === tid && x.entry_date >= r.start_date! && x.entry_date <= end
        && !!compareDay({ sheet: x.now ? { program_text: x.now.program, place_text: x.now.place } : null, covered: true, expectedLabel: expected, appCityId: r.city_id, labels, places: placeObj, appPlaces: [cities[r.city_id]?.name ?? r.cities?.name, cities[r.city_id]?.short_name, String(r.details?.place ?? "")] }));
      if (!mine.length) continue;
      const who = teachers.get(tid)?.name ?? "The Ishanga";
      const centre = cities[r.city_id] ? (cities[r.city_id].short_name ?? "").trim() || cities[r.city_id].name : r.cities?.name ?? "";
      const at = String(r.details?.place ?? "").trim() || centre || "the centre";
      // One line per kind of change, its dates as runs: "Bhadra S: was not planned in the app, now IEP/Mal 7days at Mavelikara (Mavelikara is a different centre) on 6–12 Jan".
      // A different-centre remark only for a real centre other than the request's; nothing for places that are not a centre.
      const groups = new Map<string, string[]>();
      for (const x of mine) { const k = changeWords(x, ctx) + centreRemark(x.now, r.city_id, ctx); groups.set(k, [...(groups.get(k) ?? []), x.entry_date]); }
      notes.push({ request_id: r.id, title: `${base(r.program_name)} · ${centre}`, teacher: who, teacher_id: tid, program: base(r.program_name), centre: at, start: r.start_date, end, lines: Array.from(groups, ([k, d]) => `${who}: ${k} on ${dateRuns(d)} (request at ${at}, ${base(r.program_name)})`),
        days: plannedBefore(mine, r, labelForRequest(r, labels), labels, placeObj) });   // the days they were planned for this request until now: the calendar marks them ≠ when blank
    }
  }

  const key = createHash("sha256").update(JSON.stringify(diff.changes)).digest("hex");
  const changedDays = new Set(diff.changes.map((x) => x.entry_date)).size;
  const plan = {
    key, changedDays, changes: diff.changes.length, skipped, unmatched,
    // Edited in the app and different from the sheet: kept as they are, for the review's own list.
    kept: diff.kept.slice(0, 1000).map((x) => ({ who: teachers.get(x.teacher_id)?.name ?? "", teacher_id: x.teacher_id, date: x.entry_date, app: entryWords(x.app, ctx), sheet: entryWords(x.sheet, ctx) })),
    // For the review: the new entry as the calendar draws it (the plan label's own name and colour, the place by placeText), and the earlier one in words.
    lines: diff.changes.slice(0, 3000).map((x) => {
      const lab = x.now?.program.trim() ? matchSheetLabel(x.now.program, x.now.place, labels) : null;
      return {
        who: teachers.get(x.teacher_id)?.name ?? "", teacher_id: x.teacher_id, date: x.entry_date, text: changeWords(x, ctx),
        now: x.now ? { label: lab ? lab.name : x.now.program.trim(), colour: lab ? lab.colour : NEUTRAL_CHIP, place: x.now.place.trim() ? placeText(x.now.place, placeObj, cities) : "" } : null,
        was: entryWords(x.was, ctx),
        travel: !!x.now && travel.has(`${x.teacher_id}|${x.entry_date}`),
      };
    }),
    requests: notes,
  };
  // 6) The History view's row (SQL 175): one per applied run, and one when Sync now finds nothing to change (nothing to apply then).
  //    Names only, never emails. If it cannot be saved (the table is not there yet, or anything else) the sync has still succeeded:
  //    the error is only logged.
  const saveHistory = async (at: string) => {
    try {
      const { items, truncated } = historyChanges(diff.changes, (id) => teachers.get(id)?.name ?? "", ctx);
      const requests = notes.map((n) => ({ title: n.title, teacher: n.teacher }));
      const hist = await db.from("ishanga_sync_history").insert({ ran_at: at, ran_by_name: c.name, summary: historySummary(diff.changes, items, truncated, requests), changes: items });
      if (hist.error) console.error(`ishanga_sync_history: ${historyMissing(hist.error) ? "table missing (run SQL 175)" : hist.error.message}`);
    } catch (e) { console.error("ishanga_sync_history:", e); }
  };
  if (!apply) {
    if (!diff.changes.length) await saveHistory(new Date().toISOString());
    return NextResponse.json({ plan });
  }
  if (body.key !== key) return fail("The sheet changed after the plan was shown. Look at the new plan before applying.", 409, { plan });

  // 5) Write only what changed: one batched upsert, the cleared cells deleted, then the notifications and one log line.
  const now = new Date().toISOString();
  if (diff.upserts.length) {
    const up = await db.from("ishanga_calendar_entries").upsert(diff.upserts.map((e) => ({ ...e, synced_at: now, ...(marked ? { edited_in_app: false } : {}) })), { onConflict: "teacher_id,entry_date" });
    if (up.error) return fail(`Nothing was changed: ${up.error.message}`, 500);
  }
  const delBy = new Map<string, string[]>();
  for (const d of diff.deletes) delBy.set(d.teacher_id, [...(delBy.get(d.teacher_id) ?? []), d.entry_date]);
  for (const [tid, ds] of delBy) {
    const q = db.from("ishanga_calendar_entries").delete().eq("teacher_id", tid).in("entry_date", ds).gte("entry_date", today);
    const del = await (marked ? q.eq("edited_in_app", false) : q);   // never a day someone edited in the app meanwhile
    if (del.error) return fail(`The changed days were saved, but clearing the blank ones failed: ${del.error.message}`, 500);
  }
  let warn: string | null = null;
  if (notes.length) {
    const h = await db.from("request_history").insert(notes.map((n) => ({ request_id: n.request_id, by_email: c.email, by_name: c.name, action: "Ishanga calendar changed", changes: { teacher: n.teacher, teacher_id: n.teacher_id, lines: n.lines, days: n.days } })));
    if (h.error) warn = `The calendar was synced, but the notifications could not be added: ${h.error.message}`;
  }
  const log = await db.from("ishanga_calendar_sync_log").insert({ by_name: c.name, kind: "sync", changed_days: changedDays, skipped_rows: skipped, note: `${diff.changes.length} change${diff.changes.length === 1 ? "" : "s"}, ${notes.length} request${notes.length === 1 ? "" : "s"} notified` });
  if (log.error && !warn) warn = `The calendar was synced, but the log line could not be saved: ${log.error.message}`;
  await saveHistory(now);
  return NextResponse.json({ done: true, plan, warn });
}
