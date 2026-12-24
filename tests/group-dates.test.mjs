// The requests list: one date label everywhere, and one row per request; only the public link combines centres. Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { combineUpcoming, dateLabel } from "../lib/scheduling.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");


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

test("request lists never combine centres: one row per request; only the public link and its text do", () => {
  const home = src("app/scheduling/page.tsx"), row = src("app/scheduling/RowCard.tsx");
  assert.match(home, /\{shown\.map\(\(r, i\) => \(\s*<Fragment key=\{r\.id\}>/);
  assert.match(home, /const shown = filtered\.slice\(pg \* per, pg \* per \+ per\);/);
  assert.match(row, /ago\(r\.created_at\)/);   // each row shows its own request's age
  for (const f of ["app/scheduling/page.tsx", "app/scheduling/RowCard.tsx", "app/scheduling/CentreRequests.tsx", "app/scheduling/creatives/page.tsx", "app/scheduling/communication/page.tsx"])
    assert.doesNotMatch(src(f), /combineUpcoming|groupRequests|group=\{/, f);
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
  assert.equal(combineUpcoming([it("Attingal"), it("Wayanad", { end_date: "2027-01-09" })]).length, 2);   // other dates: apart
  assert.match(src("app/upcoming/[token]/UpcomingList.tsx"), /combineUpcoming\(view\)/);
  assert.match(src("app/scheduling/share/page.tsx"), /combineUpcoming\(rows/);
});
