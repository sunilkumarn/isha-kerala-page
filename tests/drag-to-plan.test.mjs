// Drag to plan on the Ishanga calendar: the pure rules (lib/ishangaSheet.ts) and how the page and CSS wire them.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dragSpan, dragStarts, edgeScroll } from "../lib/ishangaSheet.ts";

const page = readFileSync(new URL("../app/scheduling/ishangas/page.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/scheduling/sheets.css", import.meta.url), "utf8");
const days = ["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09"];
const all = () => true;

// ---------- (a) press, move, release ----------
test("(a) dragging down 2, 5 and 7 days selects exactly that run", () => {
  assert.deepEqual(dragSpan(days, days[0], days[1], all), { a: days[0], b: days[1] });
  assert.deepEqual(dragSpan(days, days[1], days[5], all), { a: days[1], b: days[5] });
  assert.deepEqual(dragSpan(days, days[2], days[8], all), { a: days[2], b: days[8] });
});
test("(a) dragging upward gives the same run, earliest day first", () => {
  assert.deepEqual(dragSpan(days, days[6], days[2], all), { a: days[2], b: days[6] });
});
test("(a) no move (a plain click) is the pressed day alone", () => {
  assert.deepEqual(dragSpan(days, days[3], days[3], all), { a: days[3], b: days[3] });
  assert.deepEqual(dragSpan(days, days[3], "not-in-grid", all), { a: days[3], b: days[3] });
});
test("(a) a drag starts on an empty cell, a sheet chip or the free area under an app chip; never on an app chip itself", () => {
  assert.equal(dragStarts({ canPlan: true, hasApp: false, onChip: false }), true);   // empty cell
  assert.equal(dragStarts({ canPlan: true, hasApp: false, onChip: true }), true);    // a sheet-only chip
  assert.equal(dragStarts({ canPlan: true, hasApp: true, onChip: false }), true);    // free area under an app chip
  assert.equal(dragStarts({ canPlan: true, hasApp: true, onChip: true }), false);    // the app chip: a click opens it
  assert.equal(dragStarts({ canPlan: false, hasApp: false, onChip: false }), false); // cannot plan for this Ishanga
});
test("(a) past the visible edge the grid scrolls: up above the band, down below it, not in the middle or on the last row's centre", () => {
  assert.ok(edgeScroll(95, 100, 600) < 0);
  assert.ok(edgeScroll(640, 100, 600) > 0);
  assert.equal(edgeScroll(350, 100, 600), 0);
  assert.equal(edgeScroll(600 - 25, 100, 600), 0);   // the centre of a 50px last row: no scroll
  assert.ok(Math.abs(edgeScroll(-500, 100, 600)) <= 18 && edgeScroll(5000, 100, 600) <= 18);
});
test("(a) wiring: one press handler on the grid, the move and release on the document, the run painted without re-rendering", () => {
  assert.match(page, /<div className="iggrid" ref=\{gridRef\} onMouseDown=\{startDrag\}/);
  assert.doesNotMatch(page, /onMouseDown=\{\(e\) => \{ if \(e\.button !== 0 \|\| !okFor\(p\) \|\| x\) return; drag\.current/, "the old per-cell press handler is gone");
  assert.doesNotMatch(page, /onMouseEnter=\{[^}]*drag\.current/, "the drag no longer depends on mouseenter of each cell");
  assert.match(page, /document\.addEventListener\("mousemove", move\); document\.addEventListener\("mouseup", up\)/);
  assert.match(page, /classList\.toggle\("igdrag"/);
  assert.match(page, /openNew\(\{ p: p!\.name, a: span\.a, b: span\.b, touched: true \}\)/, "release opens the plan editor for the run");
  assert.match(page, /sup\.current = true;/, "the click that ends a drag does not also plan one day");
  // the day under the pointer is found by height in the pressed column, clamped under the sticky header
  assert.match(page, /const hit = col\.find\(\(x\) => \{ const r = x\.td\.getBoundingClientRect\(\); return yy >= r\.top && yy < r\.bottom; \}\)/);
});
test("(a)(c) CSS: a soft selection patch, no text selection during a drag, decorative layers let the pointer through", () => {
  assert.match(css, /\.sch \.igt tbody tr:not\(\.mrow\) td\.c:is\(\.igdrag,\.sel\)\{background:color-mix\(in srgb,var\(--ac\) 14%,transparent\)/);
  assert.match(css, /\.sch \.iggrid\.igdragging,\.sch \.iggrid\.igdragging \*\{-webkit-user-select:none;user-select:none\}/);
  assert.match(css, /\.sch \.igt \.igpatch\{all:unset;[^}]*pointer-events:none\}/);
  assert.match(css, /\.sch \.igt \.ch>\.chig>\.chs\{[^}]*pointer-events:none\}/);
  assert.doesNotMatch(css, /td\.sel\{box-shadow:inset 0 0 0 3px/, "the old hard outline with a slow fade is gone");
});

// ---------- (b) chips never stop it; a day that may not be planned ends it ----------
test("(b) chips of other days (app, sheet, hidden by the Filter) never stop the run", () => {
  // the page's ok() looks only at the day and the person (see the next test), never at what the cell holds, so days 3 and 4 with chips pass
  assert.deepEqual(dragSpan(days, days[0], days[6], all), { a: days[0], b: days[6] });
  assert.doesNotMatch(page.slice(page.indexOf("const ok = (d: string)"), page.indexOf("const ok = (d: string)") + 80), /sheet|planAt|chip/);
});
test("(b) a day that may not be planned ends the run at the last allowed day, without an error", () => {
  const today = days[3];
  const notPast = (d) => d >= today;
  assert.deepEqual(dragSpan(days, days[6], days[0], notPast), { a: days[3], b: days[6] });   // upward into the past: stops at today
  assert.deepEqual(dragSpan(days, days[1], days[8], (d) => d !== days[5]), { a: days[1], b: days[4] });
  assert.equal(dragSpan(days, days[0], days[4], notPast), null, "a press on a day that may not be planned starts nothing");
});
test("(b) the page allows a day when it is today or later and the person can plan for the Ishanga", () => {
  assert.match(page, /const ok = \(d: string\) => d >= today && okFor\(p\);/);
  assert.match(page, /dragStarts\(\{ canPlan: okFor\(p\), hasApp: td\.classList\.contains\("has"\), onChip: !!el\.closest\("\.ch"\) \}\)/);
});

// ---------- (d) every empty cell the person can plan shows it ----------
test("(d) an empty cell is a button with the pointer and the patch exactly when the person can plan for that Ishanga", () => {
  assert.match(page, /const ck = !!x \|\| !!scx \|\| okFor\(p\);/);
  assert.match(page, /\$\{okFor\(p\) \? " cp" : ""\}/);
  assert.match(page, /\{okFor\(p\) && \(filled \? \(/);
  assert.match(css, /\.sch \.igt td\.c\{padding:4px;height:49px;cursor:default\}/);
  assert.match(css, /\.sch \.igt td\.c\.ck\{cursor:pointer\}/);
  assert.match(css, /td\.cp:not\(\.igfl\):hover \.igpatch/);
  assert.match(css, /td\.cp:not\(\.igfl\):focus-visible \.igpatch/);
});
test("(d) a cell whose chip is hidden by the Filter looks empty, so for someone who can plan it is a plannable empty cell, not an inert one", () => {
  assert.match(page, /if \(filled && !keep\(`\$\{p\.id\}\|\$\{d\}`\)\) return okFor\(p\) \? \(\s*<td key=\{p\.id\} data-t=\{p\.id\} className=\{`c free ck cp fh/);
  assert.match(page, /aria-label=\{`Add a plan on \$\{p\.name\}, \$\{short\(d\)\}\. A chip here is hidden by the filter`\}/);
  const fh = page.slice(page.indexOf('className={`c free ck cp fh'), page.indexOf('className="c fo"'));
  assert.match(fh, /tabIndex=\{0\} role="button"/);
  assert.match(fh, /<span className="igpatch" aria-hidden="true" \/>/);
  assert.match(fh, /onClick=\{\(\) => \{ if \(sup\.current\) return; openNew\(\{ p: p\.name, a: d, b: d \}\); \}\}/);
  // inert (arrow, no patch) only for someone who cannot plan for this Ishanga
  assert.match(page, /\) : <td key=\{p\.id\} data-t=\{p\.id\} className="c fo"/);
});
