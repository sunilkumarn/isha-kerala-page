// Run with: node --test tests/
// Node 22.18+ runs the TypeScript modules directly (type stripping); they have no imports of their own.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  withCentres,
  colLetters, colNumber, detectHeaderRows, describeChange, diffEntries, distinctPlaces, fingerprint, fingerprintChanges,
  calendarCells, calendarMarks, clearedDays, plannedBefore, cardRequests, matchMark, requestMatches, coverage, coverOf, mainIshanga, confirmWord, noFullCover, partialNote, addIshanga, preselectCrew, planRuns, extraSpans, extrasByRequest, requestDays, chipState, chipInk, chipCols, CHIP_COLS, CHIP_INK, contrastRatio, cellFilterKeys, CHIP_FILTERS, filterCounts, matchesAny, parseShow, historyChanges, historyDay, historyLine, historyMissing, historySummary, historyWords, historyRange, historyRow, clockTime, HISTORY_CAP, canSyncRoles, safeBack, CALENDAR_PATH, syncStatus, SYNC_STALE_DAYS, takeRunFlag, runGuard, sheetPrefill, planOverlaps, sheetRuns, appRuns, plannedFor, runFitsRequest, expectsRequest, CENTRE_ASKS, openCircles, plannedItems, cellView, centreRemark, noRequestMark, changeWords, compareDay, dateRuns, dayRange, changeGroups, entryWords, placeText, matchSheetLabel, NEUTRAL_CHIP, sheetChip, normName, parseEntries, pickGroup, PICK_ORDER, placeKey, readColumns, serialToIso, sheetState, suggestCentre, suggestTeacher,
} from "../lib/ishangaSheet.ts";
import { labelForRequest, onCalendar } from "../lib/scheduling.ts";

// Serial numbers: 46024 = 2026-01-02, 46025 = 2026-01-03, 46026 = 2026-01-04.
const D1 = 46024, D2 = 46025, D3 = 46026;
// The layout of the 'Ishanga Scheduler' tab: title rows, names (merged over two columns, so only the first has the name),
// Program / Place under them, data from row 8. Columns C-D Bhadra S, E-F Anup Puthumana, G-H Swami.
const grid = [
  ["Ishanga Scheduler"],
  [],
  ["Notes", "", "anything"],
  [],
  ["", "", "Bhadra S", "", "Anup Puthumana", "", "Swami"],
  ["Date", "Day", "Program", "Place", "Program", "Place", "Program ", " Place"],
  [],
  [D1, "Fri", "IEP/Mal 7days", "Pandalam", "Training", "IYC", "", ""],
  [D2, "Sat", "IEP/Mal 7days", "Pandalam", "", "", "Break", ""],
  ["Total", "", "x"],
  [D3, "Sun", "", "", "Committee Meet", "Kanghangad", "Satsang", "Online"],
  [],
];
const layout = { tab_name: "Ishanga Scheduler", names_row: 5, subheader_row: 6, first_data_row: 8, date_col: "A" };

test("column letters", () => {
  assert.equal(colNumber("A"), 1); assert.equal(colNumber("p"), 16); assert.equal(colNumber("AA"), 27);
  assert.equal(colLetters(3), "C"); assert.equal(colLetters(27), "AA");
});

test("serial numbers become dates with their year; other cells are not dates", () => {
  assert.equal(serialToIso(D1), "2026-01-02");
  assert.equal(serialToIso(D3 + 0.5), "2026-01-04");
  assert.equal(serialToIso("2 Jan"), null);
  assert.equal(serialToIso(7), null);
  assert.equal(serialToIso(""), null);
});

test("the header rows are found from the Program / Place row", () => {
  assert.deepEqual(detectHeaderRows(grid), { names_row: 5, subheader_row: 6 });
  assert.equal(detectHeaderRows([["a"], ["b"]]), null);
});

test("column pairs take the name from the first column of the merged cell", () => {
  assert.deepEqual(readColumns(grid, 5, 6), [
    { first_col: 3, heading: "Bhadra S" },
    { first_col: 5, heading: "Anup Puthumana" },
    { first_col: 7, heading: "Swami" },
  ]);
});

test("entries: blank cells give no entry, a non-date row is skipped and counted, text is kept as written", () => {
  const mapped = [{ first_col: 3, teacher_id: "b" }, { first_col: 7, teacher_id: "s" }];
  const r = parseEntries(grid, layout, mapped);
  assert.equal(r.skipped, 1);
  assert.deepEqual(r.dates, ["2026-01-02", "2026-01-03", "2026-01-04"]);
  assert.deepEqual(r.entries.map((e) => `${e.teacher_id} ${e.entry_date} ${e.program_text}|${e.place_text}`).sort(), [
    "b 2026-01-02 IEP/Mal 7days|Pandalam",
    "b 2026-01-03 IEP/Mal 7days|Pandalam",
    "s 2026-01-03 Break|",
    "s 2026-01-04 Satsang|Online",
  ]);
  // From a date onward only.
  assert.equal(parseEntries(grid, layout, mapped, "2026-01-03").entries.length, 3);
});

test("distinct places across the column pairs", () => {
  assert.deepEqual(distinctPlaces(grid, layout, readColumns(grid, 5, 6)).map((p) => p.text), ["IYC", "Kanghangad", "Online", "Pandalam"]);
});

test("place keys and names ignore case, spaces and punctuation", () => {
  assert.equal(placeKey("  I.Y.C "), "iyc");
  assert.equal(placeKey("Pandalam"), placeKey("pandalam "));
  assert.equal(normName("Ebin baby"), normName("Ebin Baby"));
});

test("fingerprint: same layout is equal; a moved or renamed column is described", () => {
  const a = fingerprint(layout, readColumns(grid, 5, 6));
  assert.equal(fingerprintChanges(a, a).length, 0);
  const g2 = grid.map((r) => r.slice());
  g2[4][4] = "Anup P";
  const b = fingerprint(layout, readColumns(g2, 5, 6));
  assert.deepEqual(fingerprintChanges(a, b), ["Columns E–F: was Anup Puthumana, now Anup P"]);
  assert.deepEqual(fingerprintChanges(null, b), ["The mapping has not been confirmed yet."]);
});

test("diff: only changed rows; a cell that became blank is a deletion; dates the sheet does not list are left alone", () => {
  const stored = [
    { teacher_id: "b", entry_date: "2026-01-02", program_text: "IEP/Mal 7days", place_text: "Pandalam" },
    { teacher_id: "b", entry_date: "2026-01-03", program_text: "Training", place_text: "IYC" },
    { teacher_id: "b", entry_date: "2026-01-04", program_text: "Break", place_text: "" },
    { teacher_id: "b", entry_date: "2026-02-01", program_text: "Old", place_text: "" },
  ];
  const { entries, dates } = parseEntries(grid, layout, [{ first_col: 3, teacher_id: "b" }]);
  const d = diffEntries(stored, entries, dates, ["b"]);
  assert.deepEqual(d.upserts.map((x) => x.entry_date), ["2026-01-03"]);
  assert.deepEqual(d.deletes, [{ teacher_id: "b", entry_date: "2026-01-04" }]);
  assert.equal(d.changes.length, 2);
  assert.equal(describeChange(d.changes[0]), "was IYC, now Pandalam");
  assert.equal(describeChange(d.changes[1]), "was Break, now blank");
});

test("names and places are suggested, tolerating small spelling differences", () => {
  const teachers = [{ id: "1", name: "Ebin Baby" }, { id: "2", name: "Swami" }];
  assert.equal(suggestTeacher("Ebin baby", teachers), "1");
  assert.equal(suggestTeacher("Keerthan", teachers), null);
  const centres = [{ id: "k", name: "Kanhangad", slug: "kanhangad" }, { id: "p", name: "Pandalam", slug: "pandalam" }, { id: "t", name: "Thrissur (Town)", slug: "thrissur" }];
  assert.equal(suggestCentre("Kanghangad", centres), "k");
  assert.equal(suggestCentre("pandalam", centres), "p");
  assert.equal(suggestCentre("Thrissur", centres), "t");
  assert.equal(suggestCentre("IYC", centres), null);
  assert.equal(suggestCentre("Online", centres), null);
});

test("the on-calendar rule: full time, 90 day, IE or Guru Pooja", () => {
  assert.equal(onCalendar({ full_time: true, tags: [], capabilities: [] }), true);
  assert.equal(onCalendar({ full_time: false, tags: ["90 Day"], capabilities: [] }), true);
  assert.equal(onCalendar({ full_time: false, tags: [], capabilities: ["IE"] }), true);
  assert.equal(onCalendar({ full_time: false, tags: [], capabilities: ["Guru Pooja"] }), true);
  assert.equal(onCalendar({ full_time: false, tags: [], capabilities: ["Satsang"] }), false);
  assert.equal(onCalendar({ full_time: false, tags: [], capabilities: ["Hatha teacher", "SPS"] }), false);
  assert.equal(onCalendar({}), false);
});

test("suggestion ordering: at the centre, then blank, then busy; plan and sheet disagreeing shows both", () => {
  const places = { pandalam: { kind: "centre", city_id: "P" }, iyc: { kind: "not_a_centre", city_id: null } };
  const dates = ["2026-01-02", "2026-01-03"];
  const at = (p) => dates.map((d) => ({ entry_date: d, program_text: "IEP", place_text: p }));
  const here = sheetState(dates, at("Pandalam"), "P", places, true);
  const blank = sheetState(dates, [], "P", places, true);
  const busy = sheetState(dates, at("IYC"), "P", places, true);
  const unmapped = sheetState(dates, [], "P", places, false);
  assert.equal(here.kind, "here");
  assert.equal(blank.kind, "blank");
  assert.deepEqual(busy, { kind: "other", note: "Busy: IEP at IYC on 2 Jan (+1 more day)" });
  // A place written like the centre's own name is that centre though it was never matched on the sync screen; what is matched there wins.
  const cs = [{ id: "kz", name: "Kozhikode" }, { id: "an", name: "Angadipuram (Perinthalmanna)", short_name: "Angdp" }, { id: "a", name: "Twin" }, { id: "b", name: "twin" }];
  const kz = [{ entry_date: "2027-02-03", program_text: "IEP/Eng 7days", place_text: "Kozhikode " }];
  assert.equal(sheetState(["2027-02-03"], kz, "kz", {}, true).kind, "other");
  assert.equal(sheetState(["2027-02-03"], kz, "kz", withCentres({}, cs), true).kind, "here");
  assert.equal(sheetState(["2027-02-03"], kz, "an", withCentres({}, cs), true).kind, "other", "another centre is still busy");
  assert.equal(sheetState(["2027-02-03"], kz, "kz", withCentres({ kozhikode: { kind: "not_a_centre", city_id: null } }, cs), true).kind, "other");
  assert.deepEqual(Object.keys(withCentres({}, cs)).sort(), ["angadipuram", "angadipuramperinthalmanna", "angdp", "kozhikode"]);
  assert.equal(unmapped.kind, "none");

  const none = { kind: "none" };
  const rank = (g) => PICK_ORDER.indexOf(g.group);
  const a = pickGroup(none, here), b = pickGroup(none, blank), c = pickGroup(none, busy);
  assert.ok(rank(a) < rank(b) && rank(b) < rank(c));
  assert.equal(c.note, "Busy: IEP at IYC on 2 Jan (+1 more day)");
  // The app plans this program but the sheet says busy: both shown, neither wins.
  assert.equal(pickGroup({ kind: "this" }, busy).group, "differ");
  assert.equal(pickGroup({ kind: "else", note: "Training, IYC" }, here).group, "differ");
  // Confirmed for another request stays not selectable whatever the sheet says.
  assert.equal(pickGroup(none, here, "Inner Engineering").group, "taken");
  // Not mapped to the sheet: the app's own grouping as before.
  assert.equal(pickGroup(none, unmapped).group, "free");
});

// ---------- The sheet against the app's own plans ----------
const labelNames = ["IEP/Mal 7days", "Hatha Yoga", "Training"];
const nameLabels = labelNames.map((name) => ({ name }));
const places = { pandalam: { kind: "centre", city_id: "P" }, kochi: { kind: "centre", city_id: "K" }, iyc: { kind: "not_a_centre", city_id: null } };
const cmp = (sheet, o = {}) => compareDay({ sheet, covered: true, expectedLabel: "IEP/Mal 7days", appCityId: "P", labels: nameLabels, places, ...o });
const S = (program_text, place_text) => ({ program_text, place_text });

test("labels match without case or extra spaces", () => {
  assert.equal(matchSheetLabel("  iep/mal   7DAYS ", "", nameLabels)?.name, "IEP/Mal 7days");
  assert.equal(matchSheetLabel("Samyama Volunteering", "Pandalam", nameLabels), null);
});

test("same label and centre: nothing marked", () => {
  assert.equal(cmp(S("IEP/Mal 7days", "Pandalam")), null);
});

test("different label, same centre: differs on the program", () => {
  assert.deepEqual(cmp(S("Hatha Yoga", "Pandalam")), { kind: "differs", label: true, place: false });
});

test("same label, different centre (or not a centre): differs on the place", () => {
  assert.deepEqual(cmp(S("IEP/Mal 7days", "Kochi")), { kind: "differs", label: false, place: true });
  assert.deepEqual(cmp(S("IEP/Mal 7days", "IYC")), { kind: "differs", label: false, place: true });
});

test("sheet text that matches no plan label differs", () => {
  assert.deepEqual(cmp(S("Committee Meet", "Pandalam")), { kind: "differs", label: true, place: false });
});

test("request with no unique label: place only", () => {
  assert.equal(cmp(S("Anything at all", "Pandalam"), { expectedLabel: null }), null);
  assert.deepEqual(cmp(S("Anything at all", "Kochi"), { expectedLabel: null }), { kind: "differs", label: false, place: true });
});

test("blank sheet entry inside the synced range: not in the sheet", () => {
  assert.deepEqual(cmp(S("", "")), { kind: "missing", label: false, place: false });
  assert.deepEqual(cmp(undefined), { kind: "missing", label: false, place: false });
});

test("a place not matched to a centre yet differs, unless it is the app item's own centre or place name", () => {
  assert.deepEqual(cmp(S("IEP/Mal 7days", "Kanghangad")), { kind: "differs", label: false, place: true });
  assert.equal(cmp(S("IEP/Mal 7days", "kanghangad "), { appPlaces: ["Pandalam", "Kanghangad"] }), null);
  assert.equal(cmp(S("IEP/Mal 7days", "")), null);   // no place in the sheet: nothing to compare
  assert.equal(cmp(S("IEP/Mal 7days", "Pandalam"), { appCityId: null }), null);
});

test("date outside the synced range: a blank is not marked", () => {
  assert.equal(cmp(undefined, { covered: false }), null);
  // A non-blank entry is still compared.
  assert.equal(cmp(S("Hatha Yoga", "Pandalam"), { covered: false }).kind, "differs");
});

test("labelForRequest: by program, language and days; the only label otherwise", () => {
  const labels = [
    { name: "IEP/Mal 7days", program: "Inner Engineering", progDays: 7, language: "Malayalam" },
    { name: "IEP/Eng 4days", program: "Inner Engineering", progDays: 4, language: "English" },
    { name: "Hatha", program: "Hatha Yoga", progDays: 0, language: "" },
  ];
  const r = (program_name, start_date, end_date, language) => ({ program_name, start_date, end_date, language });
  assert.equal(labelForRequest(r("Inner Engineering", "2026-01-07", "2026-01-13", "Malayalam"), labels)?.name, "IEP/Mal 7days");
  assert.equal(labelForRequest(r("Inner Engineering", "2026-01-07", "2026-01-09", "Hindi"), labels), null);
  assert.equal(labelForRequest(r("Hatha Yoga (Private institution)", "2026-01-07", null, null), labels)?.name, "Hatha");
});

// ---------- How a sheet entry is drawn ----------
const chipLabels = [{ name: "IEP/Mal 7days", colour: "#D9EAD3" }, { name: "Training", colour: "#FFD6A5" }];
const chipPlaces = { pandalam: { kind: "centre", city_id: "P" }, iyc: { kind: "not_a_centre", city_id: null }, online: { kind: "ignore", city_id: null } };
const names = { P: { name: "Pandalam Town" } };
const chip = (program_text, place_text) => sheetChip({ program_text, place_text }, chipLabels, chipPlaces, names);

test("chip line 1: the plan label's own name and colour, or the raw text in neutral grey", () => {
  assert.deepEqual((({ label, place, colour, matched }) => ({ label, place, colour, matched }))(chip(" iep/mal  7days", "Pandalam")), { label: "IEP/Mal 7days", place: "Pandalam Town", colour: "#D9EAD3", matched: true });
  assert.deepEqual(chip("Committee Meet", "IYC"), { label: "Committee Meet", place: "IYC", colour: NEUTRAL_CHIP, matched: false });
});

test("chip line 2: a mapped centre shows the app's name; not a centre, ignored or unmapped show the sheet's text", () => {
  assert.equal(chip("Training", "pandalam").place, "Pandalam Town");
  assert.equal(chip("Training", "IYC").place, "IYC");
  assert.equal(chip("Training", "Online").place, "Online");
  assert.equal(chip("Training", "Kanghangad").place, "Kanghangad");
});

test("chip: a blank entry is no chip; a place with no program shows the place on line 1", () => {
  assert.equal(chip("", " "), null);
  assert.equal(sheetChip(undefined, chipLabels, chipPlaces, names), null);
  assert.deepEqual(chip("", "Pandalam"), { label: "Pandalam Town", place: "", colour: NEUTRAL_CHIP, matched: false });
});

test("dedupe: when the app and the sheet agree only the app chip shows", () => {
  const agree = compareDay({ sheet: { program_text: "IEP/Mal 7days", place_text: "Pandalam" }, covered: true, expectedLabel: "IEP/Mal 7days", appCityId: "P", labels: chipLabels, places: chipPlaces });
  assert.equal(agree, null);
  assert.equal(cellView(true, agree, true), "app");
  const differ = compareDay({ sheet: { program_text: "Training", place_text: "IYC" }, covered: true, expectedLabel: "IEP/Mal 7days", appCityId: "P", labels: chipLabels, places: chipPlaces });
  assert.equal(cellView(true, differ, true), "both");
  assert.equal(cellView(true, { kind: "missing", label: false, place: false }, false), "missing");
  assert.equal(cellView(false, null, true), "sheet");
  assert.equal(cellView(false, null, false), "none");
  assert.equal(cellView(true, null, false), "app");
});

// ---------- Short centre names and the notification wording ----------
const showPlaces = {
  pandalam: { kind: "centre", city_id: "P" }, mavelikara: { kind: "centre", city_id: "M" },
  iyc: { kind: "not_a_centre", city_id: null }, online: { kind: "not_a_centre", city_id: null },
};
const showCities = { P: { name: "Pandalam Town", short_name: "Pandalam" }, M: { name: "Mavelikara", short_name: null } };
const ctx = { labels: [{ name: "IEP/Mal 7days" }, { name: "Training" }], places: showPlaces, cities: showCities };

test("place display: centre short name, else centre name, else the sheet's own text", () => {
  assert.equal(placeText("PANDALAM", showPlaces, showCities), "Pandalam");
  assert.equal(placeText("Mavelikara", showPlaces, showCities), "Mavelikara");
  assert.equal(placeText("Mavelikara", showPlaces, { M: { name: "Mavelikara", short_name: "  " } }), "Mavelikara");
  assert.equal(placeText("IYC", showPlaces, showCities), "IYC");          // not a centre
  assert.equal(placeText("Kanghangad", showPlaces, showCities), "Kanghangad");   // not mapped yet
  assert.equal(sheetChip({ program_text: "Training", place_text: "Pandalam" }, chipLabels, showPlaces, showCities).place, "Pandalam");
});

test("date ranges: consecutive days as a range, separate runs by commas", () => {
  assert.equal(dateRuns(["2026-01-08", "2026-01-06", "2026-01-07", "2026-01-09", "2026-01-10", "2026-01-11", "2026-01-12"]), "6–12 Jan");
  assert.equal(dateRuns(["2025-12-30", "2025-12-31", "2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04", "2026-01-05"]), "30 Dec–5 Jan");
  assert.equal(dateRuns(["2026-01-03"]), "3 Jan");
  assert.equal(dateRuns(["2026-01-03", "2026-01-04", "2026-01-09", "2026-01-12", "2026-01-13"]), "3–4 Jan, 9 Jan, 12–13 Jan");
});

test("change words: not planned in the app / in the sheet, label's own name, place rule", () => {
  assert.equal(changeWords({ was: null, now: { program: "iep/mal 7days", place: "Mavelikara" } }, ctx), "was not planned in the app, now IEP/Mal 7days at Mavelikara");
  assert.equal(changeWords({ was: { program: "Training", place: "Pandalam" }, now: null }, ctx), "was Training at Pandalam, now not planned in the sheet");
  assert.equal(changeWords({ was: { program: "IEP/Mal 7days", place: "pandalam" }, now: { program: "Committee", place: "IYC" } }, ctx), "was IEP/Mal 7days at Pandalam, now Committee at IYC");
  assert.equal(entryWords({ program: "", place: "Pandalam" }, ctx), "Pandalam");
});

test("remark: only for a mapped centre that differs from the request's centre", () => {
  assert.equal(centreRemark({ program: "x", place: "Mavelikara" }, "P", ctx), " (Mavelikara is a different centre)");
  assert.equal(centreRemark({ program: "x", place: "Pandalam" }, "M", ctx), " (Pandalam is a different centre)");
  assert.equal(centreRemark({ program: "x", place: "Pandalam" }, "P", ctx), "");   // same centre
  assert.equal(centreRemark({ program: "x", place: "IYC" }, "P", ctx), "");        // not a centre
  assert.equal(centreRemark({ program: "x", place: "Online" }, "P", ctx), "");
  assert.equal(centreRemark({ program: "x", place: "Kanghangad" }, "P", ctx), "");  // not mapped
  assert.equal(centreRemark(null, "P", ctx), "");
});

// ---------- The "No request yet" mark ----------
const ACTIVE = ["Submitted", "Awaiting Web Update", "Web updated"];
const nrq = (o) => noRequestMark({ label: { kind: "c", program: "Inner Engineering" }, teacherId: "T", date: "2027-01-08", today: "2027-01-01", requests: [], active: ACTIVE, inApp: (p) => p === "Satsang", onCalendar: true, ...o });

test("no request mark: a request program with no request is marked", () => {
  assert.equal(nrq({}), true);
  assert.equal(nrq({ date: "2027-01-01" }), true);   // today counts
  assert.equal(nrq({ requests: [{ teacher_id: "OTHER", status: "Submitted", start_date: "2027-01-06", end_date: "2027-01-12" }] }), true);   // someone else's request
  assert.equal(nrq({ requests: [{ teacher_id: "T", status: "Cancelled", start_date: "2027-01-06", end_date: "2027-01-12" }] }), true);    // not active
  assert.equal(nrq({ requests: [{ teacher_id: "T", status: "Submitted", start_date: "2027-01-09", end_date: "2027-01-12" }] }), true);    // outside the dates
});

test("no request mark: never with a request, without a program, in the past, scheduled in the app or off the calendar", () => {
  assert.equal(nrq({ requests: [{ teacher_id: "T", status: "Submitted", start_date: "2027-01-06", end_date: "2027-01-12" }] }), false);
  assert.equal(nrq({ requests: [{ teacher_id: "T", status: "Web updated", start_date: "2027-01-08", end_date: null }] }), false);   // one-day request
  assert.equal(nrq({ label: { kind: "c", program: "" } }), false);          // Training, Break: no program_name
  assert.equal(nrq({ label: null }), false);
  assert.equal(nrq({ date: "2026-12-31" }), false);   // past
  assert.equal(nrq({ label: { kind: "c", program: "Satsang" } }), false);   // scheduled_in_app
  assert.equal(nrq({ onCalendar: false }), false);
});

// ---------- "Planned, no request yet": the calendar's ○ items, as the dashboard counts them ----------
const PL = [
  { id: "ie", name: "IEP/Mal 7days", colour: "#D9EAD3", kind: "c", program: "Inner Engineering", progDays: 7, language: "Malayalam" },
  { id: "sat", name: "Satsang", colour: "#FFD6A5", kind: "c", program: "Monthly Satsang", progDays: 0, language: "" },
  { id: "tr", name: "Training", colour: "#FFE59A", kind: "r", program: "", progDays: 0, language: "" },
  { id: "rs", name: "Regional Satsang", colour: "#CFE2F3", kind: "r", program: "Guru Pooja", progDays: 0, language: "" },   // not Centre asks, yet a program is set
  { id: "np", name: "Centre meet", colour: "#EAD1DC", kind: "c", program: "", progDays: 0, language: "" },                 // Centre asks, no program
];
const TODAY = "2027-01-01", LAST = "2027-03-12";
const plan = (id, teacher_id, label_id, start_date, end_date, status = "Planned") => ({ id, teacher_id, label_id, start_date, end_date, place: "Pandalam", status });
const rq = (id, teacher_id, program_name, start_date, end_date, status = "Submitted") => ({ id, teacher_id, program_name, start_date, end_date, status, language: "Malayalam", city_id: "P", place: null, cities: { name: "Pandalam" } });
function planned({ plans = [], reqs = [], sheet = [], synced = false, onCal = () => true, inApp = () => false }) {
  const active = ACTIVE.filter(Boolean);
  const live = reqs.filter((r) => active.includes(r.status));   // the calendar and the server load only active requests
  const reqLabel = (r) => labelForRequest(r, PL);
  const cells = calendarCells({ plans, reqs: live, labels: PL, reqLabel, today: TODAY, last: LAST });
  const sh = new Map(sheet.map(([t, d, program_text, place_text]) => [`${t}|${d}`, { program_text, place_text }]));
  const places = { pandalam: { kind: "centre", city_id: "P" } };
  const cityIds = new Map([["pandalam", "P"]]);
  const marks = calendarMarks({ cells, labels: PL, reqLabel, synced, syncDay: TODAY, coveredTo: synced ? LAST : "", sheet: sh, cityIds, places });
  const chips = new Map();
  if (synced) sh.forEach((e, k) => { const c = sheetChip(e, PL, places, { P: { name: "Pandalam" } }); if (c) chips.set(k, c); });
  const matched = requestMatches({ plans, sheet: synced ? sh : new Map(), labels: PL, places, cityIds, reqs: live, reqLabel, from: TODAY, to: LAST, active: ACTIVE });   // as the calendar and the dashboard
  const circles = openCircles({ cells, marks, sheetChips: chips, labels: PL, onCal, requests: live, active, inApp, today: TODAY, cityIds, cities: { P: { name: "Pandalam" } }, matched });
  return plannedItems(circles);
}
const week = (t, from, n, prog = "IEP/Mal 7days") => Array.from({ length: n }, (_, i) => [t, `2027-01-${String(from + i).padStart(2, "0")}`, prog, "Pandalam"]);

test("planned: a multi-day plan is one item", () => {
  const it = planned({ plans: [plan("1", "A", "ie", "2027-01-06", "2027-01-12")] });
  assert.equal(it.length, 1);
  assert.deepEqual([it[0].start, it[0].end, it[0].program], ["2027-01-06", "2027-01-12", "Inner Engineering"]);
});

test("planned: an app plan and a sheet entry that agree count once; a sheet-only run counts once", () => {
  assert.equal(planned({ plans: [plan("1", "A", "ie", "2027-01-06", "2027-01-12")], sheet: week("A", 6, 7), synced: true }).length, 1);
  assert.equal(planned({ sheet: week("B", 6, 7), synced: true }).length, 1);
  assert.equal(planned({ sheet: [...week("B", 6, 3), ...week("B", 20, 2)], synced: true }).length, 2);   // two separate runs
});

test("planned: an active request makes it received; a cancelled request still counts as yet to come", () => {
  const p = [plan("1", "A", "ie", "2027-01-06", "2027-01-12")];
  assert.equal(planned({ plans: p, reqs: [rq("r1", "A", "Inner Engineering", "2027-01-06", "2027-01-12")] }).length, 0);
  assert.equal(planned({ plans: p, reqs: [rq("r1", "A", "Inner Engineering", "2027-01-06", "2027-01-12", "Cancelled")] }).length, 1);
  assert.equal(planned({ sheet: week("B", 6, 7), synced: true, reqs: [rq("r2", "B", "Inner Engineering", "2027-01-06", "2027-01-12")] }).length, 0);
});

test("planned: scheduled in the app, past, no program, confirmed and off-calendar Ishangas are not counted", () => {
  assert.equal(planned({ plans: [plan("1", "A", "sat", "2027-01-06", "2027-01-06")], inApp: (x) => x === "Monthly Satsang" }).length, 0);
  assert.equal(planned({ plans: [plan("1", "A", "ie", "2026-12-20", "2026-12-26")] }).length, 0);              // ended before today
  assert.equal(planned({ plans: [plan("1", "A", "tr", "2027-01-06", "2027-01-08")] }).length, 0);              // Training: no program_name
  assert.equal(planned({ plans: [plan("1", "A", "ie", "2027-01-06", "2027-01-12", "Confirmed")] }).length, 0); // shows ●, not ○
  assert.equal(planned({ plans: [plan("1", "A", "ie", "2027-01-06", "2027-01-12")], onCal: (t) => t !== "A" }).length, 0);
  assert.equal(planned({ sheet: week("B", 6, 7, "Committee meet"), synced: true }).length, 0);                // sheet text matches no label
});

test("planned: a sheet entry never synced is not counted; app plans still are", () => {
  assert.equal(planned({ sheet: week("B", 6, 7), synced: false }).length, 0);
  assert.equal(planned({ plans: [plan("1", "A", "ie", "2027-01-06", "2027-01-12")], sheet: week("B", 6, 7), synced: false }).length, 1);
});

// ---------- Which labels expect a request: Kind = Centre asks AND a program in "Matches requests for", not scheduled in the app ----------
test("expects request: only Centre asks with a program, not scheduled in the app", () => {
  const no = () => false;
  assert.equal(CENTRE_ASKS, "c");
  assert.equal(expectsRequest({ kind: "c", program: "Inner Engineering" }, no), true);
  assert.equal(expectsRequest({ kind: "r", program: "Guru Pooja" }, no), false);   // edge case: another kind with a program set
  assert.equal(expectsRequest({ kind: "o", program: "Guru Pooja" }, no), false);
  assert.equal(expectsRequest({ kind: "c", program: "  " }, no), false);
  assert.equal(expectsRequest({ kind: "c", program: "Monthly Satsang" }, (p) => p === "Monthly Satsang"), false);
  assert.equal(expectsRequest(undefined, no), false);
});

const cellsFor = (plans, reqs = []) => calendarCells({ plans, reqs, labels: PL, reqLabel: (r) => labelForRequest(r, PL), today: TODAY, last: LAST, inApp: () => false });

test("○: a label whose Kind is not Centre asks shows no ○, even with a program set (app plan and sheet entry)", () => {
  assert.equal(planned({ plans: [plan("1", "A", "rs", "2027-01-06", "2027-01-06")] }).length, 0);
  assert.equal(planned({ sheet: week("B", 6, 1, "Regional Satsang"), synced: true }).length, 0);
  assert.equal(cellsFor([plan("1", "A", "rs", "2027-01-06", "2027-01-06")]).get("A|2027-01-06").noRequest, false);
});

test("○: a Centre asks label with a program and no request shows ○ (app plan and sheet entry)", () => {
  assert.equal(planned({ plans: [plan("1", "A", "ie", "2027-01-06", "2027-01-12")] }).length, 1);
  assert.equal(planned({ sheet: week("B", 6, 1), synced: true }).length, 1);
  assert.equal(cellsFor([plan("1", "A", "ie", "2027-01-06", "2027-01-12")]).get("A|2027-01-06").noRequest, true);
});

test("●: a Centre asks label with its request shows the confirmed request, not ○", () => {
  const c = cellsFor([plan("1", "A", "ie", "2027-01-06", "2027-01-12")], [rq("r1", "A", "Inner Engineering", "2027-01-06", "2027-01-12")]);
  const x = c.get("A|2027-01-08");
  assert.ok(x.req);
  assert.equal(x.status, "Confirmed");   // drawn with ●
  assert.equal(planned({ plans: [plan("1", "A", "ie", "2027-01-06", "2027-01-12")], reqs: [rq("r1", "A", "Inner Engineering", "2027-01-06", "2027-01-12")] }).length, 0);
});

test("○: a label with no program shows no ○ (app plan and sheet entry)", () => {
  assert.equal(planned({ plans: [plan("1", "A", "np", "2027-01-06", "2027-01-06")] }).length, 0);
  assert.equal(planned({ plans: [plan("1", "A", "tr", "2027-01-06", "2027-01-06")] }).length, 0);
  assert.equal(planned({ sheet: week("B", 6, 1, "Centre meet"), synced: true }).length, 0);
});

// ---------- Matching a sheet entry to a plan label: "<program> (<place>)" first, then "<program>" ----------
const SL = [
  { id: "s", name: "Satsang", colour: "#FFD6A5", kind: "c", program: "Monthly Satsang" },
  { id: "so", name: "Satsang (Online)", colour: "#CFE2F3", kind: "r", program: "" },
  { id: "t", name: "Training", colour: "#FFE59A", kind: "o", program: "" },
];
test("sheet label: program with place first", () => {
  assert.equal(matchSheetLabel("Satsang", "Online", SL).name, "Satsang (Online)");
  assert.equal(sheetChip({ program_text: "Satsang", place_text: "Online" }, SL, {}, {}).label, "Satsang (Online)");   // the label's own name, "(Online)" kept
  assert.equal(sheetChip({ program_text: "Satsang", place_text: "Online" }, SL, {}, {}).colour, "#CFE2F3");
});
test("sheet label: falls back to the program alone", () => {
  assert.equal(matchSheetLabel("Satsang", "Pandalam", SL).name, "Satsang");
  assert.equal(matchSheetLabel("Satsang", "Online", SL.filter((l) => l.id !== "so")).name, "Satsang");
  assert.equal(matchSheetLabel("Satsang", "", SL).name, "Satsang");
  assert.equal(matchSheetLabel("", "Online", SL), null);
});
test("sheet label: Training + IYC picks Training (IYC) when it exists", () => {
  assert.equal(matchSheetLabel("Training", "IYC", SL).name, "Training");
  const withIyc = [...SL, { id: "ti", name: "Training (IYC)", colour: "#EEE", kind: "o", program: "" }];
  assert.equal(matchSheetLabel("Training", "IYC", withIyc).name, "Training (IYC)");
});
test("sheet label: case and spacing differences still match", () => {
  assert.equal(matchSheetLabel("  sATSANG ", "  online  ", SL).name, "Satsang (Online)");
  assert.equal(matchSheetLabel("Satsang", "Online", [{ name: " satsang  (online) ", kind: "r" }]).name, " satsang  (online) ");
});
test("sheet label: duplicates prefer the label that is not Centre asks, never throw", () => {
  const dup = [{ id: "a", name: "Satsang (Online)", kind: "c", program: "Monthly Satsang" }, { id: "b", name: "satsang (online)", kind: "r", program: "" }];
  assert.equal(matchSheetLabel("Satsang", "Online", dup).id, "b");
  assert.equal(matchSheetLabel("Satsang", "Online", [dup[0], { ...dup[0], id: "c" }]).id, "a");   // both Centre asks: the first
});
test("sheet label drives ○: Satsang + Online on a Regional label shows no ○ and is not counted", () => {
  const labels = [...PL, { id: "so", name: "Satsang (Online)", colour: "#CFE2F3", kind: "r", program: "Monthly Satsang" }];
  const sh = new Map([["B|2027-01-10", { program_text: "Satsang", place_text: "Online" }]]);
  const chips = new Map(); sh.forEach((e, k) => chips.set(k, sheetChip(e, labels, {}, {})));
  const circ = (ls, cs) => openCircles({ cells: new Map(), marks: new Map(), sheetChips: cs, labels: ls, onCal: () => true, requests: [], active: ACTIVE, inApp: () => false, today: TODAY, cityIds: new Map(), cities: {} });
  assert.equal(circ(labels, chips).size, 0);
  const plain = new Map(); sh.forEach((e, k) => plain.set(k, sheetChip(e, PL, {}, {})));   // no "(Online)" label: falls back to "Satsang", Centre asks
  assert.equal(circ(PL, plain).size, 1);
});

// ---------- Sheet matching key: no case, no spaces, full-width or curly brackets as ( ) ----------
test("sheet key: bracket and spacing forms of the label all match Satsang + Online", () => {
  for (const name of ["Satsang(Online)", "Satsang (Online)", "satsang ( online )", "SATSANG (ONLINE)", "Satsang  ( Online )", "Satsang（Online）", "Satsang {Online}"]) {
    assert.equal(matchSheetLabel("Satsang", "Online", [{ name: "Satsang", kind: "c" }, { name, kind: "r" }])?.name, name, name);
  }
  assert.equal(matchSheetLabel("Satsang", "ONLINE", SL).name, "Satsang (Online)");   // ONLINE vs Online
  assert.equal(matchSheetLabel("  Satsang ", " online", SL).name, "Satsang (Online)");
});
test("sheet key: the program-alone fallback ignores spaces too", () => {
  assert.equal(matchSheetLabel("Free Intro/Eng", "Pandalam", [{ name: "Free Intro / Eng", kind: "c" }]).name, "Free Intro / Eng");
  assert.equal(matchSheetLabel("free intro / eng", "", [{ name: "Free Intro/Eng", kind: "c" }]).name, "Free Intro/Eng");
});
test("sheet key: Satsang + Zoom picks Satsang (Zoom) over Satsang", () => {
  const ls = [{ id: "s", name: "Satsang", kind: "c" }, { id: "z", name: "Satsang (Zoom)", kind: "c" }];
  assert.equal(matchSheetLabel("Satsang", "Zoom", ls).id, "z");
  assert.equal(matchSheetLabel("Satsang", "Online", ls).id, "s");   // no Satsang (Online): the program alone
});

// ---------- Sync review: changes grouped by Ishanga, consecutive days with the same change as one row ----------
const ch = (teacher_id, who, date, label) => ({ teacher_id, who, date, label });
const byLabel = (x) => x.label;
test("review runs: consecutive days, gaps, single day, month change", () => {
  const g = changeGroups([
    ch("b", "Bhadra", "2027-01-05", "IE"), ch("b", "Bhadra", "2027-01-02", "IE"), ch("b", "Bhadra", "2027-01-03", "IE"), ch("b", "Bhadra", "2027-01-04", "IE"),
    ch("b", "Bhadra", "2027-01-14", "IE"),                                     // a gap: its own row
    ch("b", "Bhadra", "2027-01-15", "Training"),                               // the next day, another change: its own row
    ch("a", "Anil", "2027-01-30", "IE"), ch("a", "Anil", "2027-01-31", "IE"), ch("a", "Anil", "2027-02-01", "IE"),
  ], byLabel);
  assert.deepEqual(g.map((x) => x.who), ["Anil", "Bhadra"]);   // by name
  assert.deepEqual(g[0].runs.map((r) => r.range), ["30 Jan–1 Feb"]);
  assert.deepEqual(g[1].runs.map((r) => [r.range, r.item.label]), [["2–5 Jan", "IE"], ["14 Jan", "IE"], ["15 Jan", "Training"]]);
  assert.equal(dayRange("2027-01-14", "2027-01-14"), "14 Jan");
  assert.equal(dayRange("2026-12-30", "2027-01-02"), "30 Dec–2 Jan");
});
test("review runs: 200 rows", () => {
  const items = [];
  for (let i = 0; i < 200; i++) items.push(ch(`t${i % 4}`, `Ishanga ${i % 4}`, `2027-0${1 + Math.floor(i / 100)}-${String(1 + (i % 25)).padStart(2, "0")}`, i % 2 ? "IE" : "Satsang"));
  const g = changeGroups(items, byLabel);
  assert.equal(g.length, 4);
  assert.equal(g.reduce((n, x) => n + x.runs.reduce((m, r) => m + 1 + Math.round((Date.parse(r.to) - Date.parse(r.from)) / 864e5), 0), 0), 200);   // every day in exactly one row
  const all = changeGroups(Array.from({ length: 200 }, (_, i) => ch("t", "T", new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10), "IE")), byLabel);
  assert.deepEqual(all[0].runs.map((r) => r.range), ["1 Jan–19 Jul"]);
  assert.deepEqual(changeGroups([], byLabel), []);
});

// ---------- A request stands for an app plan or a sheet run: same programme, centre and overlapping dates ----------
const ML = [
  { id: "ie", name: "IEP/Mal 7days", colour: "#D9EAD3", kind: "c", program: "Inner Engineering", progDays: 7, language: "Malayalam" },
  { id: "tr", name: "Training", colour: "#FFE59A", kind: "r", program: "", progDays: 0, language: "" },
];
const MP = { kanhangad: { kind: "centre", city_id: "K" }, pandalam: { kind: "centre", city_id: "P" }, online: { kind: "ignore", city_id: null } };
const days7 = (tid, place, from = "2026-12-30") => Array.from({ length: 7 }, (_, i) => ({ teacher_id: tid, entry_date: new Date(Date.parse(from) + i * 864e5).toISOString().slice(0, 10), program_text: "IEP/Mal 7days", place_text: place }));
const kReq = (o = {}) => ({ id: "rk", program_name: "Inner Engineering", start_date: "2026-12-30", end_date: "2027-01-05", language: "Malayalam", city_id: "K", teacher_id: null, status: "Submitted", ...o });
const fitFor = (r) => labelForRequest(r, ML);

test("request match: a sheet run matches an unassigned request (same programme, centre, overlapping dates)", () => {
  const runs = sheetRuns(days7("BS", "Kanhangad"), ML, MP);
  assert.equal(runs.length, 1);
  assert.deepEqual([runs[0].start, runs[0].end, runs[0].cityId, runs[0].label.name], ["2026-12-30", "2027-01-05", "K", "IEP/Mal 7days"]);
  const r = kReq();
  assert.deepEqual(plannedFor(runs, r, fitFor(r)).map((x) => x.teacher_id), ["BS"]);
});
test("request match: none when the centre differs, or the place is information only or not mapped", () => {
  const r = kReq();
  assert.equal(plannedFor(sheetRuns(days7("BS", "Pandalam"), ML, MP), r, fitFor(r)).length, 0);
  assert.equal(plannedFor(sheetRuns(days7("BS", "Online"), ML, MP), r, fitFor(r)).length, 0);
  assert.equal(plannedFor(sheetRuns(days7("BS", "Kasaragod Town"), ML, MP), r, fitFor(r)).length, 0);
  assert.equal(plannedFor(sheetRuns(days7("BS", "Kanhangad", "2027-01-06"), ML, MP), r, fitFor(r)).length, 0);   // no overlap
  assert.equal(runFitsRequest(sheetRuns(days7("BS", "Kanhangad"), ML, MP)[0], { ...r, program_name: "Hatha Yoga" }, null), false);   // another programme
});
test("request match: an app plan and a sheet run for the same Ishanga show once", () => {
  const r = kReq();
  const runs = [...appRuns([{ teacher_id: "BS", label_id: "ie", start_date: "2026-12-30", end_date: "2027-01-05", place: "Kanhangad" }], ML, (p) => (p.toLowerCase() === "kanhangad" ? "K" : null)), ...sheetRuns(days7("BS", "Kanhangad"), ML, MP)];
  const got = plannedFor(runs, r, fitFor(r));
  assert.equal(got.length, 1);
  assert.equal(got[0].src, "app");
});
test("request match: two different Ishangas planned give two suggestions (so none is pre-selected)", () => {
  const r = kReq();
  const got = plannedFor(sheetRuns([...days7("BS", "Kanhangad"), ...days7("AN", "Kanhangad")], ML, MP), r, fitFor(r));
  assert.deepEqual(got.map((x) => x.teacher_id).sort(), ["AN", "BS"]);
});
test("request match: assigned to another Ishanga gives ≠ on the planned days; assigned to this one or unassigned does not", () => {
  const sheet = new Map(days7("BS", "Kanhangad").map((e) => [`${e.teacher_id}|${e.entry_date}`, { program_text: e.program_text, place_text: e.place_text }]));
  const run = (reqs) => requestMatches({ plans: [], sheet, labels: ML, places: MP, cityIds: new Map(), reqs, reqLabel: fitFor, from: "2026-12-30", to: "2027-03-01", active: ACTIVE });
  assert.equal(run([kReq({ teacher_id: "AN" })]).get("BS|2027-01-02").other, "AN");
  assert.equal(run([kReq()]).get("BS|2027-01-02").other, null);
  assert.equal(run([kReq({ teacher_id: "BS" })]).get("BS|2027-01-02").other, null);
  assert.equal(run([kReq({ teacher_id: "AN" }), kReq({ id: "r2", teacher_id: "BS" })]).get("BS|2027-01-02").other, null);   // this Ishanga's own request wins
  assert.equal(run([kReq({ city_id: "P" })]).size, 0);
});
test("request match: ○ disappears and the Planned count drops when a matching request arrives, even unassigned", () => {
  const p = [plan("1", "A", "ie", "2027-01-06", "2027-01-12")];
  assert.equal(planned({ plans: p }).length, 1);
  assert.equal(planned({ plans: p, reqs: [{ ...rq("r1", null, "Inner Engineering", "2027-01-06", "2027-01-12"), teacher_id: null }] }).length, 0);
  assert.equal(planned({ plans: p, reqs: [{ ...rq("r1", null, "Inner Engineering", "2027-01-06", "2027-01-12"), teacher_id: null, city_id: "X" }] }).length, 1);   // another centre
  assert.equal(planned({ sheet: week("B", 6, 7), synced: true }).length, 1);
  assert.equal(planned({ sheet: week("B", 6, 7), synced: true, reqs: [{ ...rq("r2", null, "Inner Engineering", "2027-01-06", "2027-01-12"), teacher_id: null }] }).length, 0);
  assert.equal(planned({ sheet: week("B", 6, 7), synced: true, reqs: [rq("r3", "OTHER", "Inner Engineering", "2027-01-06", "2027-01-12")] }).length, 0);   // assigned elsewhere: ≠, not ○
});

// ---------- Regression: rows like the real case (Bhadra Seethammal, IEP/Mal 7days at Mavelikara, an unassigned "Web updated" request 6–12 Jan) ----------
const MV = { mavelikara: { kind: "centre", city_id: "MV" }, wayanad: { kind: "centre", city_id: "WY" } };
const mvSheet = (from = 6) => new Map(Array.from({ length: 7 }, (_, i) => [`BS|2027-01-${String(from + i).padStart(2, "0")}`, { program_text: "IEP/Mal 7days", place_text: "Mavelikara" }]));
const mvReq = (o = {}) => ({ id: "mv", program_name: "Inner Engineering", start_date: "2027-01-06", end_date: "2027-01-12", language: "Malayalam", city_id: "MV", teacher_id: null, status: "Web updated", ...o });
const mvMatch = (reqs, sheet = mvSheet()) => requestMatches({ plans: [], sheet, labels: ML, places: MV, cityIds: new Map(), reqs, reqLabel: fitFor, from: "2027-01-01", to: "2027-03-01", active: ACTIVE });

test("regression: a plan with no request keeps ○; another centre's request or a cancelled one does not take it away", () => {
  assert.equal(mvMatch([]).size, 0);                                       // no request: ○
  assert.equal(mvMatch([mvReq({ city_id: "WY" })]).size, 0);               // a request for a different centre: ○
  assert.equal(mvMatch([mvReq({ start_date: "2027-01-20", end_date: "2027-01-26" })]).size, 0);   // different dates: ○
  for (const status of ["Cancelled", "Postponed", "Archived"]) assert.equal(mvMatch([mvReq({ status })]).size, 0, status);
  assert.equal(matchMark(mvMatch([]).get("BS|2027-01-08"), "BS"), null);
  // the same through the calendar/dashboard count
  const p = [plan("1", "A", "ie", "2027-01-06", "2027-01-12")];
  assert.equal(planned({ plans: p, reqs: [{ ...rq("x", null, "Inner Engineering", "2027-01-06", "2027-01-12", "Cancelled"), teacher_id: null }] }).length, 1);
  assert.equal(planned({ plans: p, reqs: [{ ...rq("x", null, "Inner Engineering", "2027-01-06", "2027-01-12"), teacher_id: null, city_id: "Elsewhere" }] }).length, 1);
});

test("regression: an active unassigned request, same centre and overlapping dates, gives ◐ (not counted); assigned here ●; elsewhere ≠", () => {
  assert.equal(matchMark(mvMatch([mvReq()]).get("BS|2027-01-08"), "BS"), "half");
  assert.equal(matchMark(mvMatch([mvReq({ teacher_id: "BS" })]).get("BS|2027-01-08"), "BS"), "full");
  assert.equal(matchMark(mvMatch([mvReq({ teacher_id: "EB" })]).get("BS|2027-01-08"), "BS"), "neq");
  assert.equal(matchMark(mvMatch([mvReq()], mvSheet(9)).get("BS|2027-01-14"), "BS"), "half");   // a run that only overlaps: every day of it
  const p = [plan("1", "A", "ie", "2027-01-06", "2027-01-12")];
  assert.equal(planned({ plans: p, reqs: [{ ...rq("x", null, "Inner Engineering", "2027-01-06", "2027-01-12"), teacher_id: null }] }).length, 0);
});

test("regression: a label with no programme (Satsang (Online)) never gets a mark", () => {
  const labels = [...ML, { id: "so", name: "Satsang (Online)", colour: "#CFE2F3", kind: "r", program: "", progDays: 0, language: "" }];
  const sheet = new Map([["BS|2027-01-10", { program_text: "Satsang", place_text: "Online" }]]);
  const m = requestMatches({ plans: [], sheet, labels, places: MV, cityIds: new Map(), reqs: [mvReq({ program_name: "Monthly Satsang", start_date: "2027-01-10", end_date: "2027-01-10" })], reqLabel: () => null, from: "2027-01-01", to: "2027-03-01", active: ACTIVE });
  assert.equal(m.size, 0);
  const chip = sheetChip({ program_text: "Satsang", place_text: "Online" }, labels, {}, {});
  assert.equal(openCircles({ cells: new Map(), marks: new Map(), sheetChips: new Map([["BS|2027-01-10", chip]]), labels, onCal: () => true, requests: [], active: ACTIVE, inApp: () => false, today: "2027-01-01", cityIds: new Map(), cities: {} }).size, 0);
});

// ---------- The card's requests: what tapping a matched sheet or app plan card opens ----------
const ids = (m) => cardRequests(m).map((r) => r.id);

test("card requests: a sheet card ◐ with one request opens that request", () => {
  const m = mvMatch([mvReq()]).get("BS|2027-01-08");
  assert.deepEqual(ids(m), ["mv"]);
  assert.equal(matchMark(m, "BS"), "half");
});

test("card requests: two active requests for the same run list both, newest first", () => {
  const reqs = [mvReq({ id: "old", created_at: "2026-11-02T10:00:00Z" }), mvReq({ id: "new", created_at: "2026-12-01T09:00:00Z" }), mvReq({ id: "gone", status: "Cancelled", created_at: "2026-12-10T09:00:00Z" })];
  assert.deepEqual(ids(mvMatch(reqs).get("BS|2027-01-10")), ["new", "old"]);   // a cancelled request is never listed
});

test("card requests: assigned here ●, assigned elsewhere ≠, each opens its request; ○ opens nothing", () => {
  assert.deepEqual(ids(mvMatch([mvReq({ teacher_id: "BS" })]).get("BS|2027-01-08")), ["mv"]);
  const el = mvMatch([mvReq({ teacher_id: "EB" })]).get("BS|2027-01-08");
  assert.equal(matchMark(el, "BS"), "neq");
  assert.deepEqual(ids(el), ["mv"]);
  assert.deepEqual(ids(mvMatch([]).get("BS|2027-01-08")), []);
  assert.deepEqual(cardRequests(undefined), []);
});

test("card requests: an app plan ◐ opens the request; an app plan and a sheet run on one day give one list", () => {
  const plans = [{ teacher_id: "BS", label_id: "ie", start_date: "2027-01-06", end_date: "2027-01-12", place: "Mavelikara" }];
  const run = (sheet, reqs) => requestMatches({ plans, sheet, labels: ML, places: MV, cityIds: new Map([["mavelikara", "MV"]]), reqs, reqLabel: fitFor, from: "2027-01-01", to: "2027-03-01", active: ACTIVE });
  const app = run(new Map(), [mvReq()]).get("BS|2027-01-07");
  assert.equal(matchMark(app, "BS"), "half");
  assert.deepEqual(ids(app), ["mv"]);
  const both = run(mvSheet(), [mvReq({ created_at: "2026-12-01T00:00:00Z" }), mvReq({ id: "mv2", teacher_id: "BS", created_at: "2026-11-01T00:00:00Z" })]).get("BS|2027-01-07");
  assert.deepEqual(ids(both), ["mv", "mv2"]);   // each request once, newest first
  assert.equal(matchMark(both, "BS"), "full");  // the mark still prefers the one assigned here
});

// ---------- Several Ishangas on one request: coverage, the main Ishanga, preselecting, the calendar ----------
// Bhadra (BS) on the sheet 6–12 Jan at Mavelikara (the whole 7 day request); Eshwar (EB) only 6–8 Jan; Kavya (KV) has no plan.
const crewSheet = () => { const m = mvSheet(); ["06", "07", "08"].forEach((d) => m.set(`EB|2027-01-${d}`, { program_text: "IEP/Mal 7days", place_text: "Mavelikara" })); return m; };
const crewRuns = (sheet = crewSheet()) => planRuns({ plans: [], sheet, labels: ML, places: MV, cityIds: new Map() });
const crewReq = mvReq();

test("several Ishangas: someone planned for part of the dates gets the note; no plan means no note", () => {
  const eb = coverOf("EB", crewRuns(), crewReq, fitFor(crewReq));
  assert.equal(eb.partial, true);
  assert.equal(partialNote("Eshwar", eb), `Eshwar is planned for ${dayRange("2027-01-06", "2027-01-08")} only.`);
  const kv = coverOf("KV", crewRuns(), crewReq, fitFor(crewReq));
  assert.deepEqual([kv.partial, kv.days.length, partialNote("Kavya", kv)], [false, 7, ""]);   // no plan: there for every day
  assert.equal(partialNote("Bhadra", coverOf("BS", crewRuns(), crewReq, fitFor(crewReq))), "");
  assert.equal(requestDays("2027-01-06", "2027-01-12").length, 7);
});

test("several Ishangas: with one there for the whole program, Confirm stays and they are the main Ishanga", () => {
  const c = coverage(["EB", "BS"], crewRuns(), crewReq, fitFor(crewReq));
  assert.deepEqual(c.full, ["BS"]);
  assert.equal(noFullCover(c), false);
  assert.equal(confirmWord(c), "Confirm");
  assert.equal(mainIshanga(c), "BS");   // the first one there for the whole program, not the first in the list
});

test("several Ishangas: nobody there for the whole program reads 'Confirm anyway', the first is main, the uncovered days are listed", () => {
  const sheet = new Map(); ["06", "07", "08"].forEach((d) => sheet.set(`EB|2027-01-${d}`, { program_text: "IEP/Mal 7days", place_text: "Mavelikara" }));
  ["10", "11"].forEach((d) => sheet.set(`BS|2027-01-${d}`, { program_text: "IEP/Mal 7days", place_text: "Mavelikara" }));
  const c = coverage(["EB", "BS"], crewRuns(sheet), crewReq, fitFor(crewReq));
  assert.deepEqual(c.full, []);
  assert.equal(noFullCover(c), true);
  assert.equal(confirmWord(c), "Confirm anyway");
  assert.equal(mainIshanga(c), "EB");
  assert.deepEqual(c.gaps, ["2027-01-09", "2027-01-12"]);
  assert.equal(confirmWord(null), "Confirm");
  assert.equal(noFullCover(coverage([], crewRuns(sheet), crewReq, fitFor(crewReq))), false);   // nobody chosen: no warning
});

test("several Ishangas: two planned Ishangas are both preselected, in plan order, only those who can be chosen", () => {
  const runs = crewRuns();
  const planned = plannedFor(runs, crewReq, fitFor(crewReq));
  assert.deepEqual(preselectCrew(planned, () => true).sort(), ["BS", "EB"]);
  assert.deepEqual(preselectCrew(planned, (t) => t !== "EB"), ["BS"]);
  assert.deepEqual(preselectCrew([{ teacher_id: "BS" }, { teacher_id: "BS" }], () => true), ["BS"]);
});

test("several Ishangas: nobody is added twice", () => {
  assert.deepEqual(addIshanga(["BS"], "BS"), ["BS"]);
  assert.deepEqual(addIshanga(["BS"], "EB"), ["BS", "EB"]);
  assert.deepEqual(addIshanga(["BS"], ""), ["BS"]);
  // rows from request_ishangas: the main one and repeats never count as extra
  const ex = extrasByRequest([{ request_id: "mv", teacher_id: "BS" }, { request_id: "mv", teacher_id: "EB" }, { request_id: "mv", teacher_id: "EB" }, { request_id: "gone", teacher_id: "KV" }], new Map([["mv", "BS"]]));
  assert.deepEqual(Object.fromEntries(ex), { mv: ["EB"] });
});

test("several Ishangas: an extra Ishanga shows ● on the days they cover and is busy there; ◐ and the Planned count stay the same", () => {
  const sheet = crewSheet(), runs = crewRuns(sheet);
  const req = mvReq({ teacher_id: "BS" });
  const extras = new Map([["mv", ["EB"]]]);
  const m = requestMatches({ plans: [], sheet, labels: ML, places: MV, cityIds: new Map(), reqs: [req], reqLabel: fitFor, from: "2027-01-01", to: "2027-03-01", active: ACTIVE, extras });
  assert.equal(matchMark(m.get("EB|2027-01-07"), "EB"), "full");
  assert.equal(matchMark(m.get("BS|2027-01-07"), "BS"), "full");
  // without the extra row EB's run is someone else's request: ≠, as before
  const m0 = requestMatches({ plans: [], sheet, labels: ML, places: MV, cityIds: new Map(), reqs: [req], reqLabel: fitFor, from: "2027-01-01", to: "2027-03-01", active: ACTIVE });
  assert.equal(matchMark(m0.get("EB|2027-01-07"), "EB"), "neq");
  // unassigned: still ◐ for both
  const mu = requestMatches({ plans: [], sheet, labels: ML, places: MV, cityIds: new Map(), reqs: [mvReq()], reqLabel: fitFor, from: "2027-01-01", to: "2027-03-01", active: ACTIVE, extras: new Map() });
  assert.equal(matchMark(mu.get("EB|2027-01-07"), "EB"), "half");
  // the calendar: EB has the request on 6–8 Jan only; KV (no plan) on every day of it
  const sp = extraSpans([req], new Map([["mv", ["EB", "KV"]]]), runs, fitFor);
  assert.deepEqual(sp.get("mv"), [{ teacher_id: "EB", start: "2027-01-06", end: "2027-01-08" }, { teacher_id: "KV", start: "2027-01-06", end: "2027-01-12" }]);
  const cells = calendarCells({ plans: [], reqs: [{ ...req, cities: { name: "Mavelikara" } }], labels: ML, reqLabel: fitFor, today: "2027-01-01", last: "2027-03-01", spans: sp });
  assert.equal(cells.get("EB|2027-01-08")?.req?.id, "mv");
  assert.equal(cells.get("EB|2027-01-09"), undefined);
  assert.equal(cells.get("BS|2027-01-12")?.req?.id, "mv");   // the main Ishanga keeps all the request's days
  // the dashboard's Planned count does not change for a request with extra Ishangas
  const p = [plan("1", "A", "ie", "2027-01-06", "2027-01-12")];
  assert.equal(planned({ plans: p, reqs: [rq("r1", "A", "Inner Engineering", "2027-01-06", "2027-01-12")] }).length, 0);
});

test("several Ishangas: an extra Ishanga's day shows ≠ when the sheet now has something else; blank days stay unmarked", () => {
  const req = { ...mvReq({ teacher_id: "BS" }), cities: { name: "Mavelikara" } }, extras = new Map([["mv", ["EB"]]]);
  const at = (o = {}, reqs = [req], plans = [], ex = extras) => {
    const sheet = crewSheet();   // EB: this program on 6–8 Jan
    for (const [d, e] of Object.entries(o)) if (e) sheet.set(`EB|2027-01-${d}`, { program_text: e[0], place_text: e[1] }); else sheet.delete(`EB|2027-01-${d}`);
    const runs = planRuns({ plans, sheet, labels: ML, places: MV, cityIds: new Map() });
    const cells = calendarCells({ plans, reqs, labels: ML, reqLabel: fitFor, today: "2027-01-01", last: "2027-03-01", spans: extraSpans(reqs, ex, runs, fitFor, { sheet, labels: ML, places: MV }) });
    const marks = calendarMarks({ cells, labels: ML, reqLabel: fitFor, synced: true, syncDay: "2027-01-01", coveredTo: "2027-01-12", sheet, cityIds: new Map(), places: MV });
    return (d) => [cells.get(`EB|2027-01-${d}`)?.key ?? null, marks.get(`EB|2027-01-${d}`)?.kind ?? null];
  };
  const asPlanned = at();
  assert.deepEqual(["06", "08", "09", "12"].map(asPlanned), [["rmv", null], ["rmv", null], [null, null], [null, null]]);   // part-time cover: nothing marked
  // the middle day, then the last planned day, moved to another program
  assert.deepEqual(["06", "07", "08"].map(at({ "07": ["Training", "IYC"] })), [["rmv", null], ["rmv", "differs"], ["rmv", null]]);
  assert.deepEqual(["07", "08"].map(at({ "08": ["Training", "IYC"] })), [["rmv", null], ["rmv", "differs"]]);
  assert.deepEqual(at({ "07": ["IEP/Mal 7days", "Wayanad"] })("07"), ["rmv", "differs"]);     // the same program at another centre
  assert.deepEqual(at({ "07": ["IEP/Mal 7days", "Somewhere"] })("07"), ["rmv", "differs"]);   // a place not matched to a centre yet
  assert.deepEqual(at({ "07": null })("07"), [null, null]);                                   // blank: there for part of the dates
  assert.deepEqual(at({ "13": ["Training", "IYC"] })("13"), [null, null]);                    // after the program
  // a day with another app plan, or another request of theirs, keeps its own chip
  assert.equal(at({ "10": ["Training", "IYC"] }, [req], [plan("9", "EB", "tr", "2027-01-10", "2027-01-10")])("10")[0], "p9");
  const other = { ...mvReq({ id: "wy", city_id: "WY", teacher_id: "EB", start_date: "2027-01-10", end_date: "2027-01-11" }), cities: { name: "Wayanad" } };
  assert.equal(at({ "10": ["Training", "IYC"] }, [req, other])("10")[0], "rwy");
});

test("a planned day taken out of the sheet shows ≠ for main and extra Ishangas; a day that was never planned does not", () => {
  const req = { ...mvReq({ teacher_id: "BS" }), cities: { name: "Mavelikara" } };
  const ie = { program: "IEP/Mal 7days", place: "Mavelikara" };
  const ch = (d, was) => ({ teacher_id: "EB", entry_date: `2027-01-${d}`, was });
  // what the sync saves: only the days that stood for this request before
  assert.deepEqual(plannedBefore([ch("07", ie), ch("08", { program: "Training", place: "IYC" }), ch("09", null), ch("10", { ...ie, place: "Wayanad" })], req, fitFor(req), ML, MV), ["2027-01-07"]);
  const rows = [{ request_id: "mv", teacher_id: "EB", added_at: "2026-12-20T10:00:00+00:00" }];
  const note = (at, teacher_id, ...days) => ({ request_id: "mv", at, changes: { teacher_id, days: days.map((d) => `2027-01-${d}`) } });
  assert.deepEqual([...clearedDays([note("2026-12-21T10:00:00Z", "EB", "08"), note("2026-12-19T10:00:00Z", "EB", "07"), { request_id: "mv", at: "2026-12-21T10:00:00Z", changes: { teacher: "Old", lines: [] } }], rows)], ["mv|EB|2027-01-08"]);   // before they were added, and older notices: nothing
  const see = (sheet, cleared) => {
    const runs = planRuns({ plans: [], sheet, labels: ML, places: MV, cityIds: new Map() });
    const cells = calendarCells({ plans: [], reqs: [req], labels: ML, reqLabel: fitFor, today: "2027-01-01", last: "2027-03-01", spans: extraSpans([req], new Map([["mv", ["EB"]]]), runs, fitFor, { sheet, labels: ML, places: MV, cleared }) });
    const marks = calendarMarks({ cells, labels: ML, reqLabel: fitFor, synced: true, syncDay: "2027-01-01", coveredTo: "2027-01-11", sheet, cityIds: new Map(), places: MV, cleared });
    return (k) => [cells.get(k)?.key ?? null, marks.get(k)?.kind ?? null];
  };
  const sheet = crewSheet(); sheet.delete("EB|2027-01-08"); sheet.delete("BS|2027-01-12");
  const cleared = clearedDays([note("2026-12-21T10:00:00Z", "EB", "08"), note("2026-12-21T10:00:00Z", "BS", "12")], rows);
  const at = see(sheet, cleared);
  assert.deepEqual(at("EB|2027-01-08"), ["rmv", "missing"]);
  assert.deepEqual(at("EB|2027-01-09"), [null, null]);              // never planned
  assert.deepEqual(at("BS|2027-01-12"), ["rmv", "missing"]);        // after the sheet's last filled day, but it was taken away
  assert.deepEqual(see(crewSheet(), cleared)("EB|2027-01-08"), ["rmv", null]);   // put back in the sheet: no mark
});

// ---------- Planning in the app from a sheet card ----------
const PFL = [...ML, { id: "tr", name: "Training", colour: "#FFE59A", kind: "r", program: "", progDays: 0, language: "" }];
const PFP = { ...MV, iyc: { kind: "other", city_id: null } };
const prefill = (sheet, date, teacherId = "BS") => sheetPrefill({ teacherId, date, sheet, labels: PFL, places: PFP, cityName: (id) => ({ MV: "Mavelikara", WY: "Wayanad" })[id] ?? null });

test("prefill: one sheet day gives its label, that day, and the centre when the place is mapped to one", () => {
  const sheet = new Map([["BS|2027-01-10", { program_text: "IEP/Mal 7days", place_text: "Mavelikara" }]]);
  assert.deepEqual(prefill(sheet, "2027-01-10"), { label: "IEP/Mal 7days", start: "2027-01-10", end: "2027-01-10", place: "Mavelikara" });
  assert.equal(prefill(sheet, "2027-01-11"), null);   // nothing in the sheet that day
});

test("prefill: a run of days with the same label and place gives the whole run, from any day in it", () => {
  const sheet = mvSheet();   // 6–12 Jan
  sheet.set("BS|2027-01-13", { program_text: "IEP/Mal 7days", place_text: "Wayanad" });   // same label, another place: not part of the run
  sheet.set("BS|2027-01-05", { program_text: "Training", place_text: "Mavelikara" });     // another label: not part of the run
  sheet.set("EB|2027-01-09", { program_text: "IEP/Mal 7days", place_text: "Mavelikara" }); // another Ishanga
  const p = prefill(sheet, "2027-01-09");
  assert.deepEqual([p.start, p.end], ["2027-01-06", "2027-01-12"]);
  assert.deepEqual([prefill(sheet, "2027-01-09", "EB").start, prefill(sheet, "2027-01-09", "EB").end], ["2027-01-09", "2027-01-09"]);
});

test("prefill: no place, an unmapped place or a place that is not a centre leaves the centre empty; no matching label leaves it empty", () => {
  const sheet = new Map([
    ["BS|2027-01-10", { program_text: "IEP/Mal 7days", place_text: "" }],
    ["BS|2027-01-20", { program_text: "Training", place_text: "IYC" }],
    ["BS|2027-01-25", { program_text: "IEP/Mal 7days", place_text: "Somewhere new" }],
    ["BS|2027-01-28", { program_text: "Book launch", place_text: "Mavelikara" }],
  ]);
  assert.deepEqual(prefill(sheet, "2027-01-10"), { label: "IEP/Mal 7days", start: "2027-01-10", end: "2027-01-10", place: "" });
  assert.equal(prefill(sheet, "2027-01-20").place, "");
  assert.equal(prefill(sheet, "2027-01-25").place, "");
  assert.deepEqual([prefill(sheet, "2027-01-28").label, prefill(sheet, "2027-01-28").place], ["", "Mavelikara"]);
});

test("overlap: a plan over a sheet card is allowed; over another app plan or a request it is found, as before", () => {
  const plans = [plan("p1", "A", "ie", "2027-01-06", "2027-01-12")];
  const cells = calendarCells({ plans, reqs: [rq("r1", "B", "Inner Engineering", "2027-01-20", "2027-01-26", "Awaiting Web Update")], labels: PL, reqLabel: (r) => labelForRequest(r, PL), today: TODAY, last: LAST });
  // the sheet has A and C on 14–16 Jan: it is not part of the cells, so it never blocks
  assert.deepEqual(planOverlaps(cells, "C", "2027-01-14", "2027-01-16"), []);
  assert.deepEqual(planOverlaps(cells, "A", "2027-01-14", "2027-01-16"), []);
  assert.deepEqual(planOverlaps(cells, "A", "2027-01-10", "2027-01-15").map((e) => e.key), ["pp1"]);
  assert.deepEqual(planOverlaps(cells, "A", "2027-01-10", "2027-01-15", "pp1"), []);   // the plan being edited
  assert.deepEqual(planOverlaps(cells, "B", "2027-01-25", "2027-01-27").map((e) => e.key), ["rr1"]);
});

test("chip states: the dashed ring on the dashboard's Planned days, the clock when a request arrived, the solid disc when confirmed, else no icon", () => {
  assert.equal(chipState({ src: "app", req: true, mark: null, circle: null }), "cf");                      // an assigned request
  assert.equal(chipState({ src: "app", confirmed: true, expects: true, mark: null, circle: null }), "cf"); // a Confirmed plan that expects a request
  assert.equal(chipState({ src: "app", confirmed: true, expects: true, mark: "half", circle: null }), "cf"); // confirmed wins over an unassigned match
  assert.equal(chipState({ src: "app", mark: "full", circle: null }), "cf");                                // the matching request is assigned here
  assert.equal(chipState({ src: "sheet", mark: "half", circle: null }), "rr");                              // request received, nobody assigned
  assert.equal(chipState({ src: "app", mark: "neq", circle: null }), "rr");                                 // assigned to another Ishanga (≠ too)
  assert.equal(chipState({ src: "app", expects: true, mark: null, circle: "app" }), "nq");                  // no request yet
  assert.equal(chipState({ src: "sheet", expects: true, mark: null, circle: "sheet" }), "nq");
  assert.equal(chipState({ src: "sheet", expects: true, mark: null, circle: "app" }), null);                // the circle is the other chip's
  assert.equal(chipState({ src: "app", expects: true, mark: null, circle: null }), null);                   // expects one, but in the past or ≠
  assert.equal(chipState({ src: "app", confirmed: true, expects: false, mark: null, circle: null }), null); // e.g. Satsang (Online): no icon
  assert.equal(chipState({ src: "sheet", expects: false, mark: null, circle: null }), null);                // a sheet text that matches no label
});

test("chip states: the dashed-ring chips are exactly the Planned items, and every chip's text colour reads at 4.5:1", () => {
  // every nq chip is an openCircles entry, and every openCircles entry is drawn nq (the dashboard count)
  const cells = calendarCells({ plans: [plan("p1", "A", "ie", "2027-01-06", "2027-01-08"), plan("p2", "B", "ie", "2027-01-06", "2027-01-06", "Confirmed")], reqs: [], labels: PL, reqLabel: (r) => labelForRequest(r, PL), today: TODAY, last: LAST });
  const circ = openCircles({ cells, marks: new Map(), sheetChips: new Map(), labels: PL, onCal: () => true, requests: [], active: ["Submitted"], inApp: () => false, today: TODAY, cityIds: new Map(), cities: {} });
  let nq = 0;
  cells.forEach((x, k) => {
    const lab = PL.find((l) => l.id === x.plan?.label_id);
    if (chipState({ src: "app", req: !!x.req, confirmed: x.status === "Confirmed", expects: expectsRequest(lab, () => false), mark: null, circle: circ.get(k)?.src }) === "nq") nq++;
  });
  assert.ok(circ.size > 0);
  assert.equal(nq, circ.size);
  // The chip text (and its icons, drawn in the same colour) on the programme fill; chips keep that fill in dark mode too.
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  for (const c of ["#D9EAD3", "#FFD6A5", "#E6E6E6", "#FFF59D", "#C9DAF8", "#F4CCCC", "#4CAF50", "#1A4D9E", "#E53935", "#2E7D32", "#7B1FA2", "#FF9800", "#000000", "#FFFFFF", NEUTRAL_CHIP]) {
    assert.ok(contrastRatio(hex(c), hex(chipInk(c))) >= 4.5, `chip text on ${c}: ${chipInk(c)}`);
  }
  assert.equal(chipInk("#D9EAD3"), CHIP_INK);   // pale programme colours keep the page's dark ink
  assert.equal(chipInk("#1A4D9E"), "#FFFFFF");
  assert.equal(chipInk("not a colour"), CHIP_INK);
});

// ---------- The calendar's Filter (state filter) and the sync History ----------

// The calendar page's cell model, as page.tsx builds it: chipState per cell, then the keys it answers to.
function filterModel({ plans = [], reqs = [], sheet = [] }) {
  const active = ACTIVE.filter(Boolean);
  const live = reqs.filter((r) => active.includes(r.status));
  const reqLabel = (r) => labelForRequest(r, PL);
  const cells = calendarCells({ plans, reqs: live, labels: PL, reqLabel, today: TODAY, last: LAST });
  const sh = new Map(sheet.map(([t, d, program_text, place_text]) => [`${t}|${d}`, { program_text, place_text }]));
  const places = { pandalam: { kind: "centre", city_id: "P" } };
  const cityIds = new Map([["pandalam", "P"]]);
  const marks = calendarMarks({ cells, labels: PL, reqLabel, synced: true, syncDay: TODAY, coveredTo: LAST, sheet: sh, cityIds, places });
  const chips = new Map();
  sh.forEach((e, k) => { const c = sheetChip(e, PL, places, { P: { name: "Pandalam" } }); if (c) chips.set(k, c); });
  const matched = requestMatches({ plans, sheet: sh, labels: PL, places, cityIds, reqs: live, reqLabel, from: TODAY, to: LAST, active: ACTIVE });
  const circles = openCircles({ cells, marks, sheetChips: chips, labels: PL, onCal: () => true, requests: live, active, inApp: () => false, today: TODAY, cityIds, cities: { P: { name: "Pandalam" } }, matched });
  const list = [];
  const keys = new Set([...cells.keys(), ...chips.keys()]);
  for (const k of keys) {
    const tid = k.slice(0, k.indexOf("|")), x = cells.get(k), sc = chips.get(k), mk = marks.get(k);
    const v = cellView(!!x, mk, !!sc);
    if (v === "none") continue;
    const mm = matchMark(matched.get(k), tid), circ = circles.get(k)?.src;
    const lab = x?.plan?.label_id ? PL.find((l) => l.id === x.plan.label_id) : undefined;
    const state = x ? chipState({ src: "app", req: !!x.req, confirmed: x.status === "Confirmed", expects: expectsRequest(lab, () => false), mark: mm, circle: circ })
      : chipState({ src: "sheet", expects: sc.matched && expectsRequest(sc, () => false), mark: mm, circle: circ });
    list.push({ teacher_id: tid, date: k.slice(k.indexOf("|") + 1), label: x ? x.label : sc.label, place: x ? x.place : sc.place, keys: cellFilterKeys({ state, differs: !!mk, appOnly: !!x && v === "missing" }) });
  }
  return { list, circles };
}

test("filter: ?show= parses known words in order; a cell stays when it matches ANY selected filter; none selected keeps all", () => {
  assert.deepEqual(parseShow("differs, norequest,bogus,differs"), ["norequest", "differs"]);
  assert.deepEqual(parseShow(""), []);
  assert.deepEqual(parseShow(null), []);
  assert.deepEqual(CHIP_FILTERS.map((f) => f.k), ["unassigned", "norequest", "received", "confirmed", "differs", "apponly"]);
  assert.deepEqual(cellFilterKeys({ state: "nq", differs: true, appOnly: true }), ["norequest", "differs", "apponly"]);
  assert.deepEqual(cellFilterKeys({ state: null, differs: false, appOnly: false }), []);
  assert.equal(matchesAny(["norequest"], []), true);                         // nothing selected: everything shows
  assert.equal(matchesAny([], []), true);
  assert.equal(matchesAny(["norequest"], ["confirmed", "norequest"]), true);  // any of them
  assert.equal(matchesAny(["confirmed", "differs"], ["differs"]), true);
  assert.equal(matchesAny(["confirmed"], ["norequest", "differs"]), false);
  assert.equal(matchesAny([], ["norequest"]), false);                        // a chip with no icon is hidden by any state filter
});

test("filter: the 'No request yet' count is the dashboard's Planned number (plannedItems over openCircles), counted as items", () => {
  const scene = {
    plans: [plan("p1", "A", "ie", "2027-01-06", "2027-01-12"), plan("p2", "B", "ie", "2027-01-20", "2027-01-26", "Confirmed"), plan("p3", "D", "sat", "2027-02-01", "2027-02-01")],
    sheet: [...week("C", 6, 7), ...week("E", 13, 3)],
  };
  const { list, circles } = filterModel(scene);
  const n = filterCounts(list, circles);
  assert.equal(n.norequest, planned({ ...scene, synced: true }).length);   // the dashboard's own count, same scene
  // The two sheet runs (C, 7 days; E, 3 days). The app plans of A and D are not in the synced sheet: they are ≠ and app only, no ○ (as before).
  assert.equal(n.norequest, 2);
  // every nq cell is counted once per run: a 7-day run is one item, as the dashboard counts it
  const nqCells = list.filter((c) => c.keys.includes("norequest"));
  assert.equal(nqCells.length, 10);
  assert.equal(n.confirmed, 1);   // p2: a Confirmed request-program plan, 7 days, one item
  assert.equal(n.differs, 3);     // A, B and D: app plans the sheet does not have
  assert.equal(n.apponly, 3);
  // counts only what is in view: dropping Ishanga C drops its item
  const noC = list.filter((c) => c.teacher_id !== "C");
  assert.equal(filterCounts(noC, circles).norequest, 1);
});

test("filter: received, differs and app-only counts are runs of the same label and place; a gap starts a new one", () => {
  const cells = [
    { teacher_id: "A", date: "2027-01-06", label: "IE", place: "P", keys: ["received", "differs"] },
    { teacher_id: "A", date: "2027-01-07", label: "IE", place: "P", keys: ["received", "differs"] },
    { teacher_id: "A", date: "2027-01-09", label: "IE", place: "P", keys: ["received"] },             // a gap: a second run
    { teacher_id: "B", date: "2027-01-07", label: "IE", place: "P", keys: ["apponly", "differs"] },
    { teacher_id: "B", date: "2027-01-08", label: "IE", place: "Q", keys: ["apponly", "differs"] },   // another place: a second run
  ];
  assert.deepEqual(filterCounts(cells, new Map()), { unassigned: 0, norequest: 0, received: 2, confirmed: 0, differs: 3, apponly: 2 });
});

test("history: day changes become ranges per Ishanga with the review's words, added / changed / removed, capped", () => {
  const ch = (t, d, was, now) => ({ teacher_id: t, entry_date: d, was, now });
  const e = (program, place) => ({ program, place });
  const names = { A: "Anup", B: "Bhadra" };
  const changes = [
    ...[6, 7, 8].map((d) => ch("A", `2027-01-0${d}`, null, e("IEP/Mal 7days", "Pandalam"))),
    ch("A", "2027-01-10", null, e("IEP/Mal 7days", "Pandalam")),                                  // a gap: a new range
    ...[12, 13].map((d) => ch("B", `2027-01-${d}`, e("IEP/Mal 7days", "Mavelikara"), e("IEP/Mal 7days", "Pandalam"))),
    ch("B", "2027-01-20", e("Training", "IYC"), null),
  ];
  const { items, truncated } = historyChanges(changes, (id) => names[id], ctx);
  assert.equal(truncated, false);
  assert.deepEqual(items.map((x) => [x.ishanga_name, x.kind, x.date_from, x.date_to]), [
    ["Anup", "added", "2027-01-06", "2027-01-08"], ["Anup", "added", "2027-01-10", "2027-01-10"],
    ["Bhadra", "changed", "2027-01-12", "2027-01-13"], ["Bhadra", "removed", "2027-01-20", "2027-01-20"],
  ]);
  // places by placeText (the centre's short name), labels by their own names
  assert.equal(items[0].place, "Pandalam");
  assert.equal(historyWords(items[0]), "Added: IEP/Mal 7days, Pandalam, 6–8 Jan");
  assert.equal(historyWords(items[2]), "Changed: place Mavelikara to Pandalam (IEP/Mal 7days), 12–13 Jan");
  assert.equal(historyWords(items[3]), "Removed: Training, IYC, 20 Jan");
  assert.equal(historyWords({ ...items[2], from_label: "Training", from_place: "Pandalam" }), "Changed: Training to IEP/Mal 7days, Pandalam, 12–13 Jan");
  // the summary and its one line
  const s = historySummary(changes, items, truncated, [{ title: "Inner Engineering · Pandalam", teacher: "Anup" }]);
  assert.deepEqual({ ...s, requests: undefined }, { ishangas_changed: 2, added: 2, changed: 1, removed: 1, requests_affected: 1, requests: undefined });
  assert.equal(historyLine(s), "2 Ishangas changed · 2 plans added · 1 changed · 1 removed");
  assert.equal(historyLine({ ishangas_changed: 3, added: 7, changed: 0, removed: 2 }), "3 Ishangas changed · 7 plans added · 2 removed");
  assert.equal(historyLine({ ishangas_changed: 1, added: 0, changed: 0, removed: 1 }), "1 Ishanga changed · 1 plan removed");
  assert.equal(historyLine(historySummary([], [], false, [])), "No changes");
  assert.equal(historyLine(null), "No changes");
  // more than the cap: only the first ones are kept, and the run says so
  const lots = Array.from({ length: 40 }, (_, i) => ch("A", new Date(Date.UTC(2027, 0, 1 + i * 2)).toISOString().slice(0, 10), null, e("Training", "IYC")));
  const capped = historyChanges(lots, () => "Anup", ctx, 25);
  assert.equal(capped.items.length, 25);
  assert.equal(capped.truncated, true);
  assert.equal(historySummary(lots, capped.items, true, []).truncated, true);
  assert.equal(historyChanges(lots, () => "Anup", ctx).items.length, 40);   // the real cap is 500
  assert.equal(HISTORY_CAP, 500);
});

test("history: day headers, and a missing table (SQL 175 not run) is told apart from other errors", () => {
  assert.equal(historyDay("2026-12-22", "2026-12-22"), "Today");
  assert.equal(historyDay("2026-12-21", "2026-12-22"), "Yesterday");
  assert.equal(historyDay("2026-12-20", "2026-12-22"), "20 Dec");
  assert.equal(historyDay("2027-01-01", "2027-01-02"), "Yesterday");
  assert.equal(historyDay("2026-12-31", "2027-01-02"), "31 Dec 2026");
  assert.equal(historyMissing({ code: "42P01", message: "relation \"ishanga_sync_history\" does not exist" }), true);
  assert.equal(historyMissing({ code: "PGRST205", message: "Could not find the table 'public.ishanga_sync_history' in the schema cache" }), true);
  assert.equal(historyMissing({ message: "Could not find the table 'public.ishanga_sync_history' in the schema cache" }), true);
  assert.equal(historyMissing({ code: "42501", message: "new row violates row-level security policy" }), false);
  assert.equal(historyMissing(null), false);
});

// ---------- Sync now from the calendar ----------

test("sync from the calendar: ?run=1 is taken off the address, and the guard lets exactly one sync start", () => {
  const f = takeRunFlag("?run=1&back=%2Fscheduling%2Fishangas%3Ftype%3DAll%26show%3Dnorequest%26at%3D2027-01-06");
  assert.equal(f.run, true);
  assert.equal(f.back, "/scheduling/ishangas?type=All&show=norequest&at=2027-01-06");
  assert.ok(!f.search.includes("run="));                       // what replaceState writes: a refresh does not start another sync
  assert.ok(f.search.startsWith("?back="));
  assert.deepEqual(takeRunFlag("run=1"), { run: true, back: null, search: "" });
  assert.equal(takeRunFlag("?back=%2Fscheduling").run, false);
  assert.equal(takeRunFlag("?run=0").run, false);
  // the page reads the flag once: after replaceState the same address no longer asks for a run
  assert.equal(takeRunFlag(f.search).run, false);
  // two starts while one runs: only the first goes; after it finishes the next may start
  const g = runGuard();
  let started = 0;
  const start = () => { if (g.start()) started++; };
  start(); start(); start();
  assert.equal(started, 1);
  assert.equal(g.running(), true);
  g.finish();
  start();
  assert.equal(started, 2);
});

test("sync from the calendar: the back path must be a same-site path under /scheduling, anything else is the plain calendar", () => {
  assert.equal(safeBack("/scheduling/ishangas?type=All&show=norequest,differs&at=2027-01-06"), "/scheduling/ishangas?type=All&show=norequest,differs&at=2027-01-06");
  assert.equal(safeBack("/scheduling"), "/scheduling");
  for (const bad of ["https://evil.example/scheduling", "//evil.example/scheduling", "/\\evil.example", "javascript:alert(1)", "/schedulingx", "/admin", "", null, undefined, "/scheduling\n/x", " /scheduling/../x y"]) {
    assert.equal(safeBack(bad), CALENDAR_PATH, String(bad));
  }
  assert.equal(CALENDAR_PATH, "/scheduling/ishangas");
});

test("sync from the calendar: the button is only for scheduling and admin (the API's own check)", () => {
  assert.equal(canSyncRoles(["scheduling"]), true);
  assert.equal(canSyncRoles(["admin"]), true);
  assert.equal(canSyncRoles(new Set(["web_update", "admin"])), true);
  assert.equal(canSyncRoles(["hatha_scheduling"]), false);
  assert.equal(canSyncRoles(["web_update"]), false);
  assert.equal(canSyncRoles([]), false);
  assert.equal(canSyncRoles(null), false);
});

test("sync from the calendar: the header says the data is old after more than 2 days, or that no sync has run", () => {
  const now = Date.parse("2027-01-10T12:00:00Z");
  const fmt = () => "10 Jan, 9:00 am";
  const ago = (h) => new Date(now - h * 3600e3).toISOString();
  assert.deepEqual(syncStatus(ago(3), now, fmt), { text: "Sheet synced 10 Jan, 9:00 am", stale: false });
  assert.deepEqual(syncStatus(ago(47), now, fmt), { text: "Sheet synced 10 Jan, 9:00 am", stale: false });   // 1 day
  assert.deepEqual(syncStatus(ago(71), now, fmt), { text: "Sheet synced 10 Jan, 9:00 am", stale: false });   // 2 days: not yet
  assert.deepEqual(syncStatus(ago(72), now, fmt), { text: "Last synced 3 days ago", stale: true });           // over 2 days
  assert.deepEqual(syncStatus(ago(24 * 9), now, fmt), { text: "Last synced 9 days ago", stale: true });
  assert.deepEqual(syncStatus(null, now, fmt), { text: "Not synced yet", stale: true });
  assert.equal(SYNC_STALE_DAYS, 2);
});

// ---------- History view: the row's time, the change lines' parts, and the en-dash date range ----------
test("History rows: lower-case time, day-first ranges with a spaced en dash, and each change line in parts", () => {
  assert.equal(clockTime(16, 31), "4:31 pm");
  assert.equal(clockTime(0, 5), "12:05 am");
  assert.equal(clockTime(12, 0), "12:00 pm");
  assert.equal(clockTime(9, 7), "9:07 am");
  assert.equal(historyRange("2027-01-27", "2027-02-02"), "27 Jan – 2 Feb");
  assert.equal(historyRange("2027-01-06", "2027-01-08"), "6 – 8 Jan");
  assert.equal(historyRange("2027-01-14", "2027-01-14"), "14 Jan");
  assert.equal(historyRange("2026-12-30", "2027-01-02"), "30 Dec 2026 – 2 Jan 2027");
  const base = { ishanga_id: "t1", ishanga_name: "Eshwar", label: "IEP/Mal 7days", place: "Wayanad", from_label: "", from_place: "", date_from: "2027-01-27", date_to: "2027-02-02" };
  assert.deepEqual(historyRow({ ...base, kind: "added" }), { kind: "added", what: "IEP/Mal 7days", detail: "Wayanad", range: "27 Jan – 2 Feb" });
  assert.deepEqual(historyRow({ ...base, kind: "removed", place: "" }), { kind: "removed", what: "IEP/Mal 7days", detail: "", range: "27 Jan – 2 Feb" });
  assert.equal(historyRow({ ...base, kind: "changed", from_label: "IEP/Mal 7days", from_place: "Kannur" }).detail, "Place: Kannur → Wayanad");
  assert.equal(historyRow({ ...base, kind: "changed", from_label: "IEP/Mal 7days", from_place: "Kannur" }).what, "IEP/Mal 7days");
  const lab = historyRow({ ...base, kind: "changed", from_label: "Training", from_place: "Wayanad" });
  assert.deepEqual([lab.what, lab.detail], ["Training → IEP/Mal 7days", "Wayanad"]);
  const both = historyRow({ ...base, kind: "changed", from_label: "Training", from_place: "IYC" });
  assert.deepEqual([both.what, both.detail], ["Training · IYC → IEP/Mal 7days", "Wayanad"]);
  assert.equal(historyRow({ ...base, kind: "added", label: "" }).what, "Blank");
});

// ---------- Chips as a grid: [pencil] [name and place] [≠ and state icon], side columns from what the chip shows ----------
test("chip grid: side columns from the icons shown, the same on both sides, and sheets.css sets them for each", () => {
  const c = (pen, neq, state) => chipCols({ pen, neq, state });
  assert.equal(c(false, false, false), 0);    // no icon
  assert.equal(c(false, false, true), 20);    // state icon only
  assert.equal(c(false, true, false), 20);    // ≠ only
  assert.equal(c(false, true, true), 38);     // ≠ and the state icon
  assert.equal(c(true, false, false), 16);    // pencil only
  assert.equal(c(true, false, true), 20);     // pencil and the state icon: the larger, both sides
  assert.equal(c(true, true, true), 38);      // pencil, ≠ and the state icon
  const css = readFileSync(new URL("../app/scheduling/sheets.css", import.meta.url), "utf8");
  for (const n of CHIP_COLS) assert.match(css, new RegExp(`\\.sch \\.igt \\.ch\\.cw${n}\\{--chip-left:${n}px;--chip-right:${n}px\\}`));
  assert.match(css, /grid-template-columns:var\(--chip-left,0px\) minmax\(0,1fr\) var\(--chip-right,0px\)/);
  assert.match(css, /\.sch \.igt \.ch>\.chp\{grid-column:1;grid-row:1;align-self:start/);
  assert.match(css, /\.sch \.igt \.ch>\.chm\{grid-column:2;grid-row:1;min-width:0/);
  assert.match(css, /\.sch \.igt \.ch>\.chig\{grid-column:3;grid-row:1;align-self:start;display:flex;flex-direction:row;align-items:flex-start;justify-content:flex-end;gap:3px/);
  // no icon is placed on top of the chip any more
  assert.doesNotMatch(css, /\.ch>\.chig\{position:absolute|\.ch>\.chp\{position:absolute|\.chn>\.igneqi|\.ch\.cp\d+|\.ch\.dt\b/);
  // the columns hold 52px of text with both icons (36px on phones)
  assert.match(css, /\.sch \.igt td\.c\{min-width:calc\(52px \+ 2 \* 38px \+ 2 \* 6px \+ 9px\)\}/);
  assert.match(css, /@media\(max-width:719px\)\{\.sch \.igt td\.c\{min-width:calc\(36px \+ 2 \* 38px \+ 2 \* 4px \+ 9px\)\}\}/);
  // the desktop button size rule leaves the ≠ alone (it made the ≠ 28×36px and pushed it into the name)
  const sched = readFileSync(new URL("../app/scheduling/scheduling.css", import.meta.url), "utf8");
  assert.match(sched, /\.sch\.sch button:not\(\.sm\)[^{]*:not\(\.igneqi\)[^{]*\{min-height:36px/);
  // markup: the pencil, the text in the middle, then the ≠ and the state icon; the ≠ is drawn, not a font character
  const page = readFileSync(new URL("../app/scheduling/ishangas/page.tsx", import.meta.url), "utf8");
  assert.match(page, /<span className="chig">\{appSym\}\{stateIcon\(look\)\}<\/span>/);
  assert.match(page, /<span className="chig">\{sheetSym\}\{stateIcon\(shLook\)\}<\/span>/);
  assert.match(page, /<span className="chm">\{first\(x\.label\)\}/);
  assert.doesNotMatch(page, />≠<\/button>|>≠<\/b>/);
  const ic = readFileSync(new URL("../app/scheduling/ishangas/StateIcon.tsx", import.meta.url), "utf8");
  assert.match(ic, /export function NeqIcon\(\)[\s\S]*viewBox="0 0 12 12" width="12" height="12"[\s\S]*strokeWidth="1\.4"[\s\S]*opacity="0\.8"/);
});

// ---------- Request-state icons: one shared component everywhere (chips, Key, Filter) ----------
test("state icons: one inline-SVG component with the dashed ring, clock and solid disc, used by the chips, the Key and the Filter", () => {
  const ic = readFileSync(new URL("../app/scheduling/ishangas/StateIcon.tsx", import.meta.url), "utf8");
  assert.match(ic, /viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"/);
  assert.match(ic, /<circle cx="8" cy="8" r="6\.2" fill="none" stroke="currentColor" strokeWidth="1\.1" strokeDasharray="1\.6 2\.1" strokeLinecap="round" opacity="0\.8" \/>/);
  assert.match(ic, /<circle cx="8" cy="8" r="6\.3" fill="none" stroke="currentColor" strokeWidth="1\.4" \/>/);   // the clock
  assert.match(ic, /d="M8 4\.6V8l2\.2 1\.4"[^>]*strokeWidth="1\.4" strokeLinecap="round" strokeLinejoin="round"/);
  assert.doesNotMatch(ic, /M4\.5 2h7/);                                       // no hourglass left
  assert.match(ic, /<circle cx="8" cy="8" r="7" fill="currentColor" \/>/);
  assert.match(ic, /d="M4\.8 8\.2l2\.3 2\.3 4\.2-4\.6"[^>]*stroke: "var\(--chip-bg/);
  assert.match(ic, /nq: "No request yet", rr: "Request received, not confirmed", cf: "Confirmed"/);
  assert.doesNotMatch(ic, /https?:|<img|<use/);                               // drawn inline, nothing fetched
  const page = readFileSync(new URL("../app/scheduling/ishangas/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /STATE_ICON|const tabler/);                         // the old Tabler state icons are gone
  for (const s of ["nq", "rr", "cf"]) assert.match(page, new RegExp(`<i className="igki" aria-hidden="true"><StateIcon s="${s}" /></i>`));   // the Key
  assert.match(readFileSync(new URL("../app/scheduling/CalendarFilter.tsx", import.meta.url), "utf8"), /f\.k === "norequest" \? <StateIcon s="nq" \/> : f\.k === "received" \? <StateIcon s="rr" \/> : f\.k === "confirmed" \? <StateIcon s="cf" \/>/);   // the Filter
  assert.match(page, /aria-label=\{STATE_TITLE\[s\]\} title=\{STATE_TITLE\[s\]\}><StateIcon s=\{s\} \/>/);   // the chips keep their words
  const css = readFileSync(new URL("../app/scheduling/sheets.css", import.meta.url), "utf8");
  assert.match(css, /\.sch \.igt \.ch\{--chip-bg:var\(--c\)\}/);                // the tick is cut out in the chip's own fill
});

// ---------- Where a plan can be started: a soft patch on hover and focus, no "+" ----------
test("add-plan patch: no '+' left; an empty cell is the button, a cell with chips has a patch button in its free space", () => {
  const page = readFileSync(new URL("../app/scheduling/ishangas/page.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../app/scheduling/sheets.css", import.meta.url), "utf8");
  const sched = readFileSync(new URL("../app/scheduling/scheduling.css", import.meta.url), "utf8");
  assert.doesNotMatch(page + css, /igplus|M6 1\.5v9M1\.5 6h9/);                       // the "+" icon, its box and its CSS are gone
  assert.match(page, /className="igpatch" aria-label=\{`Add a plan on \$\{p\.name\}, \$\{short\(d\)\}`\}/);
  assert.match(page, /!filled && okFor\(p\) \? `Add a plan on \$\{p\.name\}, \$\{short\(d\)\}`/);   // the empty cell's own label
  assert.match(page, /<span className="igpatch" aria-hidden="true" \/>/);
  assert.match(page, /td\.dataset\.room = r\.bottom - low >= 10 \? "1" : ""/);         // under 10px free: nothing
  // the recipe: 7% tint, 8px radius, 3px in from the edges, a soft inner shadow, fades in over 120ms, nothing at rest
  assert.match(css, /\.sch \.igt \.igpatch\{all:unset;box-sizing:border-box;position:absolute;inset:3px;display:block;border-radius:8px;\s*background:color-mix\(in srgb,var\(--ac\) 7%,transparent\);\s*box-shadow:inset 0 0 0 1px color-mix\(in srgb,var\(--ac\) 14%,transparent\),inset 0 1px 6px color-mix\(in srgb,var\(--ac\) 10%,transparent\);\s*opacity:0;transition:opacity 120ms ease/);
  assert.match(css, /@media\(hover:hover\)\{\s*\.sch \.igt td\.cp:not\(\.igfl\):hover \.igpatch,\.sch \.igt td\.igfl\[data-room="1"\] \.igpatch:hover\{opacity:1\}/);   // hover only where hover exists
  assert.match(css, /@media\(hover:none\)\{[^}]*:active \.igpatch[^}]*transition:opacity 150ms/);   // a tap: a brief pressed tint
  assert.match(css, /\.igpatch:focus-visible\{opacity:1;outline:2px solid var\(--ac\)/);
  assert.match(sched, /:not\(\.igpatch\)\{min-height:36px/);                          // the desktop button size rule leaves it alone
});

test("day tint: painted once on the row with --row-tint; cells transparent; sticky date cell uses the same variable", () => {
  const css = readFileSync(new URL("../app/scheduling/sheets.css", import.meta.url), "utf8");
  // only rows set the tint variable
  assert.match(css, /\.sch \.igt tr\.we\{--row-tint:/);
  assert.match(css, /\.sch \.igt tr\.today\{--row-tint:/);
  for (const m of css.matchAll(/([^{}]+)\{[^}]*--row-tint:/g)) assert.match(m[1].trim(), /\btr(\.\w+)?$/, `--row-tint set outside a row: ${m[1]}`);
  assert.match(css, /\.sch \.igt tbody tr:not\(\.mrow\)\{background:var\(--row-tint\)\}/);
  assert.match(css, /\.sch \.igt tbody tr:not\(\.mrow\) td\.c:not\(\.jmp\)\{background:transparent\}/);
  assert.match(css, /\.sch \.igt tbody tr:not\(\.mrow\) \.dc\{background:var\(--row-tint\)\}/);
  // no tint painted on empty cells only, and no separate date-cell colour for weekend/today
  assert.doesNotMatch(css, /tr\.(we|today) td\.free\{background/);
  assert.doesNotMatch(css, /tr\.(we|today) \.dc\{[^}]*background/);
  assert.doesNotMatch(css, /\.igt[^{}]*td\.(has|free|igfl|igsh|cp)[^{}]*\{[^}]*background(-color)?:/);
});
