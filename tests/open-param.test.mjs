// ?open= on /scheduling, Venues and the centre coordinator's Requests: only a request or venue id (uuid) may reach a database filter.
// A link like /scheduling?open=requests&t=req once put "id.eq.requests" into the list query; the database answered 400 and the whole
// list stayed on "Loading…" (Overview showed zeros). Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isUuid } from "../lib/scheduling.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("isUuid accepts ids and rejects area names, empty and junk", () => {
  assert.equal(isUuid("ec5da546-2516-4ca3-ba11-7897e907f128"), true);
  assert.equal(isUuid("EC5DA546-2516-4CA3-BA11-7897E907F128"), true);
  for (const s of ["requests", "req", "", null, undefined, "ec5da546-2516-4ca3-ba11-7897e907f12", "ec5da546_2516_4ca3_ba11_7897e907f128", "1,id.eq.x"]) assert.equal(isUuid(s), false, String(s));
});

test("the list query adds the opened id only when it is a uuid", () => {
  const p = src("app/scheduling/page.tsx");
  assert.match(p, /isUuid\(oid\) \? `,id\.eq\.\$\{oid\}`/);
  assert.doesNotMatch(p, /\/\^\[\\w-\]\+\$\/\.test\(oid\)/);
});

test("a failed list load shows an error line with Retry, never endless Loading or zero counts", () => {
  const p = src("app/scheduling/page.tsx");
  assert.match(p, /console\.error\("Requests did not load:"/);
  assert.match(p, /Requests could not be loaded: \{error\}/);
  assert.match(p, />Retry<\/button>/);
  // the error branch comes before the Loading and Overview branches
  const i = p.indexOf("Requests could not be loaded"), j = p.lastIndexOf('<p className="sub">Loading…</p> : tab === "dash"');
  assert.ok(i > 0 && j > i);
});

test("coordinator Requests and Venues deep links use the same check", () => {
  for (const f of ["app/scheduling/CentreRequests.tsx", "app/scheduling/venues/page.tsx"]) {
    const s = src(f);
    assert.match(s, /if \(!isUuid\(openId\)\) \{ setGone\(true\); return; \}/, f);
  }
});
