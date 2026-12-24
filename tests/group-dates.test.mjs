// The requests list: one date label everywhere, and one row for the same program and dates at several centres. Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { combineUpcoming, dateLabel, groupRequests } from "../lib/scheduling.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const req = (id, city, o = {}) => ({ id, city_id: city, program_name: "Inner Engineering", language: "Malayalam", start_date: "2027-01-06", end_date: "2027-01-12", status: "Awaiting Web Update", details: {}, ...o });

test("a same-day request prints one date and one weekday; a range prints the range", () => {
  const one = dateLabel("2027-01-03", "2027-01-03");
  assert.deepEqual([one.text, one.day, one.wday, one.head], ["3 Jan Sun", "3", "Sun", "Jan"]);
  assert.equal(dateLabel("2027-01-03", null).text, "3 Jan Sun");
  assert.doesNotMatch(one.text, /–/);
  assert.equal(dateLabel("2027-01-06", "2027-01-12").text, "6–12 Jan Wed–Tue");
  const x = dateLabel("2026-12-30", "2027-01-05");
  assert.deepEqual([x.text, x.head, x.day, x.cross], ["30 Dec–5 Jan Wed–Tue", "", "30 Dec–5 Jan", true]);
  assert.equal(dateLabel("2027-03-01", "2027-03-03").dayMon, "1–3 Mar");
  for (const d of [x, dateLabel("2027-03-01", "2027-03-03")]) assert.doesNotMatch(d.text + d.day, / [-–]|[-–] /);   // a short dash, no spaces
  assert.equal(dateLabel(null, null).text, "Date to be decided");
});

test("the three Inner Engineering requests for 6–12 Jan (Attingal, Mavelikara, Wayanad) are one row", () => {
  const g = groupRequests([req("a", "WAY"), req("b", "ATT"), req("c", "MAV")]);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].map((x) => x.id), ["a", "b", "c"]);
});

test("different language, different status, different dates, the same centre twice, or no date: separate rows", () => {
  assert.equal(groupRequests([req("a", "ATT"), req("b", "MAV", { language: "English" })]).length, 2);
  assert.equal(groupRequests([req("a", "ATT"), req("b", "MAV", { status: "Web updated" })]).length, 2);
  assert.equal(groupRequests([req("a", "ATT"), req("b", "MAV", { end_date: "2027-01-09" })]).length, 2);
  assert.equal(groupRequests([req("a", "ATT"), req("b", "MAV", { program_name: "Inner Engineering (Private institution)" })]).length, 2);
  assert.equal(groupRequests([req("a", "ATT"), req("b", "MAV", { details: { youth: "Yes" } })]).length, 2);
  assert.equal(groupRequests([req("a", "ATT"), req("b", "ATT")]).length, 2);
  assert.equal(groupRequests([req("a", "ATT", { start_date: null, end_date: null }), req("b", "MAV", { start_date: null, end_date: null })]).length, 2);
});

test("a grouped row sits where its earliest request would; other rows keep their order", () => {
  const rows = [req("a", "ATT"), req("x", "KOL", { program_name: "Hatha Yoga" }), req("b", "MAV"), req("y", "KOC", { start_date: "2027-02-01", end_date: "2027-02-01" })];
  assert.deepEqual(groupRequests(rows).map((g) => g.map((r) => r.id).join("+")), ["a+b", "x", "y"]);
});

test("the Home list groups after its filters; each centre in a grouped row opens its own request; other lists do not group", () => {
  const home = src("app/scheduling/page.tsx"), row = src("app/scheduling/RowCard.tsx");
  assert.match(home, /const groups = useMemo\(\(\) => groupRequests\(filtered\), \[filtered\]\);/);
  assert.match(home, /<RowCard r=\{r\} group=\{g\} onPickId=\{pickRow\}/);
  assert.match(row, /onClick=\{\(e\) => \{ e\.stopPropagation\(\); \(onPickId \?\? \(\(\) => onPick\(\)\)\)\(x\.id\); \}\}>\{centreLabel\(x\)\}<\/button>/);
  assert.match(row, /const centres = many \? \[\.\.\.group!\]\.sort\(\(a, b\) => centreLabel\(a\)\.localeCompare\(centreLabel\(b\)\)\) : \[\];/);
  assert.doesNotMatch(src("app/scheduling/CentreRequests.tsx"), /groupRequests|group=\{/);   // a centre coordinator's list never groups
});

test("every request date renderer uses the one label", () => {
  for (const f of ["app/scheduling/RowCard.tsx", "app/scheduling/creatives/page.tsx", "app/scheduling/communication/page.tsx", "app/scheduling/communication/CommRow.tsx", "app/scheduling/RequestPanel.tsx"])
    assert.match(src(f), /dateLabel\(/, f);
  assert.match(src("lib/upcoming-whatsapp.ts"), /if \(!b \|\| b\.slice\(0, 10\) <= a\.slice\(0, 10\)\) return/);
});

test("the public link: the same program, dates and status at several centres is one line", () => {
  const it = (location_name, o = {}) => ({ location_name, program_name: "Inner Engineering", start_date: "2027-01-06", end_date: "2027-01-12", status: "confirmed", ...o });
  const out = combineUpcoming([it("Wayanad"), it("Attingal"), it("Kannur", { status: "cancelled" }), it("Mavelikara"), it("Kochi", { program_name: "Hatha Yoga" }), it("Attingal")]);
  assert.deepEqual(out.map((x) => [x.location_name, x.program_name, x.status]), [["Attingal, Mavelikara, Wayanad", "Inner Engineering", "confirmed"], ["Kannur", "Inner Engineering", "cancelled"],
    ["Kochi", "Hatha Yoga", "confirmed"], ["Attingal", "Inner Engineering", "confirmed"]]);
  assert.match(src("app/upcoming/[token]/UpcomingList.tsx"), /combineUpcoming\(view\)/);
  assert.match(src("app/scheduling/share/page.tsx"), /combineUpcoming\(rows/);
});
