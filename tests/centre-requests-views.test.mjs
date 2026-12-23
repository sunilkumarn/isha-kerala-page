// The centre coordinator's Requests list: "Upcoming and recent" and "Past", filtered and paged in the database query.
// The filters are the real strings the page sends; a small evaluator below applies them the way PostgREST does, so the edge cases
// (ends today, ended exactly 14 days ago, no dates, cancelled, 100 rows paged by 30, another centre) run against them.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RECENT_DAYS, afterFilter, isoAddDays, recentFrom, viewFilter } from "../lib/scheduling.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const list = src("app/scheduling/CentreRequests.tsx");
const choice = src("app/scheduling/CentreChoice.tsx");
const css = src("app/scheduling/scheduling.css");
const TODAY = "2027-03-20";

// ---- a tiny PostgREST logical-filter evaluator: and(…), or(…), col.op.val, col.not.op.val ----
function split(s) { const out = []; let d = 0, cur = ""; for (const ch of s) { if (ch === "(") d++; if (ch === ")") d--; if (ch === "," && d === 0) { out.push(cur); cur = ""; } else cur += ch; } if (cur) out.push(cur); return out; }
function evalItem(it, row) {
  const m = /^(and|or)\((.*)\)$/.exec(it);
  if (m) { const parts = split(m[2]).map((x) => evalItem(x, row)); return m[1] === "and" ? parts.every(Boolean) : parts.some(Boolean); }
  const [col, ...rest] = it.split(".");
  let neg = false; if (rest[0] === "not") { neg = true; rest.shift(); }
  const [op, ...v] = rest; const val = v.join("."); const x = row[col];
  let r;
  if (op === "is") r = val === "null" ? x == null : false;
  else if (x == null) r = false;   // a comparison with null is never true in SQL
  else r = op === "eq" ? x === val : op === "gt" ? x > val : op === "gte" ? x >= val : op === "lt" ? x < val : op === "lte" ? x <= val : (() => { throw new Error(op); })();
  return neg ? !r : r;
}
// What readPage asks for: this centre, not Archived or Central, the view's dates, after the last row; newest first; n rows.
function query(rows, cid, view, n, after) {
  const f = `and(or(${viewFilter(view, TODAY)})${after ? `,or(${afterFilter(after)})` : ""})`;
  return rows.filter((r) => r.city_id === cid && !["Archived", "Central"].includes(r.status) && evalItem(f, r))
    .sort((a, b) => (a.start_date === b.start_date ? 0 : a.start_date == null ? -1 : b.start_date == null ? 1 : a.start_date < b.start_date ? 1 : -1) || (a.id < b.id ? 1 : -1))
    .slice(0, n);
}
const d = (n) => isoAddDays(TODAY, n);
const R = (id, start, end, o = {}) => ({ id: String(id).padStart(4, "0"), city_id: "c1", status: "Submitted", start_date: start, end_date: end, ...o });
const inView = (r, view) => query([r], "c1", view, 5).length === 1;

test("the window is one constant, used through recentFrom", () => {
  assert.equal(RECENT_DAYS, 14);
  assert.equal(recentFrom(TODAY), d(-14));
  // No other copy of the number on these screens.
  for (const s of [list, choice]) assert.doesNotMatch(s, /\b14\b/);
  assert.match(list, /Programs that ended more than \$\{RECENT_DAYS\} days ago/);
});

test("Upcoming and recent: ends today or later, ended in the last 14 days, or has no date; Past: the rest", () => {
  const cases = [
    [R(1, d(0), null), "current", "a one-day program today"],
    [R(2, d(-3), d(0)), "current", "a program ending today"],
    [R(3, d(-20), d(-14)), "current", "ended exactly 14 days ago"],
    [R(4, d(-14), null), "current", "a one-day program exactly 14 days ago"],
    [R(5, d(-20), d(-15)), "past", "ended 15 days ago"],
    [R(6, d(-15), null), "past", "a one-day program 15 days ago"],
    [R(7, null, null), "current", "a request without dates"],
    [R(8, d(30), d(36)), "current", "a future program"],
    [R(9, d(-5), null, { status: "Cancelled" }), "current", "a cancelled recent program"],
    [R(10, d(-40), d(-38), { status: "Cancelled" }), "past", "a cancelled old program"],
  ];
  for (const [r, want, why] of cases) {
    assert.equal(inView(r, want), true, `${why} is in ${want}`);
    assert.equal(inView(r, want === "past" ? "current" : "past"), false, `${why} is only in ${want}`);
  }
});

test("100 requests page by 30 with keyset paging: every row once, newest first, undated first", () => {
  const rows = Array.from({ length: 100 }, (_, i) => R(i + 1, i % 10 === 0 ? null : d(60 - Math.floor(i / 2)), null));   // ties on the same day, ten undated
  const views = { current: rows.filter((r) => inView(r, "current")), past: rows.filter((r) => inView(r, "past")) };
  assert.equal(views.current.length + views.past.length, 100);
  for (const view of ["current", "past"]) {
    const got = []; let after;
    for (let i = 0; i < 10; i++) {
      const pg = query(rows, "c1", view, 30, after);
      got.push(...pg);
      if (pg.length < 30) break;
      after = pg[pg.length - 1];
    }
    assert.equal(got.length, views[view].length, view);
    assert.equal(new Set(got.map((r) => r.id)).size, got.length, `${view}: no row twice`);
    for (let i = 1; i < got.length; i++) {
      const [a, b] = [got[i - 1], got[i]];
      const ok = a.start_date === b.start_date ? a.id > b.id : a.start_date == null || (b.start_date != null && a.start_date > b.start_date);
      assert.ok(ok, `${view}: order at ${i}`);
    }
  }
  assert.equal(query(rows, "c1", "current", 30).length, 30);
});

test("another centre's requests are never returned, and the rows are filtered in the query", () => {
  const rows = [R(1, d(1), null), R(2, d(1), null, { city_id: "c2" }), R(3, d(-30), null, { city_id: "c2" })];
  assert.deepEqual(query(rows, "c1", "current", 30).map((r) => r.id), ["0001"]);
  assert.deepEqual(query(rows, "c1", "past", 30), []);
  assert.match(list, /\.eq\("city_id", cid\)\s*\.not\("status", "in", "\(Archived,Central\)"\)\s*\.or\(`and\(or\(\$\{viewFilter\(view, todayIst\(\)\)\}\)/);
  assert.match(list, /\.order\("start_date", \{ ascending: false, nullsFirst: true \}\)\.order\("id", \{ ascending: false \}\)\s*\.limit\(n\)/);
  assert.doesNotMatch(list, /\.range\(|\.offset\(/);
});

test("the toggle: in the address only, Past read only when opened, each view cached, empty states", () => {
  assert.match(list, /const view: ListView = sp\.get\("view"\) === "past" \? "past" : "current";/);
  assert.match(list, /u\.searchParams\.set\("view", "past"\); else u\.searchParams\.delete\("view"\)/);
  assert.doesNotMatch(list, /localStorage|sessionStorage/);
  assert.match(list, /const k = \(c: string\) => `\$\{who\}\|\$\{view\}\|\$\{c\}`;/);
  assert.match(list, /\}, \[ready, cid, who, view, fetchFirst\]\);/);
  assert.match(list, />Upcoming and recent<\/button>/);
  assert.match(list, />Past<\/button>/);
  assert.match(list, /past \? "No past requests\." : "No upcoming requests\. Use “New request” to raise one\."/);
  // The picker keeps ?view (it rewrites only ?centre on the current address), so switching centre while on Past stays on Past.
  assert.match(choice, /if \(id\) u\.searchParams\.set\("centre", id\); else u\.searchParams\.delete\("centre"\);/);
  assert.match(css, /\.sch\.cco \.pghd\.ccrh\{[^}]*flex-wrap:wrap/);   // the toggle sits at the end of the greeting line, wrapping under the subtitle on a phone
  assert.match(css, /\.sch \.ccvt button\{min-height:32px/);
});
