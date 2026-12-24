// Drag to plan on the Ishanga calendar: the pure rules (lib/ishangaSheet.ts) and how the page and CSS wire them.
// The live gestures (real and script-made pointer events in a browser) were checked by hand; this repo has no Playwright or jsdom.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dragColumns, dragRelease, dragSpan, dragStarts, edgeScroll } from "../lib/ishangaSheet.ts";

const page = readFileSync(new URL("../app/scheduling/ishangas/page.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/scheduling/sheets.css", import.meta.url), "utf8");
const days = ["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09"];
const ids = ["anup", "bhadra", "devi", "ravi", "priya"];
const all = () => true;
const startBlock = page.slice(page.indexOf("const startDrag ="), page.indexOf("const pressFocus ="));

// ---------- down and up a column ----------
test("dragging down 2, 5 and 7 days selects exactly that run", () => {
  assert.deepEqual(dragSpan(days, days[0], days[1], all), { a: days[0], b: days[1] });
  assert.deepEqual(dragSpan(days, days[1], days[5], all), { a: days[1], b: days[5] });
  assert.deepEqual(dragSpan(days, days[2], days[8], all), { a: days[2], b: days[8] });
});
test("dragging upward gives the same run, earliest day first", () => {
  assert.deepEqual(dragSpan(days, days[6], days[2], all), { a: days[2], b: days[6] });
});

// ---------- sideways along a row, and rectangles ----------
test("row-wise: dragging right or left selects every Ishanga between, in grid order", () => {
  assert.deepEqual(dragColumns(ids, "anup", "ravi", all), ["anup", "bhadra", "devi", "ravi"]);
  assert.deepEqual(dragColumns(ids, "ravi", "bhadra", all), ["bhadra", "devi", "ravi"]);
  assert.deepEqual(dragColumns(ids, "devi", "devi", all), ["devi"]);
  assert.deepEqual(dragColumns(ids, "devi", "not-shown", all), ["devi"]);
});
test("row-wise: Ishangas the person cannot plan for are skipped, never a stop; none when the pressed one cannot be planned", () => {
  const ok = (id) => id !== "devi";
  assert.deepEqual(dragColumns(ids, "anup", "priya", ok), ["anup", "bhadra", "ravi", "priya"]);
  assert.deepEqual(dragColumns(ids, "devi", "priya", ok), []);
});
test("a rectangle: the release plans the days top to bottom for every Ishanga left to right (several people in the editor)", () => {
  assert.match(page, /const people = c \? dragColumns\(ids, p0\.id, c\.t, okCol\)\.map\(\(id\) => who\.get\(id\)\?\.name \?\? ""\)\.filter\(Boolean\) : \[\];/);
  assert.match(page, /openNew\(\{ p: people\[0\], ps: people, a: fin\.a, b: fin\.b, touched: true \}\);/);
  assert.match(page, /people: o \? \(o\.ps\?\.length \? o\.ps : \[o\.p\]\) : \[\]/, "the editor opens with every selected Ishanga");
  assert.match(page, /const inSel = sel && \(sel\.ps \? sel\.ps\.includes\(p\.name\) : sel\.p === p\.name\) && d >= sel\.a && d <= sel\.b;/, "the open editor's cells stay marked for every Ishanga");
  assert.match(startBlock, /if \(r\.d >= run!\.a && r\.d <= run!\.b\) cols\.forEach\(\(id\) => \{ const c = cellIn\(r, id\); if \(c\) \{ c\.classList\.add\("igdrag"\)/);
});

// ---------- starting ----------
test("a drag starts on an empty cell, a sheet chip or the free area under an app chip; never on an app chip itself", () => {
  assert.equal(dragStarts({ canPlan: true, hasApp: false, onChip: false }), true);   // empty cell
  assert.equal(dragStarts({ canPlan: true, hasApp: false, onChip: true }), true);    // a sheet-only chip
  assert.equal(dragStarts({ canPlan: true, hasApp: true, onChip: false }), true);    // free area under an app chip
  assert.equal(dragStarts({ canPlan: true, hasApp: true, onChip: true }), false);    // the app chip: a click opens it
  assert.equal(dragStarts({ canPlan: false, hasApp: false, onChip: false }), false); // cannot plan for this Ishanga
});

// ---------- the release finishes the drag, from the cell ----------
test("a release on another day finishes the run even with no move in between (press 23 Dec, release 24 Dec)", () => {
  assert.deepEqual(dragRelease({ days, a: days[0], z: days[1], inGrid: true, moved: false, ok: all }), { a: days[0], b: days[1] });
  assert.deepEqual(dragRelease({ days, a: days[0], z: days[4], inGrid: true, moved: false, ok: all }), { a: days[0], b: days[4] });
  assert.deepEqual(dragRelease({ days, a: days[6], z: days[2], inGrid: true, moved: true, ok: all }), { a: days[2], b: days[6] });
});
test("a press and release on the same cell with no move is a plain click (the cell's click plans it); after a move it is the run", () => {
  assert.equal(dragRelease({ days, a: days[3], z: days[3], inGrid: true, moved: false, ok: all }), null);
  assert.deepEqual(dragRelease({ days, a: days[3], z: days[3], inGrid: true, moved: true, ok: all }), { a: days[3], b: days[3] });
  // the same day on another Ishanga counts as a change (a row-wise release with no move)
  assert.match(page, /const changed = !!c && \(c\.d !== a \|\| c\.t !== p0\.id\);/);
});
test("releasing outside the grid or on no cell cancels", () => {
  assert.equal(dragRelease({ days, a: days[0], z: days[4], inGrid: false, moved: true, ok: all }), null);
  assert.equal(dragRelease({ days, a: days[0], z: null, inGrid: true, moved: true, ok: all }), null);
});
test("wiring: pointer and mouse events; the release (not the click) finishes; the next click is ignored; Escape and a lost release cancel", () => {
  assert.match(page, /<div className="iggrid" ref=\{gridRef\} onPointerDown=\{startDrag\} onMouseDown=\{pressFocus\}/);
  assert.match(page, /const pressFocus = \(e: React\.MouseEvent<HTMLDivElement>\) => \{ if \(!drag\.current\) startDrag\(e\); if \(drag\.current\) e\.preventDefault\(\); \};/, "mouse events alone also start a drag");
  assert.match(startBlock, /ne\.pointerType === "touch" \|\| ne\.sourceCapabilities\?\.firesTouchEvents\) return;/, "touch keeps its tap; no drag from touch");
  assert.match(startBlock, /for \(const k of \["pointermove", "mousemove"\]\) document\.addEventListener\(k, move as EventListener\);/);
  assert.match(startBlock, /for \(const k of \["pointerup", "mouseup"\]\) document\.addEventListener\(k, up as EventListener\);/);
  assert.match(startBlock, /document\.addEventListener\("pointercancel", end\); document\.addEventListener\("keydown", key, true\); window\.addEventListener\("blur", end\);/);
  assert.match(startBlock, /if \(ev\.isTrusted && !\(ev\.buttons & 1\)\) return end\(\);/, "only a real move with the button up is a lost release");
  assert.match(startBlock, /const key = \(ev: KeyboardEvent\) => \{ if \(ev\.key !== "Escape"\) return; ev\.preventDefault\(\); end\(\); \};/);
  // the cell comes from the event's own target cell (data-d, data-t), else the position at that moment
  assert.match(startBlock, /const c = \(ev\.target as HTMLElement \| null\)\?\.closest\?\.<HTMLElement>\("td\.c\[data-t\]"\);/);
  assert.match(startBlock, /if \(c && cd && grid\.contains\(c\)\) return \{ d: cd, t: c\.dataset\.t as string \};/);
  assert.match(startBlock, /const fin = dragRelease\(\{ days, a, z: c\?\.d \?\? null, inGrid: onGrid && !!c, moved: moved \|\| changed, ok: okDay \}\);/);
  assert.match(startBlock, /sup\.current = true; setTimeout\(\(\) => \(sup\.current = false\), 0\);/);
  // every exit clears every mark and the label
  assert.match(startBlock, /marked\.forEach\(\(c\) => c\.classList\.remove\("igdrag"\)\); marked = \[\]; tip\.remove\(\); grid\.classList\.remove\("igdragging"\);/);
  assert.doesNotMatch(page, /addEventListener\("click"/, "nothing finishes on click");
  assert.doesNotMatch(page, /onMouseEnter=\{[^}]*drag\.current/);
});

// ---------- no scroll or jump ----------
test("auto-scroll only within 24px of an edge (under the header, right of the date column), or past it", () => {
  assert.ok(edgeScroll(95, 100, 600) < 0);
  assert.ok(edgeScroll(110, 100, 600) < 0);
  assert.equal(edgeScroll(125, 100, 600), 0);
  assert.ok(edgeScroll(640, 100, 600) > 0);
  assert.ok(edgeScroll(590, 100, 600) > 0);
  assert.equal(edgeScroll(575, 100, 600), 0);
  assert.equal(edgeScroll(350, 100, 600), 0);
  assert.ok(Math.abs(edgeScroll(-500, 100, 600)) <= 18 && edgeScroll(5000, 100, 600) <= 18);
});
test("the grid scrolls only in a drag that has moved, once the pointer has stayed at the edge; a press never scrolls or focuses", () => {
  assert.match(startBlock, /const vy = moved \? edgeScroll\(y, b\.top, b\.bottom\) : 0, vx = moved \? edgeScroll\(x, b\.left, b\.right\) : 0;/);
  assert.match(startBlock, /else if \(now - edgeSince > 250\) \{ grid\.scrollTop \+= vy; grid\.scrollLeft \+= vx;/);
  assert.doesNotMatch(startBlock, /\.focus\(|scrollIntoView|scrollTo\(/);
});

// ---------- days and people that may not be planned ----------
test("a day before today ends the run at the last allowed day, without an error; chips never stop it", () => {
  const notPast = (d) => d >= days[3];
  assert.deepEqual(dragSpan(days, days[6], days[0], notPast), { a: days[3], b: days[6] });
  assert.equal(dragSpan(days, days[0], days[4], notPast), null, "a press on a day that may not be planned starts nothing");
  assert.match(startBlock, /const okDay = \(d: string\) => d >= today, okCol = \(id: string\) => okFor\(who\.get\(id\)\);/, "days: only the date; Ishangas: only permission; never what a cell holds");
  assert.match(startBlock, /dragStarts\(\{ canPlan: okFor\(p0\), hasApp: td\.classList\.contains\("has"\), onChip: !!el\.closest\("\.ch"\) \}\)/);
});

// ---------- what the person sees ----------
test("CSS: a '+' in the hover patch, a label beside the pointer while dragging, a soft selection patch, no text selection", () => {
  assert.match(css, /\.sch \.igt \.igpatch::before\{content:"";[^}]*height:min\(14px,calc\(100% - 2px\)\);aspect-ratio:1\/1;/);
  assert.match(css, /mask:url\("data:image\/svg\+xml,[^"]*M7 2v10M2 7h10/);
  assert.match(css, /\.sch \.igdragtip\{position:fixed;z-index:60;pointer-events:none;/);
  assert.match(startBlock, /tip\.textContent = run \? `\$\{rng\(run\.a, run\.b\)\} · \$\{n\} day\$\{n === 1 \? "" : "s"\} · \$\{cols\.length === 1 \? who\.get\(cols\[0\]\)\?\.name \?\? "" : `\$\{cols\.length\} Ishangas`\}` : "";/);
  assert.match(css, /\.sch \.igt tbody tr:not\(\.mrow\) td\.c:is\(\.igdrag,\.sel\)\{background:color-mix\(in srgb,var\(--ac\) 14%,transparent\)/);
  assert.match(css, /\.sch \.iggrid\.igdragging,\.sch \.iggrid\.igdragging \*\{-webkit-user-select:none;user-select:none\}/);
  assert.match(css, /\.sch \.igt \.igpatch\{all:unset;[^}]*pointer-events:none\}/);
});
test("an empty cell is a button with the pointer and the patch exactly when the person can plan for that Ishanga", () => {
  assert.match(page, /const ck = !!x \|\| !!scx \|\| okFor\(p\);/);
  assert.match(page, /\{okFor\(p\) && \(filled \? \(/);
  assert.match(css, /\.sch \.igt td\.c\.ck\{cursor:pointer\}/);
  assert.match(css, /td\.cp:not\(\.igfl\):hover \.igpatch/);
  assert.match(page, /if \(filled && !keep\(`\$\{p\.id\}\|\$\{d\}`\)\) return okFor\(p\) \? \(\s*<td key=\{p\.id\} data-t=\{p\.id\} className=\{`c free ck cp fh/);
});
