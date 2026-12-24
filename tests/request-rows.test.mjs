// Request rows: the centre name shows only where nothing above the row says which centre it is.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { centreLabel, progTitle } from "../lib/scheduling.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const card = src("app/scheduling/RowCard.tsx"), list = src("app/scheduling/CentreRequests.tsx"), home = src("app/scheduling/page.tsx");
const css = src("app/scheduling/sheets.css");

test("one shared row with a single showCentre prop, off unless asked for", () => {
  assert.match(card, /showCentre = false, group, onPickId, children \}/);
  assert.match(card, /const centreOn = showsCentreLine\(showCentre, open, plain\);/);
  assert.match(card, /: centreOn \? \(\(\) => \{ const t = centreLabel\(r\);/);   // after the grouped-row case (centres of a group)
  assert.match(card, /className=\{`mid\$\{centreOn \? "" : " nocen"\}`\}/);
});

test("centre coordinator: no centre name on rows and no centre headings (the picker names the centre)", () => {
  assert.match(list, /<RowCard key=\{r\.id\} r=\{r\} staff=\{false\} sel=/);
  assert.doesNotMatch(list, /showCentre|noCentre/);
  assert.doesNotMatch(list, /CentreHead|grouped/);
});

test("flat lists (Scheduling's Home, not under a centre heading) still show the centre", () => {
  assert.equal((home.match(/<RowCard [^>]*showCentre/g) ?? []).length, 2);
  assert.equal(centreLabel({ cities: { name: "Thrissur" }, details: { place: "Chalakudy" } }), "Thrissur · Chalakudy");
});

test("the open request keeps the centre in its header (not for a centre coordinator); the phone row puts the program beside the date", () => {
  assert.match(card, /showsCentreLine\(showCentre, open, plain\)/);
  assert.match(css, /\.mid\.nocen>\.prog\{grid-column:1;grid-row:1;font-size:16px/);
  assert.match(css, /\.mid\.nocen>\.prog \.pb\{font-weight:700!important\}/);
});

test("titles read correctly without a language", () => {
  assert.equal(progTitle("Monthly Satsang", { details: {} }), "Monthly Satsang");
  assert.equal(progTitle("Other", { details: { otherName: "Yoga Day" } }), "Other: Yoga Day");
  // The language part renders only when there is one, so no stray separator.
  assert.match(card, /const langNode: React\.ReactNode = r\.language && .*? \? r\.language : null;/);
  assert.match(card, /\{langNode \? <span className="plang">\{langNode\}/);
});
