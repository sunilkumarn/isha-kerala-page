// Several Ishangas on one request (SQL 174, request_ishangas): the request panel's list, busy and free, the partial note, the coverage check,
// Confirm, and how the calendar and the sync read the extra Ishangas. Mocked data only; nothing touches a database.
// The panel is a React component, so its wiring is checked from its source (as embed-hints.test.mjs does); the logic it runs is in
// lib/ishangaSheet.ts and lib/requestCrew.ts and is tested directly.
// Tests marked todo describe behaviour the code does not have yet: they are reported, not failed (see the report in the commit).
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  addIshanga, calendarCells, confirmWord, coverage, coverOf, extraSpans, extrasByRequest, historyChanges, mainIshanga, matchMark, noFullCover,
  partialNote, pickGroup, planRuns, preselectCrew, plannedFor, requestMatches, takenOn, sheetState, dayRange,
} from "../lib/ishangaSheet.ts";
import { busyOnRequests, crewErrorText, extrasDiff, saveCrew } from "../lib/requestCrew.ts";
import { labelForRequest } from "../lib/scheduling.ts";

const ACTIVE = ["Submitted", "Awaiting Web Update", "Web updated"];
const ML = [
  { id: "ie", name: "IEP/Mal 7days", colour: "#D9EAD3", kind: "c", program: "Inner Engineering", progDays: 7, language: "Malayalam" },
  { id: "tr", name: "Training", colour: "#FFE59A", kind: "r", program: "", progDays: 0, language: "" },
];
const fitFor = (r) => labelForRequest(r, ML);
const PLACES = { mavelikara: { kind: "centre", city_id: "MV" }, wayanad: { kind: "centre", city_id: "WY" }, iyc: { kind: "other", city_id: null } };
const CITY_IDS = new Map([["mavelikara", "MV"], ["wayanad", "WY"]]);
const req = (o = {}) => ({ id: "mv", program_name: "Inner Engineering", start_date: "2027-01-06", end_date: "2027-01-12", language: "Malayalam", city_id: "MV", teacher_id: null, status: "Submitted", ...o });
const DATES = Array.from({ length: 7 }, (_, i) => `2027-01-${String(6 + i).padStart(2, "0")}`);
const ieDays = (tid, days, place = "Mavelikara") => days.map((d) => [`${tid}|2027-01-${d}`, { program_text: "IEP/Mal 7days", place_text: place }]);
const runsOf = (sheet, plans = []) => planRuns({ plans, sheet, labels: ML, places: PLACES, cityIds: CITY_IDS });
const cov = (ids, sheet, r = req(), plans = []) => coverage(ids, runsOf(sheet, plans), r, fitFor(r));

/** The panel's picker group for one Ishanga, built the way RequestPanel builds pickItems: its app plan (this program or something else),
 *  the sheet for the request dates, and any other active request they are on (main or extra). */
function groupOf(tid, { plans = [], sheet = new Map(), busy = [], mapped = true, r = req() } = {}) {
  const p = plans.find((x) => x.teacher_id === tid);
  const own = !!p && p.label_id === "ie" && (!p.place || p.place.toLowerCase() === "mavelikara");
  const app = !p ? { kind: "none" } : own ? { kind: "this" } : { kind: "else", note: `${p.label_id === "tr" ? "Training" : "A plan"}${p.place ? `, ${p.place}` : ""}` };
  const entries = Array.from(sheet, ([k, e]) => ({ teacher_id: k.split("|")[0], entry_date: k.split("|")[1], ...e })).filter((x) => x.teacher_id === tid);
  const st = sheetState(DATES, entries, r.city_id, PLACES, mapped);
  return pickGroup(app, st, busy.find((x) => x.teacher_id === tid)?.program_name).group;
}
const freeCount = (ids, o) => ids.filter((t) => groupOf(t, o) === "free").length;

const panel = fs.readFileSync(new URL("../app/scheduling/RequestPanel.tsx", import.meta.url), "utf8");
const calendarPage = [fs.readFileSync(new URL("../app/scheduling/ishangas/page.tsx", import.meta.url), "utf8"), fs.readFileSync(new URL("../lib/calendarData.ts", import.meta.url), "utf8")].join("\n");   // the calendar reads its lists through lib/calendarData
const plannedRoute = fs.readFileSync(new URL("../app/api/ishanga-calendar/planned/route.ts", import.meta.url), "utf8");
const syncRoute = fs.readFileSync(new URL("../app/api/ishanga-calendar/sync/route.ts", import.meta.url), "utf8");

/** An in-memory database for saveCrew: one request row, the request_ishangas rows with their primary key (request_id, teacher_id), and a
 *  switch to make the first call of one step fail. calls lists what was written, in order. */
function memDb({ fail = {} } = {}) {
  const st = { request: { status: "Submitted", teacher_id: "AA" }, rows: new Set(["mv|EB"]), calls: [] };
  const once = (k) => { if (!fail[k]) return false; fail[k] = false; return true; };
  const db = (patch, back) => ({
    saveRequest: async () => { st.calls.push("saveRequest"); if (once("saveRequest")) return { message: "update failed" }; Object.assign(st.request, patch); return null; },
    revertRequest: async () => { st.calls.push("revertRequest"); Object.assign(st.request, back); return null; },
    removeExtras: async (ids) => { st.calls.push(`remove ${ids}`); if (once("removeExtras")) return { message: "delete failed" }; ids.forEach((t) => st.rows.delete(`mv|${t}`)); return null; },
    addExtras: async (ids) => {
      st.calls.push(`add ${ids}`);
      if (once("addExtras")) return { message: "insert failed" };
      if (ids.some((t) => st.rows.has(`mv|${t}`))) return { message: 'duplicate key value violates unique constraint "request_ishangas_pkey"', code: "23505" };
      ids.forEach((t) => st.rows.add(`mv|${t}`)); return null;   // one insert: all rows or none
    },
  });
  return { st, db };
}

// (1) ----------------------------------------------------------------------------------------------------------------------------------
test("(1) a free Ishanga covering the whole program: Free on these dates, no note, coverage OK, plain Confirm", () => {
  assert.equal(groupOf("KV"), "free");                                 // no plan, blank sheet, on no other request
  const c = cov(["KV"], new Map());
  assert.deepEqual([c.full, c.gaps, partialNote("Kavya", c.crew[0])], [["KV"], [], ""]);
  assert.equal(noFullCover(c), false);
  assert.equal(confirmWord(c), "Confirm");
  assert.equal(mainIshanga(c), "KV");
});

// (2) ----------------------------------------------------------------------------------------------------------------------------------
test("(2a) busy on part of the dates with an app plan for something else: not in Free on these dates, free count right", () => {
  const plans = [{ id: "p1", teacher_id: "EA", label_id: "tr", start_date: "2027-01-06", end_date: "2027-01-08", place: "IYC" }];
  assert.equal(groupOf("EA", { plans }), "else");                      // "Planned for something else"
  assert.equal(freeCount(["EA", "KV"], { plans }), 1);
});

test("(2b) busy on part of the dates in the sheet: not in Free on these dates, free count right", () => {
  const sheet = new Map([["EB|2027-01-06", { program_text: "Training", place_text: "IYC" }], ["EB|2027-01-07", { program_text: "Training", place_text: "IYC" }]]);
  assert.equal(groupOf("EB", { sheet }), "busy");                      // "Busy in the Ishanga sheet"
  assert.equal(freeCount(["EB", "KV"], { sheet }), 1);
});

test("(2c) an extra Ishanga on ANOTHER active request is taken: not in Free on these dates (fixed)", () => {
  const other = [{ id: "wy", teacher_id: "BS", program_name: "Inner Engineering", start_date: "2027-01-10", end_date: "2027-01-14" }];
  const rows = [{ request_id: "wy", teacher_id: "KV" }];
  // before the fix the panel read main Ishangas only: KV looked free
  assert.equal(groupOf("KV", { busy: busyOnRequests(other, null) }), "free");
  const busy = busyOnRequests(other, rows);
  assert.deepEqual(busy.map((x) => x.teacher_id), ["BS", "KV"]);
  assert.equal(groupOf("KV", { busy }), "taken");                      // "Confirmed for another program", cannot be picked
  assert.equal(freeCount(["KV", "AB"], { busy }), 1);
  // the panel builds its busy list this way, and Confirm's check reads request_ishangas too
  assert.match(panel, /setBusyReq\(taken\)/);
  assert.match(panel, /const taken = datesKnown \? \(await Promise\.all\(\[reallyTaken\(/);
  assert.match(panel, /const rows = busyOnRequests\(/);
  assert.match(panel, /from\("request_ishangas"\)\.select\("request_id"\)\.eq\("teacher_id", teacherId\)/);
  // a repeated row or the main Ishanga again is listed once
  assert.equal(busyOnRequests(other, [...rows, ...rows, { request_id: "wy", teacher_id: "BS" }]).length, 2);
  assert.equal(busyOnRequests([{ ...other[0], teacher_id: null }], rows).length, 1);   // extras of a request with no main one count too
});

test("(2) adding someone busy elsewhere for part of the dates shows 'Available <dates> only'", { todo: "not built: the note only looks at plans for THIS program; a plan or sheet entry elsewhere gives no note and they count as there for the whole program" }, () => {
  const plans = [{ id: "p1", teacher_id: "EA", label_id: "tr", start_date: "2027-01-06", end_date: "2027-01-08", place: "IYC" }];
  const c = cov(["EA"], new Map(), req(), plans);
  assert.equal(c.crew[0].partial, true);
  assert.match(partialNote("Eashan", c.crew[0]), /9.12 Jan only/);
});

test("(2) today: someone busy elsewhere on part of the dates gets no note and counts as there for the whole program", () => {
  const plans = [{ id: "p1", teacher_id: "EA", label_id: "tr", start_date: "2027-01-06", end_date: "2027-01-08", place: "IYC" }];
  const c = cov(["EA"], new Map(), req(), plans);
  assert.deepEqual([c.crew[0].partial, c.full, confirmWord(c)], [false, ["EA"], "Confirm"]);
  // someone planned for THIS program for part of the dates does get the note, live
  const s = new Map(ieDays("EB", ["06", "07", "08"]));
  assert.equal(partialNote("Eshwar", cov(["EB"], s).crew[0]), `Eshwar is planned for ${dayRange("2027-01-06", "2027-01-08")} only.`);
});

// (3) ----------------------------------------------------------------------------------------------------------------------------------
test("(3) nobody covers the whole program: the cue shows and Confirm reads 'Confirm anyway' (never disabled for it)", () => {
  const s = new Map([...ieDays("EB", ["06", "07", "08"]), ...ieDays("BS", ["10", "11"])]);
  const c = cov(["EB", "BS"], s);
  assert.equal(noFullCover(c), true);
  assert.equal(confirmWord(c), "Confirm anyway");
  assert.deepEqual(c.gaps, ["2027-01-09", "2027-01-12"]);
  assert.match(panel, /No one is there for the whole program, \{dateRuns\(cov\.days\)\}/);
  assert.match(panel, /Nobody is planned for \$\{dateRuns\(cov\.gaps\)\}/);
  const btn = panel.slice(panel.indexOf("confirmWord(cov)") - 400, panel.indexOf("confirmWord(cov)"));
  assert.doesNotMatch(btn, /noFullCover/);                             // the button's disabled rule does not look at coverage
});

// (4) ----------------------------------------------------------------------------------------------------------------------------------
test("(4) the same Ishanga twice: the list and the picker never add them again", () => {
  assert.deepEqual(addIshanga(["BS", "EB"], "EB"), ["BS", "EB"]);
  assert.match(panel, /items=\{pickItems\.filter\(\(x\) => !crew\.includes\(x\.id\)\)\}/);   // the picker leaves out who is already on the list
  assert.deepEqual(extrasDiff(["EB"], ["EB"]), { gone: [], add: [] });                      // a saved extra is never inserted again
  assert.deepEqual(preselectCrew([{ teacher_id: "BS" }, { teacher_id: "BS" }], () => true), ["BS"]);
});

test("(4) a duplicate row from the primary key: plain words, nothing left half saved, no error screen (fixed)", async () => {
  const { st, db } = memDb();
  st.rows.add("mv|KV");                                                // another scheduler added KV a moment ago
  const e = await saveCrew(db({ teacher_id: "BS", status: "Awaiting Web Update" }, { teacher_id: "AA", status: "Submitted" }), ["EB", "KV"], ["EB"], true);
  assert.equal(e.code, "23505");
  assert.match(crewErrorText(e), /^Someone else changed the Ishangas on this request just now\. Nothing was saved\./);
  assert.deepEqual(st.request, { status: "Submitted", teacher_id: "AA" });                    // the request is put back
  assert.deepEqual([...st.rows].sort(), ["mv|EB", "mv|KV"]);                                  // the other scheduler's row stays
  assert.match(panel, /setError\(crewErrorText\(xe\)\)/);
});

// (5) ----------------------------------------------------------------------------------------------------------------------------------
test("(5) the main Ishanga removed while extras remain: the next one is promoted and leaves the extra rows", () => {
  const s = new Map(ieDays("EB", ["06", "07", "08"]));               // EB partial, KV no plan (whole program)
  const c = cov(["EB", "KV"], s);                                      // BS (the main) was removed from the list
  const main = mainIshanga(c);
  assert.equal(main, "KV");
  assert.deepEqual(extrasDiff(["EB", "KV"].filter((t) => t !== main), ["EB", "KV"]), { gone: ["KV"], add: [] });
});

test("(5) the last Ishanga removed: no main, every extra row removed", async () => {
  assert.equal(mainIshanga({ crew: [], full: [] }), "");
  assert.equal(noFullCover({ crew: [], full: [] }), false);            // no warning with nobody chosen
  const { st, db } = memDb();
  assert.equal(await saveCrew(db({ teacher_id: null }, { teacher_id: "AA" }), [], ["EB"], true), null);
  assert.deepEqual([st.request.teacher_id, [...st.rows]], [null, []]);
});

// (6) ----------------------------------------------------------------------------------------------------------------------------------
test("(6) request dates changed after extras were added: the notes and the coverage recompute", () => {
  const s = new Map([...ieDays("EB", ["06", "07", "08"]), ...ieDays("BS", ["06", "07", "08", "09", "10", "11", "12"])]);
  const wide = cov(["BS", "EB"], s);
  assert.deepEqual([wide.full, wide.crew[1].partial], [["BS"], true]);
  const short = req({ end_date: "2027-01-08" });                       // the program now 6–8 Jan
  const c2 = cov(["BS", "EB"], s, short);
  assert.deepEqual([c2.full, partialNote("Eshwar", c2.crew[1])], [["BS", "EB"], ""]);
  const longer = req({ end_date: "2027-01-14" });                      // now 6–14 Jan: nobody covers 13–14
  const c3 = cov(["BS", "EB"], s, longer);
  assert.deepEqual([c3.full, confirmWord(c3)], [[], "Confirm anyway"]);
  assert.match(panel, /const cov = fitCtx && crew\.length \? coverage\(/);  // worked out on each render from the request's dates
});

// (7) ----------------------------------------------------------------------------------------------------------------------------------
test("(7) postponed, cancelled or deleted: extras are not busy and not on the calendar", () => {
  const sheet = new Map(ieDays("EB", ["06", "07", "08"]));
  const runs = runsOf(sheet);
  for (const status of ["Postponed", "Cancelled"]) {
    const r = req({ teacher_id: "BS", status });
    const m = requestMatches({ plans: [], sheet, labels: ML, places: PLACES, cityIds: CITY_IDS, reqs: [r], reqLabel: fitFor, from: "2027-01-01", to: "2027-03-01", active: ACTIVE, extras: new Map([["mv", ["EB"]]]) });
    assert.equal(matchMark(m.get("EB|2027-01-07"), "EB"), null);
  }
  // the calendar, the planned route and the panel load active requests only, so a stopped request's rows find no request and count for nobody
  const active = [req({ id: "ok", teacher_id: "BS" })];
  const ex = extrasByRequest([{ request_id: "gone", teacher_id: "EB" }, { request_id: "ok", teacher_id: "KV" }], new Map(active.map((x) => [x.id, x.teacher_id])));
  assert.deepEqual(Object.fromEntries(ex), { ok: ["KV"] });
  const cells = calendarCells({ plans: [], reqs: active, labels: ML, reqLabel: fitFor, today: "2027-01-01", last: "2027-03-01", spans: extraSpans(active, ex, runs, fitFor) });
  assert.equal(cells.get("EB|2027-01-07"), undefined);
  assert.equal(busyOnRequests([], [{ request_id: "gone", teacher_id: "EB" }]).length, 0);
  assert.match(calendarPage, /from\("requests"\)\.select\([^\n]{0,300}?\.in\("status", ACTIVE_STATUSES\)/);
  assert.match(panel, /from\("requests"\)\.select\(BUSY_COLS\)\.in\("status", ACTIVE_STATUSES\)/);
});

// (8) ----------------------------------------------------------------------------------------------------------------------------------
test("(8) two schedulers on the same request at once: different Ishangas end up as both; the same one is caught by the key", async () => {
  const { st, db } = memDb();
  // both opened the request with EB as the only extra; A adds KV, B adds AB
  await Promise.all([saveCrew(db({ teacher_id: "BS" }, {}), ["EB", "KV"], ["EB"], true), saveCrew(db({ teacher_id: "CC" }, {}), ["EB", "AB"], ["EB"], true)]);
  assert.deepEqual([...st.rows].sort(), ["mv|AB", "mv|EB", "mv|KV"]);  // no one is told; the main Ishanga is whoever saved last
  assert.equal(st.request.teacher_id, "CC");
  // both add KV: the second insert hits the primary key, and that save is put back
  const two = memDb();
  const [a, b] = await Promise.all([saveCrew(two.db({ teacher_id: "BS" }, { teacher_id: "AA" }), ["EB", "KV"], ["EB"], true), saveCrew(two.db({ teacher_id: "CC" }, { teacher_id: "AA" }), ["EB", "KV"], ["EB"], true)]);
  assert.deepEqual([a, b?.code], [null, "23505"]);
  assert.deepEqual([...two.st.rows].sort(), ["mv|EB", "mv|KV"]);      // KV once
  assert.equal(two.st.request.teacher_id, "AA");                       // but B's undo also put back A's main Ishanga: see the report
});

test("(8) the same Ishanga on two requests at once: both pass the check, so both are saved (no database guard)", async () => {
  // each scheduler's check reads the other requests before either has saved
  const before = busyOnRequests([], []);
  const free1 = !before.some((x) => x.teacher_id === "KV"), free2 = !before.some((x) => x.teacher_id === "KV");
  assert.deepEqual([free1, free2], [true, true]);
  // afterwards each request shows KV; the next panel opened sees the clash
  const after = busyOnRequests([{ id: "r1", teacher_id: "BS", program_name: "IE" }, { id: "r2", teacher_id: "CC", program_name: "IE" }], [{ request_id: "r1", teacher_id: "KV" }, { request_id: "r2", teacher_id: "KV" }]);
  assert.equal(after.filter((x) => x.teacher_id === "KV").length, 2);
});

// (9) ----------------------------------------------------------------------------------------------------------------------------------
test("(9) without can_plan for an Ishanga: they are never preselected", () => {
  const s = new Map([...ieDays("BS", ["06", "07", "08", "09", "10", "11", "12"]), ...ieDays("EB", ["06", "07"])]);
  const r = req();
  const plannedRuns = plannedFor(runsOf(s), r, fitFor(r));
  assert.deepEqual(preselectCrew(plannedRuns, (t) => t !== "EB"), ["BS"]);
  assert.match(panel, /canPlanFor\(me, \{ \.\.\.t, full_time: !!t\.full_time \}\)/);
});

test("(9) without can_plan for an Ishanga: the picker does not offer them", { todo: "the picker lists every eligible Ishanga (as the single picker always did); only the preselect checks canPlanFor. The database policy for request_ishangas is not in the repo (SQL 174), so a direct insert could not be checked" }, () => {
  assert.match(panel, /const pickItems: PickItem\[\] = eligible\.filter\([^)]*canPlanFor/);
});

// (10) ---------------------------------------------------------------------------------------------------------------------------------
test("(10) Confirm when the extra rows fail after the request saved: the request is put back, deleted rows return, no history (fixed)", async () => {
  const { st, db } = memDb({ fail: { addExtras: true } });
  st.rows.add("mv|OLD");
  const e = await saveCrew(db({ status: "Awaiting Web Update", teacher_id: "BS" }, { status: "Submitted", teacher_id: "AA" }), ["EB", "KV"], ["EB", "OLD"], true);
  assert.equal(e.message, "insert failed");
  assert.deepEqual(st.request, { status: "Submitted", teacher_id: "AA" });   // before the fix it stayed "Awaiting Web Update" with BS
  assert.deepEqual([...st.rows].sort(), ["mv|EB", "mv|OLD"]);                // OLD was deleted and is put back
  // the history lines are written only after a full save
  const c = panel.slice(panel.indexOf("const confirm = async"), panel.indexOf("const publish = async"));
  assert.ok(c.indexOf("if (xe) {") < c.indexOf('from("request_history").insert'));
});

test("(10) Confirm when the request update fails: the extra rows written are undone", async () => {
  const { st, db } = memDb({ fail: { saveRequest: true } });
  const e = await saveCrew(db({ status: "Awaiting Web Update", teacher_id: "BS" }, { status: "Submitted", teacher_id: "AA" }), ["KV"], ["EB"], true);
  assert.equal(e.message, "update failed");
  assert.deepEqual([st.request, [...st.rows]], [{ status: "Submitted", teacher_id: "AA" }, ["mv|EB"]]);
  assert.ok(!st.calls.includes("revertRequest"));                            // nothing to put back on the request
  assert.equal(await saveCrew(memDb().db({}, {}), [], [], false), null);    // one Ishanga, no table: only the request is written
});

// (10b) --------------------------------------------------------------------------------------------------------------------------------
test("(10b) someone there for part of a program can take another that starts after their days; the main Ishanga cannot", () => {
  const mv = req({ id: "mv", teacher_id: "BS", status: "Web updated" });                                        // 6–12 Jan, Mavelikara
  const wy = req({ id: "wy", city_id: "WY", start_date: "2027-01-12", end_date: "2027-01-18" });                // starts on its last day
  const sheet = new Map([...ieDays("BS", ["06", "07", "08", "09", "10", "11", "12"]), ...ieDays("EB", ["06", "07", "08"])]);
  const rows = [{ request_id: "mv", teacher_id: "EB" }, { request_id: "mv", teacher_id: "KV" }];
  const taken = (r, others, extra, { s = sheet, main = () => false } = {}) => takenOn(busyOnRequests(others, extra), r, runsOf(s), fitFor, (id) => others.find((x) => x.id === id)?.teacher_id ?? null, main).map((x) => x.teacher_id);
  assert.deepEqual(taken(wy, [mv], rows), ["BS", "KV"]);                            // EB is there on 6–8 Jan only; KV has no plan, so every day
  assert.deepEqual(taken({ ...wy, start_date: "2027-01-08" }, [mv], rows), ["BS", "EB", "KV"]);   // one shared day is enough
  // the sheet has EB at the other program from the 12th: still free for it
  assert.deepEqual(taken(wy, [mv], rows, { s: new Map([...sheet, ...ieDays("EB", ["12"], "Wayanad")]) }), ["BS", "KV"]);
  // the other way round: EB is now the main one at Wayanad, and the first request can still be saved with EB as an extra, not as its main one
  const wyEB = { ...wy, teacher_id: "EB", status: "Submitted" };
  assert.deepEqual(taken(mv, [wyEB], []), []);
  assert.deepEqual(taken(mv, [wyEB], [], { main: (t) => t === "EB" }), ["EB"]);
  // Confirm and Reassign say who the main one is
  assert.match(panel, /clear\(t, release, true, t === main\)/);
  assert.match(panel, /clear\(t, release, multi, !multi \|\| t === main\)/);
});

// (11) ---------------------------------------------------------------------------------------------------------------------------------
test("(11) history lines and notifications use names, never emails", () => {
  const { items } = historyChanges([{ teacher_id: "t1", entry_date: "2027-01-06", was: null, now: { program: "IEP/Mal 7days", place: "Mavelikara" } }], () => "Eshwar", { labels: ML, places: PLACES, cities: {} });
  assert.equal(items[0].ishanga_name, "Eshwar");
  assert.match(panel, /added_by_name: myName/);                                            // the extra rows
  assert.match(panel, /by_name: myName, action: crewLine/);                                // Confirm's Ishangas line
  assert.match(panel, /const namesOf = \(ids: string\[\]\) => ids\.map\(\(t\) => lookup\(t\) \?\? "An Ishanga"\)/);
  assert.match(panel, /const myName = \(me\?\.full_name \?\? ""\)\.trim\(\) \|\| plainName\(me\?\.email \?\? ""\)/);
  for (const m of panel.matchAll(/action: `([^`]*)`/g)) assert.doesNotMatch(m[1], /email/);  // no action text is built from an email
  assert.match(syncRoute, /teacher: who/);                                                 // the sync's request notes name the Ishanga
});

// (12) ---------------------------------------------------------------------------------------------------------------------------------
test("(12) request_ishangas missing: everything works with the main Ishanga only", () => {
  assert.equal(extrasByRequest(null, new Map([["mv", "BS"]])).size, 0);
  assert.deepEqual(busyOnRequests([{ id: "wy", teacher_id: "BS", program_name: "IE" }], null).map((x) => x.teacher_id), ["BS"]);
  assert.match(panel, /from\("request_ishangas"\)\.select\("teacher_id, added_at"\)[^\n]*x\.error \? null/);   // extras null: the single picker
  assert.match(panel, /\{extras !== null \? crewEditor\(/);
  assert.match(panel, /ex !== null && oIds\.length \?/);                                   // no extra read when the table is not there
  assert.match(panel, /x\.error \? \[\] : \(\(x\.data/);                                    // Confirm's check: main Ishangas only
  assert.match(plannedRoute, /extrasByRequest\(ri\.error \? null/);
  assert.match(syncRoute, /xr\.error \? \[\]/);
  assert.match(calendarPage, /request_ishangas/);
});
