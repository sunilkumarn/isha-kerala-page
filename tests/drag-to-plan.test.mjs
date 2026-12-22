// Drag to plan on the Ishanga calendar: the pure rules (lib/ishangaSheet.ts) and how the page and CSS wire them.
// The live gestures (real pointer events in a browser) were checked by hand; this repo has no Playwright or jsdom.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dragRelease, dragSpan, dragStarts, edgeScroll } from "../lib/ishangaSheet.ts";

const page = readFileSync(new URL("../app/scheduling/ishangas/page.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/scheduling/sheets.css", import.meta.url), "utf8");
const days = ["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09"];
const all = () => true;
const startBlock = page.slice(page.indexOf("const startDrag ="), page.indexOf("const pressFocus ="));

// ---------- (1) press, move, release ----------
test("(1) dragging down 2, 5 and 7 days selects exactly that run", () => {
  assert.deepEqual(dragSpan(days, days[0], days[1], all), { a: days[0], b: days[1] });
  assert.deepEqual(dragSpan(days, days[1], days[5], all), { a: days[1], b: days[5] });
  assert.deepEqual(dragSpan(days, days[2], days[8], all), { a: days[2], b: days[8] });
});
test("(1) dragging upward gives the same run, earliest day first", () => {
  assert.deepEqual(dragSpan(days, days[6], days[2], all), { a: days[2], b: days[6] });
});
test("(1)(5) a drag starts on an empty cell, a sheet chip or the free area under an app chip; never on an app chip itself", () => {
  assert.equal(dragStarts({ canPlan: true, hasApp: false, onChip: false }), true);   // empty cell
  assert.equal(dragStarts({ canPlan: true, hasApp: false, onChip: true }), true);    // a sheet-only chip
  assert.equal(dragStarts({ canPlan: true, hasApp: true, onChip: false }), true);    // free area under an app chip
  assert.equal(dragStarts({ canPlan: true, hasApp: true, onChip: true }), false);    // the app chip: a click opens it
  assert.equal(dragStarts({ canPlan: false, hasApp: false, onChip: false }), false); // cannot plan for this Ishanga
});

// ---------- (c)(d) the release finishes the drag, from the cell's date ----------
test("(c) a release on another day finishes the run even with no move in between (the live evidence: down 23 Dec, up 24 Dec)", () => {
  assert.deepEqual(dragRelease({ days, a: days[0], z: days[1], inGrid: true, moved: false, ok: all }), { a: days[0], b: days[1] });
  assert.deepEqual(dragRelease({ days, a: days[0], z: days[4], inGrid: true, moved: false, ok: all }), { a: days[0], b: days[4] });
  assert.deepEqual(dragRelease({ days, a: days[6], z: days[2], inGrid: true, moved: true, ok: all }), { a: days[2], b: days[6] });
});
test("(1) a press and release on the same day with no move is a plain click (the cell's click plans it); after a move it is the run", () => {
  assert.equal(dragRelease({ days, a: days[3], z: days[3], inGrid: true, moved: false, ok: all }), null);
  assert.deepEqual(dragRelease({ days, a: days[3], z: days[3], inGrid: true, moved: true, ok: all }), { a: days[3], b: days[3] });
});
test("(3) releasing outside the grid or on no day cancels", () => {
  assert.equal(dragRelease({ days, a: days[0], z: days[4], inGrid: false, moved: true, ok: all }), null);
  assert.equal(dragRelease({ days, a: days[0], z: null, inGrid: true, moved: true, ok: all }), null);
});
test("(c)(2)(3) wiring: pointer events; the release (not the click) finishes; the next click is ignored; Escape, pointercancel and a lost release cancel", () => {
  assert.match(page, /<div className="iggrid" ref=\{gridRef\} onPointerDown=\{startDrag\} onMouseDown=\{pressFocus\}/);
  assert.match(page, /if \(e\.button !== 0 \|\| e\.pointerType === "touch" \|\| drag\.current\) return;/, "touch keeps its tap; no drag from touch");
  assert.match(page, /document\.addEventListener\("pointermove", move\); document\.addEventListener\("pointerup", up\); document\.addEventListener\("pointercancel", end\);/);
  assert.match(page, /document\.addEventListener\("keydown", key, true\); window\.addEventListener\("blur", end\);/);
  assert.match(page, /const key = \(ev: KeyboardEvent\) => \{ if \(ev\.key !== "Escape"\) return; ev\.preventDefault\(\); end\(\); td\.blur\(\); \};/);
  assert.match(page, /const move = \(ev: PointerEvent\) => \{ if \(!\(ev\.buttons & 1\)\) return end\(\); y = ev\.clientY; pick\(\); \};/);
  // the release reads the day under it again, from the cell's data-d, and decides with dragRelease
  assert.match(page, /const z = inside \? dayAt\(ev\.clientY\) : null;\s*const fin = dragRelease\(\{ days, a, z, inGrid: inside, moved, ok \}\);/);
  assert.match(page, /return col\.find\(\(x\) => \{ const r = x\.td\.getBoundingClientRect\(\); return yy >= r\.top && yy < r\.bottom; \}\)\?\.d \?\? null;/);
  assert.match(page, /sup\.current = true; setTimeout\(\(\) => \(sup\.current = false\), 0\);[^\n]*\r?\n\s*openNew\(\{ p: p!\.name, a: fin\.a, b: fin\.b, touched: true \}\);/);
  // every exit clears every mark
  assert.match(page, /col\.forEach\(\(x\) => x\.td\.classList\.remove\("igdrag"\)\); grid\.classList\.remove\("igdragging"\);/);
  // nothing finishes on click
  assert.doesNotMatch(page, /addEventListener\("click"/);
  // the old mouse-only handlers are gone
  assert.doesNotMatch(page, /onMouseDown=\{\(e\) => \{ if \(e\.button !== 0 \|\| !okFor\(p\) \|\| x\) return; drag\.current/);
  assert.doesNotMatch(page, /onMouseEnter=\{[^}]*drag\.current/);
  assert.doesNotMatch(page, /addEventListener\("mousemove"/);
  assert.match(startBlock, /classList\.toggle\("igdrag"/, "the run is painted on the cells, with no re-render per move");
});

// ---------- (4) no scroll or jump ----------
test("(4) auto-scroll only within 24px of the grid's top (under the header) or bottom edge, or past it", () => {
  assert.ok(edgeScroll(95, 100, 600) < 0);
  assert.ok(edgeScroll(110, 100, 600) < 0);
  assert.equal(edgeScroll(125, 100, 600), 0);          // 25px in: still
  assert.ok(edgeScroll(640, 100, 600) > 0);
  assert.ok(edgeScroll(590, 100, 600) > 0);
  assert.equal(edgeScroll(575, 100, 600), 0);          // 25px from the bottom: still
  assert.equal(edgeScroll(350, 100, 600), 0);
  assert.ok(Math.abs(edgeScroll(-500, 100, 600)) <= 18 && edgeScroll(5000, 100, 600) <= 18);
});
test("(4) the page scrolls only in a drag that has moved, once the pointer has stayed at the edge; a press never scrolls or focuses", () => {
  assert.match(page, /const \{ top, bottom \} = band\(\), v = moved \? edgeScroll\(y, top, bottom\) : 0;/);
  assert.match(page, /else if \(now - edgeSince > 250\) \{ grid\.scrollTop \+= v; pick\(\); \}/);
  assert.match(page, /const pressFocus = \(e: React\.MouseEvent<HTMLDivElement>\) => \{ if \(drag\.current\) e\.preventDefault\(\); \};/);
  assert.doesNotMatch(startBlock, /\.focus\(|scrollIntoView|scrollTo\(/);
});

// ---------- (5) chips never stop it; a day that may not be planned ends it ----------
test("(5) chips of other days (app, sheet, hidden by the Filter) never stop the run", () => {
  // the page's ok() looks only at the day and the person, never at what the cell holds
  assert.deepEqual(dragSpan(days, days[0], days[6], all), { a: days[0], b: days[6] });
  assert.match(page, /const ok = \(d: string\) => d >= today && okFor\(p\);/);
  assert.match(page, /dragStarts\(\{ canPlan: okFor\(p\), hasApp: td\.classList\.contains\("has"\), onChip: !!el\.closest\("\.ch"\) \}\)/);
});
test("(5) a day that may not be planned ends the run at the last allowed day, without an error", () => {
  const notPast = (d) => d >= days[3];
  assert.deepEqual(dragSpan(days, days[6], days[0], notPast), { a: days[3], b: days[6] });
  assert.deepEqual(dragSpan(days, days[1], days[8], (d) => d !== days[5]), { a: days[1], b: days[4] });
  assert.equal(dragSpan(days, days[0], days[4], notPast), null, "a press on a day that may not be planned starts nothing");
  assert.deepEqual(dragRelease({ days, a: days[6], z: days[0], inGrid: true, moved: true, ok: notPast }), { a: days[3], b: days[6] });
});

// ---------- (7) CSS ----------
test("(7) CSS: a soft selection patch, no text selection during a drag, decorative layers let the pointer through", () => {
  assert.match(css, /\.sch \.igt tbody tr:not\(\.mrow\) td\.c:is\(\.igdrag,\.sel\)\{background:color-mix\(in srgb,var\(--ac\) 14%,transparent\)/);
  assert.match(css, /\.sch \.iggrid\.igdragging,\.sch \.iggrid\.igdragging \*\{-webkit-user-select:none;user-select:none\}/);
  assert.match(css, /\.sch \.igt \.igpatch\{all:unset;[^}]*pointer-events:none\}/);
  assert.match(css, /\.sch \.igt \.ch>\.chig>\.chs\{[^}]*pointer-events:none\}/);
  assert.doesNotMatch(css, /td\.sel\{box-shadow:inset 0 0 0 3px/);
});

// ---------- every empty cell the person can plan shows it (kept) ----------
test("an empty cell is a button with the pointer and the patch exactly when the person can plan for that Ishanga", () => {
  assert.match(page, /const ck = !!x \|\| !!scx \|\| okFor\(p\);/);
  assert.match(page, /\$\{okFor\(p\) \? " cp" : ""\}/);
  assert.match(page, /\{okFor\(p\) && \(filled \? \(/);
  assert.match(css, /\.sch \.igt td\.c\{padding:4px;height:49px;cursor:default\}/);
  assert.match(css, /\.sch \.igt td\.c\.ck\{cursor:pointer\}/);
  assert.match(css, /td\.cp:not\(\.igfl\):hover \.igpatch/);
  assert.match(css, /td\.cp:not\(\.igfl\):focus-visible \.igpatch/);
});
test("a cell whose chip is hidden by the Filter is a plannable empty cell for someone who can plan", () => {
  assert.match(page, /if \(filled && !keep\(`\$\{p\.id\}\|\$\{d\}`\)\) return okFor\(p\) \? \(\s*<td key=\{p\.id\} data-t=\{p\.id\} className=\{`c free ck cp fh/);
  assert.match(page, /aria-label=\{`Add a plan on \$\{p\.name\}, \$\{short\(d\)\}\. A chip here is hidden by the filter`\}/);
  assert.match(page, /\) : <td key=\{p\.id\} data-t=\{p\.id\} className="c fo"/);
});
