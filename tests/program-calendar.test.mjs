// The Program calendar and app edits on the Ishanga calendar (sql/202): travel days, one block per program, what a save writes, the sync, the notes.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  blockFilterKeys, blockPeople, buildBlocks, unassignedBlocks, calendarCells, calendarMarks, diffEntries, groupHistory, historyWordsOf, isProgramBlock, isTravelDay, matchesRequest, movedDays, personNotes, planOverlaps,
  removePayload, savePayload, sheetRuns, showsVolunteers, travelDays, volunteerBody, travelMap,
} from "../lib/ishangaSheet.ts";
import { ACTIVE_STATUSES, labelForRequest } from "../lib/scheduling.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const SAT = { id: "sat", name: "Satsang", colour: "#fff", kind: "c", program: "Monthly Satsang", progDays: 0, language: "", travelDays: 1, allowVolunteers: false };
const IE = { id: "ie", name: "IEP/Mal 7days", colour: "#fff", kind: "c", program: "Inner Engineering", progDays: 7, language: "Malayalam", travelDays: 1, allowVolunteers: true };
const labels = [SAT, IE];
const cities = { k: { name: "Kozhikode", short_name: null }, m: { name: "Mavelikara", short_name: "Mvk" }, n: { name: "Kochi", short_name: null } };
const ctx = { labels, cities, places: { kozhikode: { kind: "centre", city_id: "k" }, mavelikara: { kind: "centre", city_id: "m" } }, cityIds: new Map(Object.entries(cities).map(([id, c]) => [c.name.toLowerCase(), id])) };
const days = (tid, a, n, p = "Satsang", pl = "Kozhikode", o = {}) => Array.from({ length: n }, (_, i) => ({ teacher_id: tid, entry_date: `2027-01-${String(a + i).padStart(2, "0")}`, program_text: p, place_text: pl, ...o }));
const req = (o) => ({ id: "r1", program_name: "Monthly Satsang", status: "Web updated", start_date: "2027-01-10", end_date: "2027-01-10", language: null, teacher_id: "a", city_id: "k", place: null, created_at: null, cities: { name: "Kozhikode" }, ...o });
const ieReq = (o) => req({ id: "r2", program_name: "Inner Engineering", language: "Malayalam", start_date: "2027-01-13", end_date: "2027-01-19", ...o });
const reqLabel = (r) => labelForRequest(r, labels);
const build = (o) => buildBlocks({ ...ctx, plans: [], rows: [], reqs: [], reqLabel, active: ACTIVE_STATUSES, ...o });
const map = (rows) => new Map(rows.map((r) => [`${r.teacher_id}|${r.entry_date}`, r]));
const form = (b, o = {}) => ({ labelId: b.labelId, label: b.label, title: b.labelId ? "" : b.label, place: b.place, organisation: b.organisation, start: b.start, end: b.end, status: b.status, people: blockPeople(b), volunteers: null, ...o });
const fits = (rows, r, n) => sheetRuns(rows, labels, ctx.places).some((run) => matchesRequest(run, r, reqLabel(r), n));

// ---------- the sync ----------
test("sync: a day edited or removed in the app is not overwritten or deleted, only listed as kept; others sync as before", () => {
  const D = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"];
  const e = (i, p, o) => ({ teacher_id: "a", entry_date: D[i], program_text: p, place_text: "", ...o });
  const r = diffEntries([e(0, "Mine", { edited_in_app: true }), e(1, "", { edited_in_app: true }), e(2, "Mine", { edited_in_app: true }), e(3, "Old")], [e(0, "Sheet"), e(1, "Sheet"), e(3, "New")], D, ["a"]);
  assert.deepEqual(r.upserts.map((x) => x.entry_date), [D[3]]);
  assert.deepEqual(r.deletes, []);
  assert.deepEqual(r.changes.map((x) => [x.entry_date, x.was.program, x.now.program]), [[D[3], "Old", "New"]]);
  assert.deepEqual(r.kept.map((x) => [x.entry_date, x.app?.program ?? null, x.sheet?.program ?? null]), [[D[0], "Mine", "Sheet"], [D[1], null, "Sheet"], [D[2], "Mine", null]]);
  assert.deepEqual(diffEntries([e(0, "Same", { edited_in_app: true })], [e(0, "Same")], D, ["a"]).kept, []);
});
test("sync: after Use the sheet again a blank day is filled as new, and a day blank on both sides is nothing", () => {
  const e = (p) => ({ teacher_id: "a", entry_date: "2027-01-04", program_text: p, place_text: "", edited_in_app: false });
  const r = diffEntries([e("")], [e("Sheet")], ["2027-01-04"], ["a"]);
  assert.equal(r.changes[0].was, null); assert.equal(r.upserts.length, 1);
  assert.deepEqual(diffEntries([e("")], [], ["2027-01-04"], ["a"]), { upserts: [], deletes: [], changes: [], kept: [] });
});
test("sync route: falls back before sql/202, writes no mark away and never deletes an edited day", () => {
  const s = src("app/api/ishanga-calendar/sync/route.ts");
  assert.match(s, /marked \? \{ edited_in_app: false \} : \{\}/); assert.match(s, /marked \? q\.eq\("edited_in_app", false\) : q/); assert.match(s, /kept: diff\.kept/);
  assert.match(src("app/scheduling/settings/ishanga-sync/page.tsx"), /window\.confirm\(`Use the sheet again for/);   // asks first, as in the edit sheet
});

// ---------- travel days ----------
test("a 1-day satsang request matches a 3-day sheet run; the days around it are travel days", () => {
  assert.ok(fits(days("a", 9, 3), req(), 1));
  assert.deepEqual(travelDays({ start: "2027-01-09", end: "2027-01-11" }, req(), 1), { before: ["2027-01-09"], after: ["2027-01-11"] });
});
test("a run a day too long matches only when the label allows 2; one that does not cover the dates never does", () => {
  assert.equal(fits(days("a", 8, 4), req(), 1), false); assert.ok(fits(days("a", 8, 4), req(), 2));
  assert.equal(fits(days("a", 11, 1), req(), 5), false);
  assert.equal(fits(days("a", 9, 3, "Satsang", "Mavelikara"), req(), 1), false);
});
test("the same for Inner Engineering", () => {
  const ie = (a, n) => days("a", a, n, "IEP/Mal 7days");
  assert.ok(fits(ie(12, 9), ieReq(), 1)); assert.ok(fits(ie(13, 7), ieReq(), 0));
  assert.equal(fits(ie(11, 9), ieReq(), 1), false); assert.ok(fits(ie(11, 9), ieReq(), 2));
  assert.equal(fits(ie(14, 7), ieReq(), 1), false);
});
test("travel days: only for someone on the request or when nobody is yet; another request's own day is not one", () => {
  const tm = (reqs) => [...travelMap({ runs: sheetRuns(days("a", 9, 3), labels, ctx.places), reqs, reqLabel }).keys()];
  assert.deepEqual(tm([req()]), ["a|2027-01-09", "a|2027-01-11"]);
  assert.equal(tm([req({ teacher_id: null })]).length, 2);
  assert.deepEqual(tm([req({ teacher_id: "b" })]), []);
  assert.deepEqual(tm([req(), req({ id: "r9", start_date: "2027-01-11", end_date: "2027-01-11" })]).filter((k) => k.endsWith("-10") || k.endsWith("-11")), []);
});
test("travel days never raise a conflict or a difference", () => {
  const plans = [{ id: "p1", teacher_id: "a", label_id: "sat", start_date: "2027-01-09", end_date: "2027-01-11", place: "Kozhikode", status: "Planned" }];
  const cells = calendarCells({ plans, reqs: [req()], labels, reqLabel, today: "2027-01-01", last: "2027-01-31" });
  assert.deepEqual(planOverlaps(cells, "a", "2027-01-11", "2027-01-12"), []);
  assert.equal(planOverlaps(cells, "a", "2027-01-10", "2027-01-10").length, 1);
  const marks = calendarMarks({ cells, labels, reqLabel, synced: true, syncDay: "2027-01-01", coveredTo: "2027-01-31", sheet: map(days("a", 9, 3)), cityIds: ctx.cityIds, places: ctx.places });
  assert.equal(marks.size, 0);
});
test("a day the app left blank is not marked as missing from the sheet under a new plan", () => {
  const cells = calendarCells({ plans: [{ id: "p1", teacher_id: "a", label_id: "sat", start_date: "2027-01-04", end_date: null, place: "Kochi", status: "Planned" }], reqs: [], labels, reqLabel, today: "2027-01-01", last: "2027-01-31" });
  const o = { cells, labels, reqLabel, synced: true, syncDay: "2027-01-01", coveredTo: "2027-01-31", sheet: map(days("a", 4, 1, "", "")), cityIds: ctx.cityIds, places: ctx.places };
  assert.equal(calendarMarks(o).size, 1); assert.equal(calendarMarks({ ...o, edited: new Set(["a|2027-01-04"]) }).size, 0);
});

// ---------- one block per program ----------
test("blocks: same label, place and overlapping days are one program; no place, or no day together, are not", () => {
  const b = build({ rows: [...days("a", 4, 7, "IEP/Mal 7days"), ...days("b", 6, 2, "IEP/Mal 7days"), ...days("c", 11, 2, "IEP/Mal 7days"), ...days("a", 20, 1, "Break", ""), ...days("b", 20, 1, "Break", "")] });
  assert.deepEqual(b.map((x) => [x.label, x.start, x.end, blockPeople(x).join("")]), [["IEP/Mal 7days", "2027-01-04", "2027-01-10", "ab"], ["IEP/Mal 7days", "2027-01-11", "2027-01-12", "c"], ["Break", "2027-01-20", "2027-01-20", "a"], ["Break", "2027-01-20", "2027-01-20", "b"]]);
});
test("blocks: a request takes in its own run with travel days, and leaves one that is too long beside it", () => {
  const [b, ...more] = build({ rows: days("a", 9, 3), reqs: [req()] });
  assert.equal(more.length, 0); assert.equal(b.src, "request"); assert.deepEqual([b.start, b.end], ["2027-01-10", "2027-01-10"]);
  assert.ok(isTravelDay(b, "2027-01-09") && isTravelDay(b, "2027-01-11") && !isTravelDay(b, "2027-01-10"));
  assert.deepEqual(build({ rows: days("a", 8, 4), reqs: [req()] }).map((x) => x.src).sort(), ["request", "sheet"]);
});
test("blocks: a program with volunteers only is there; its organisation and volunteers come from its record", () => {
  const programs = [{ id: "g", label_id: "ie", title: "", start_date: "2027-01-05", end_date: "2027-01-06", place: "Kochi", organisation: "NSS", status: "Planned", request_id: null }];
  const [b] = build({ programs, volunteers: [{ program_id: "g", volunteer_id: "v" }] });
  assert.deepEqual([b.members.length, b.volunteers, b.organisation, b.place], [0, ["v"], "NSS", "Kochi"]);
  assert.deepEqual(build({ programs }), []);
  // a plan that no longer agrees with its record (moved on the Satsang calendar) stands alone
  const plan = { id: "p", teacher_id: "a", label_id: "ie", start_date: "2027-01-05", end_date: null, place: "Mavelikara", status: "Planned", program_id: "g" };
  assert.equal(build({ programs, plans: [plan] })[0].programId, null);
  assert.equal(build({ programs, plans: [{ ...plan, place: "Kochi" }] })[0].programId, "g");
});

test("blocks: a sheet program is marked edited when someone is added or taken off, or its organisation is set; a followed or untouched one is not", () => {
  const rec = { id: "g", label_id: "sat", title: "", start_date: "2027-01-04", end_date: "2027-01-05", place: "Kozhikode", organisation: "", status: "Planned", request_id: null };
  const a = days("a", 4, 2, "Satsang", "Kozhikode", { program_id: "g" }), blank = days("b", 4, 2, "", "", { program_id: "g", edited_in_app: true, edited_by: "Asha" });
  const ed = (o) => build({ rows: a, programs: [rec], ...o })[0].edited;
  assert.equal(ed({}), false); assert.equal(ed({ rows: [...a, ...blank] }), true); assert.equal(build({ rows: [...a, ...blank], programs: [rec] })[0].editedBy, "Asha");
  assert.equal(ed({ rows: [...a, ...blank.map((x) => ({ ...x, edited_in_app: false }))] }), false);
  assert.equal(ed({ programs: [{ ...rec, organisation: "NSS" }] }), true);
});

test("blocks: a program planned before anyone is chosen is there; an old record whose people are gone is not", () => {
  const rec = { id: "g", label_id: "ie", title: "", start_date: "2027-01-05", end_date: "2027-01-11", place: "Kochi", organisation: "NSS", status: "Planned", request_id: null, unassigned: true };
  const [b, ...more] = build({ programs: [rec] });
  assert.equal(more.length, 0); assert.deepEqual([b.start, b.end, b.place, b.organisation, b.members.length, b.volunteers.length, b.programId], ["2027-01-05", "2027-01-11", "Kochi", "NSS", 0, 0, "g"]);
  assert.deepEqual(build({ programs: [{ ...rec, unassigned: false }] }), []);
  const save = (o) => savePayload({ block: b, form: form(b, o), rows: new Map(), ctx }).payload;
  assert.equal(save({}).unassigned, true); assert.equal(save({ people: ["a"] }).unassigned, false); assert.equal(save({ volunteers: ["v"] }).unassigned, false);
  assert.deepEqual(save({ people: ["a"] }).plans, [{ id: null, teacher_id: "a", start: "2027-01-05", end: "2027-01-11" }]);
  assert.equal(savePayload({ block: null, form: form(b, { people: [] }), rows: new Map(), ctx }).payload.unassigned, true);
});

test("Program calendar: only labels marked as programs, and every centre request; everything before sql/204", () => {
  const by = new Map([["sat", { ...SAT, isProgram: true }], ["ie", { ...IE, isProgram: false }]]);
  const bs = build({ rows: [...days("a", 4, 1), ...days("a", 5, 1, "Break", ""), ...days("b", 4, 2, "IEP/Mal 7days")], reqs: [ieReq()] });
  const shown = (flagged) => bs.filter((b) => isProgramBlock(b, by, flagged)).map((b) => b.src + " " + b.label).sort();
  assert.deepEqual(shown(true), ["request IEP/Mal 7days", "sheet Satsang"]); assert.equal(shown(false).length, 4);
  assert.match(src("app/scheduling/program-calendar/page.tsx"), /isProgramBlock\(b, labels, data\.flagged\)/); assert.doesNotMatch(src("app/scheduling/ishangas/page.tsx"), /isProgramBlock|programsOnly/);
  assert.match(src("app/scheduling/ProgramSheet.tsx"), /Show on the Program calendar/);   // chosen for a custom program too
  assert.match(src("app/scheduling/ProgramSheet.tsx"), /is_program: isProg/);
});

// ---------- saving ----------
test("save: only the sheet days that change are marked as edited; organisation alone marks none", () => {
  const rows = map(days("a", 4, 3)), [b] = build({ rows: [...rows.values()] });
  let { payload: p } = savePayload({ block: b, form: form(b, { organisation: "Rotary" }), rows, ctx });
  assert.deepEqual(p.entries.map((e) => e.edited), [false, false, false]); assert.equal(p.organisation, "Rotary"); assert.deepEqual(p.blanks, []);
  ({ payload: p } = savePayload({ block: b, form: form(b, { start: "2027-01-05", end: "2027-01-07" }), rows, ctx }));
  assert.deepEqual(p.blanks, [{ teacher_id: "a", entry_date: "2027-01-04" }]);
  assert.deepEqual(p.entries.map((e) => [e.entry_date.slice(8), e.program_text, e.edited]), [["05", "Satsang", false], ["06", "Satsang", false], ["07", "Satsang", true]]);
});
test("save: an Ishanga taken off a sheet program is left blank, one added gets an app plan", () => {
  const rows = map([...days("a", 4, 2), ...days("b", 4, 2)]), [b] = build({ rows: [...rows.values()] });
  const { payload: p } = savePayload({ block: b, form: form(b, { people: ["a", "c"] }), rows, ctx });
  assert.deepEqual(p.blanks.map((x) => x.teacher_id), ["b", "b"]);
  assert.deepEqual(p.plans, [{ id: null, teacher_id: "c", start: "2027-01-04", end: "2027-01-05" }]);
});
test("save: a new centre is written by its own name, added to the place list when the sheet never had it; other sheet programs in the way are named", () => {
  const rows = map([...days("a", 4, 2), ...days("a", 6, 1, "Training", "IYC")]), b = build({ rows: [...rows.values()] }).find((x) => x.label === "Satsang");
  let r = savePayload({ block: b, form: form(b, { place: "Kochi", end: "2027-01-06" }), rows, ctx });
  assert.deepEqual(r.payload.place_map, { place_key: "kochi", place_text: "Kochi", city_id: "n" });
  assert.ok(r.payload.entries.every((e) => e.place_text === "Kochi" && e.edited));
  assert.deepEqual(r.replaces, [{ teacher_id: "a", entry_date: "2027-01-06", was: "Training, IYC" }]);
  r = savePayload({ block: b, form: form(b, { place: "Mavelikara" }), rows, ctx });
  assert.equal(r.payload.place_map, null);
});
test("save: a request's block writes only its organisation and volunteers; removing names every day and plan", () => {
  const [b] = build({ rows: days("a", 9, 3), reqs: [req()] });
  const { payload: p } = savePayload({ block: b, form: form(b, { organisation: "NSS", volunteers: ["v"], people: ["z"], start: "2027-02-01" }), rows: new Map(), ctx });
  assert.deepEqual([p.request_id, p.start, p.entries, p.plans, p.blanks, p.volunteers], ["r1", "2027-01-10", [], [], [], ["v"]]);
  const plan = { id: "p", teacher_id: "c", label_id: "sat", start_date: "2027-01-04", end_date: "2027-01-05", place: "Kozhikode", status: "Planned" };
  const [m] = build({ rows: days("a", 4, 2), plans: [plan] });
  assert.deepEqual(removePayload(m), { program_id: null, blanks: [{ teacher_id: "a", entry_date: "2027-01-04" }, { teacher_id: "a", entry_date: "2027-01-05" }], drop_plans: ["p"] });
});
test("moving a program: someone there for part of it keeps their part", () => {
  const old = { start: "2027-01-04", end: "2027-01-10" }, now = { start: "2027-01-05", end: "2027-01-12" };
  assert.deepEqual(movedDays(["2027-01-04", "2027-01-10"], old, now), now);
  assert.deepEqual(movedDays(["2027-01-06", "2027-01-08"], old, now), { start: "2027-01-06", end: "2027-01-08" });
  assert.deepEqual(movedDays(["2027-01-04", "2027-01-05"], old, { start: "2027-01-08", end: "2027-01-12" }), { start: "2027-01-08", end: "2027-01-12" });
});

// ---------- pickers, volunteers, history ----------
test("the picker note for a travelling Ishanga, one on a program, and a volunteer; none for the program being edited", () => {
  const b = build({ rows: days("a", 12, 9, "IEP/Mal 7days"), reqs: [ieReq()], programs: [{ id: "g", label_id: "ie", title: "", start_date: "2027-01-13", end_date: "2027-01-19", place: "Kozhikode", organisation: "", status: "Planned", request_id: "r2" }], volunteers: [{ program_id: "g", volunteer_id: "v" }] });
  assert.deepEqual(personNotes(b, { teacher: "a" }, "2027-01-20", "2027-01-20"), ["Travelling after Inner Engineering, Kozhikode (20 Jan). Check with them before assigning."]);
  assert.deepEqual(personNotes(b, { teacher: "a" }, "2027-01-12", "2027-01-14"), ["On Inner Engineering, Kozhikode (13 to 14 Jan). Check with them before assigning.", "Travelling before Inner Engineering, Kozhikode (12 Jan). Check with them before assigning."]);
  assert.equal(personNotes(b, { volunteer: "v" }, "2027-01-19", "2027-01-25").length, 1);
  assert.deepEqual(personNotes(b, { teacher: "a" }, "2027-01-20", "2027-01-20", b[0].key), []);
  assert.match(src("app/scheduling/IshangaPicker.tsx"), /disabled=\{g\.k === "taken"\}/);   // a note never disables a name
});
test("allow_volunteers shows or hides the field, in Add program and the edit sheet", () => {
  assert.equal(showsVolunteers(IE), true); assert.equal(showsVolunteers(SAT), false); assert.equal(showsVolunteers(undefined), false); assert.equal(showsVolunteers({ allowVolunteers: null }), false);
  assert.match(src("app/scheduling/ProgramSheet.tsx"), /\{showVols && \(/);
});
test("a new volunteer can be added while adding a program: a name, and a 10-digit phone or none", () => {
  assert.deepEqual(volunteerBody("  Vimal  K ", "+91 90000 00001"), { name: "Vimal K", phone: "9000000001" }); assert.deepEqual(volunteerBody("Veena", ""), { name: "Veena", phone: null });
  assert.ok("error" in volunteerBody(" ", "")); assert.ok("error" in volunteerBody("Veena", "12345"));
  const s = src("app/scheduling/ProgramSheet.tsx");
  assert.match(s, /as a new volunteer/); assert.match(s, /from\("volunteers"\)\.insert\(body\)/); assert.doesNotMatch(s, /people\?w=vol/);
});
test("volunteers and the Program calendar are for the scheduling team and admins; no emails, no Call button", () => {
  assert.match(src("app/scheduling/people/page.tsx"), /const mayVol = isAdmin\(me\) \|\| !!me\?\.roles\.includes\("scheduling"\)/);
  assert.match(src("app/scheduling/program-calendar/page.tsx"), /const may = canSyncRoles\(me\?\.roles\)/);
  for (const f of ["app/scheduling/people/Volunteers.tsx", "app/scheduling/program-calendar/page.tsx"]) assert.doesNotMatch(src(f), /email|tel:|>Call/i, f);
});
test("Program calendar: a block has its plan label's colour, but not a travel day or a volunteers-only program", () => {
  const p = src("app/scheduling/program-calendar/page.tsx");
  assert.match(p, /const fill = !travel && \(b\.members\.length > 0 \|\| none\);/); assert.match(p, /No one assigned yet/); assert.match(p, /\["--c" as string\]: b\.colour, \["--ci" as string\]: chipInk\(b\.colour\)/);
  assert.equal(build({ rows: days("a", 4, 1) })[0].colour, SAT.colour);
});
test("history: consecutive days with the same change at the same time are one line, newest first", () => {
  const h = (d, o) => ({ at: "2027-01-01T10:00:00Z", teacher_id: "a", volunteer_id: null, entry_date: `2027-01-0${d}`, kind: "added", source: "app", by_name: "Asha", old_program: "", new_program: "Satsang", old_place: "", new_place: "Kochi", old_organisation: "", new_organisation: "", ...o });
  const g = groupHistory([h(4), h(6), h(5), h(8), h(4, { at: "2027-01-02T10:00:00Z", kind: "changed", old_program: "Satsang", old_place: "Kochi", new_place: "Kollam" })]);
  assert.deepEqual(g.map((x) => historyWordsOf(x)), [{ head: "4 Jan changed", detail: "Place: Kochi → Kollam" }, { head: "4 to 6 Jan added", detail: "Satsang, Kochi" }, { head: "8 Jan added", detail: "Satsang, Kochi" }]);
  assert.equal(groupHistory([h(4), h(4, { teacher_id: "b" })])[0].people.length, 2);
  assert.equal(groupHistory([h(4), h(5, { by_name: "Ravi" })]).length, 2);
});

// ---------- the Filter button on both calendars ----------
const filterKeys = (o, x = {}) => {
  const rows = o.rows ?? [], blocks = build(o);
  const m = blockFilterKeys({ blocks, plans: o.plans ?? [], reqs: o.reqs ?? [], labels, reqLabel, sheet: map(rows), synced: true, syncDay: "2027-01-01", coveredTo: "2027-01-31", places: ctx.places, cities, cityIds: ctx.cityIds,
    extraRows: [], cleared: new Set(), edited: new Set(), inApp: () => false, onCal: () => true, active: ACTIVE_STATUSES, today: "2027-01-01", last: "2027-03-01", ...x });
  return blocks.map((b) => [b.src, m.get(b.key)]);
};
const plan = (o) => ({ id: "p1", teacher_id: "a", label_id: "sat", start_date: "2027-01-10", end_date: "2027-01-10", place: "Kozhikode", status: "Planned", ...o });
const alone = (o) => ({ id: "g1", label_id: "sat", title: "", start_date: "2027-01-10", end_date: "2027-01-11", place: "Kozhikode", organisation: "", status: "Planned", request_id: null, unassigned: true, ...o });
test("filter: a sheet program has no request yet, its request is received, or it is confirmed, as on the Ishanga calendar", () => {
  assert.deepEqual(filterKeys({ rows: days("a", 10, 1) }), [["sheet", ["norequest"]]]);
  assert.deepEqual(filterKeys({ rows: days("a", 10, 1) }, { inApp: () => true }), [["sheet", []]]);
  assert.deepEqual(filterKeys({ rows: days("a", 10, 1), reqs: [req({ teacher_id: null })] }), [["sheet", ["received"]]]);
  assert.deepEqual(filterKeys({ rows: days("a", 10, 1), reqs: [req()] }), [["request", ["confirmed"]]]);
});
test("filter: the sheet says something else, or nothing", () => {
  assert.deepEqual(filterKeys({ rows: days("a", 10, 1, "Satsang", "Mavelikara"), reqs: [req()] }).find((x) => x[0] === "request")[1], ["confirmed", "differs"]);
  assert.deepEqual(filterKeys({ rows: days("a", 20, 1), plans: [plan()] }).find((x) => x[0] === "app")[1], ["differs", "apponly"]);
});
test("filter: no one assigned, with or without a request that has come for it; not once an Ishanga or a volunteer is on it", () => {
  assert.deepEqual(filterKeys({ programs: [alone()] }), [["app", ["unassigned", "norequest"]]]);
  assert.deepEqual(filterKeys({ programs: [alone()], reqs: [req({ teacher_id: null })] }), [["app", ["unassigned", "received"]]]);
  assert.deepEqual(filterKeys({ programs: [alone()], volunteers: [{ program_id: "g1", volunteer_id: "v" }] })[0][1].includes("unassigned"), false);
  const b = build({ programs: [alone()], rows: days("a", 10, 1, "Satsang", "Mavelikara") });
  assert.deepEqual(unassignedBlocks(b, "2027-01-11", "2027-02-01").map((x) => x.key), ["pg1"]);
  assert.deepEqual(unassignedBlocks(b, "2027-01-12", "2027-02-01"), []);
});
test("filter: a satsang Ishanga, who has no days in the sheet, does not differ from it; the plan has no request yet", () => {
  assert.deepEqual(filterKeys({ rows: days("b", 20, 1), plans: [plan()] }, { onCal: (id) => id !== "a" }).find((x) => x[0] === "app")[1], ["norequest"]);
});
test("filter: both calendars use the one button and list", () => {
  for (const f of ["ishangas", "program-calendar"]) assert.match(src(`app/scheduling/${f}/page.tsx`), /<CalendarFilter what=/, f);
  assert.match(src("app/scheduling/ishangas/page.tsx"), /unCol && <th><b>No one assigned<\/b><\/th>/);
});
