// A centre coordinator never sees their centre's name on a request (the centre picker in the menu bar says it): not on a list row in any
// state, not in the open request's header, not in the detail header or the forms. Other roles are unchanged.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { centreLabel, progTitle, showsCentreLine } from "../lib/scheduling.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const card = src("app/scheduling/RowCard.tsx");
const panel = src("app/scheduling/RequestPanel.tsx");
const form = src("app/scheduling/RequestForm.tsx");
const custom = src("app/scheduling/CustomCreativeForm.tsx");
const list = src("app/scheduling/CentreRequests.tsx");
const home = src("app/scheduling/page.tsx");

// What a centre coordinator's row shows as its title line: the centre line only when showsCentreLine says so, else the program.
const titleOf = (r, { open, centreOnly, showCentre = false }) => (showsCentreLine(showCentre, open, centreOnly) ? centreLabel(r) : progTitle(r.program_name, r));
const R = (o) => ({ id: "1", program_name: "Hatha Yoga", language: null, status: "Submitted", details: {}, cities: { name: "Thrissur" }, ...o });
const CASES = {
  "no language": R({}),
  "with a language": R({ program_name: "Inner Engineering", language: "Malayalam" }),
  cancelled: R({ status: "Cancelled" }),
  "an Other: program": R({ program_name: "Other", details: { otherName: "Village outreach" } }),
  "with a place": R({ details: { place: "Chalakudy" } }),
};

test("centre coordinator: no row shows the centre, closed or selected (open), whatever the program, language or status", () => {
  for (const [name, r] of Object.entries(CASES)) {
    for (const open of [false, true]) {
      const t = titleOf(r, { open, centreOnly: true });
      assert.doesNotMatch(t, /Thrissur/, `${name}, ${open ? "selected" : "closed"}`);
      assert.ok(t.length > 0, name);
    }
  }
  assert.equal(showsCentreLine(true, true, true), false);   // even if a list asked for it
});

test("other roles: unchanged, the centre shows where asked (showCentre) and on the open request's header", () => {
  assert.equal(showsCentreLine(false, false, false), false);
  assert.equal(showsCentreLine(true, false, false), true);
  assert.equal(showsCentreLine(false, true, false), true);
  assert.equal(titleOf(CASES["no language"], { open: true, centreOnly: false }), "Thrissur");
  assert.equal(titleOf(CASES["with a place"], { open: false, centreOnly: false, showCentre: true }), "Thrissur · Chalakudy");
  assert.equal((home.match(/<RowCard [^>]*showCentre/g) ?? []).length, 2);
});

test("one shared row and header: RowCard and RequestPanel decide with the one role check, no copies", () => {
  assert.match(card, /const plain = isCentreOnly\(useMe\(\)\);/);
  assert.match(card, /const centreOn = showsCentreLine\(showCentre, open, plain\);/);
  assert.match(card, /<div className=\{`mid\$\{centreOn \? "" : " nocen"\}`\}>/);
  assert.match(card, /: centreOn \? \(\(\) => \{ const t = centreLabel\(r\);/);   // after the grouped-row case (centres of a group)
  assert.doesNotMatch(card, /showCentre \|\| open/);
  assert.match(panel, /const cco = isCentreOnly\(me\);/);
  assert.match(panel, /<b>\{progTitle\(prog, r as never\)\}\{cco && !creative \? "" : ` · \$\{creative \? creativeCentre\(r\) : centreLabel\(r\)\}`\}<\/b>/);
  assert.match(list, /<RowCard key=\{r\.id\} r=\{r\} staff=\{false\} sel=\{!phone && sel1 === r\.id\} open=\{!phone && sel1 === r\.id\} onPick/);   // no showCentre
});

test("forms and the Requests heading do not name the centre for this role", () => {
  assert.match(form, /<Field label="Centre" req hide=\{fixedCentre && \(!s\.cityId \|\| s\.cityId === pickedCentre\)\}>/);
  assert.match(form, /\[base, fixedCentre \? "" : cities\.find/);
  assert.match(custom, /\{cco \? "" : `\$\{x\.cities\?\.name \?\? ""\} · `\}/);
  assert.doesNotMatch(custom, /<label className="lb">Centre<\/label>/);
  assert.match(list, /"Every request from your centre, newest first\."/);
  assert.doesNotMatch(list, /mine\.find\(\(m\) => m\.id === cid\)\?\.name/);
});
