// The website admin role and the pages that replaced the old /admin site.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { navTree, reachable } from "../lib/navTree.ts";
import { canTemplates, isAdmin, isCentreOnly, isHathaOnly, isCreative, isCreativeCoordinator, isStaff, isWebsiteAdmin, isWebsiteOnly } from "../lib/scheduling.ts";
import { csvCell, parentChoices, programRows, sessionProblem, sessionViewFilter } from "../lib/website.ts";

const H = { isStaff, isAdmin, isCreative, isCreativeCoordinator, canTemplates, isCentreOnly, isHathaOnly };
const me = (roles, centre_ids = []) => ({ email: "x@example.org", full_name: "X", roles, centre_ids });
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const WEB = ["centre-images", "volunteering", "website-programs", "website-sessions"].map((x) => `/scheduling/settings/${x}`);

test("a website admin sees the four Website pages and nothing else; an admin has them too; no other role does", () => {
  assert.deepEqual(reachable(navTree(me(["website_admin"]), "/scheduling", H)), WEB);
  assert.equal(isWebsiteOnly(me(["website_admin"])), true);
  const admin = reachable(navTree(me(["admin"]), "/scheduling", H));
  for (const p of WEB) assert.ok(admin.includes(p), p);
  assert.equal(isWebsiteAdmin(me(["admin"])), true);
  for (const r of ["scheduling", "hatha_scheduling", "web_update", "communication", "creative_coordinator", "creative_volunteer", "requester"]) {
    assert.equal(isWebsiteAdmin(me([r])), false, r);
    const alone = reachable(navTree(me([r], ["c1"]), "/scheduling", H));
    assert.ok(!alone.some((p) => WEB.includes(p)), r);
    // Together with another role, both sets of pages are there.
    const both = reachable(navTree(me([r, "website_admin"], ["c1"]), "/scheduling", H));
    for (const p of WEB) assert.ok(both.includes(p), `${r} ${p}`);
    if (r !== "requester") for (const p of alone) assert.ok(both.includes(p), `${r} keeps ${p}`);
    assert.equal(isWebsiteOnly(me([r, "website_admin"])), false, r);
  }
});

test("every Website page opens for the website admin and is closed to other roles, typed addresses included", () => {
  const l = src("app/scheduling/settings/layout.tsx");
  const list = l.match(/const WEBSITE = \[([^\]]+)\]/)[1];
  for (const p of WEB) assert.ok(list.includes(`"${p.split("/").pop()}"`), p);
  assert.match(l, /WEBSITE\.some\(\(p\) => path\.startsWith\(p\)\) \? isWebsiteAdmin\(me\)/);
});

test("the row of Website pages shows even when Website is the only thing in Settings", () => {
  assert.match(src("app/scheduling/layout.tsx"), /const subPage = openArea\?\.items\.find/);
});

test("the old /admin site is gone, its addresses open the matching page, and creating a login still works", () => {
  for (const f of ["app/admin", "components/admin", "lib/admin-delete.ts", "app/api/admin/delete"]) assert.equal(existsSync(new URL(`../${f}`, import.meta.url)), false, f);
  assert.ok(existsSync(new URL("../app/api/admin/people-login/route.ts", import.meta.url)));
  assert.match(src("middleware.ts"), /matcher: \["\/api\/admin\/:path\*"\]/);
  const cfg = src("next.config.ts");
  for (const p of ["sessions", "programs", "cities", "venues", "contacts", "volunteering", ":path*"]) assert.ok(cfg.includes(`source: "/admin/${p}"`), p);
  for (const [, d] of cfg.matchAll(/destination: `\$\{s\}\/([a-z-]+)`/g)) assert.ok(existsSync(new URL(`../app/scheduling/settings/${d}/page.tsx`, import.meta.url)), d);
  assert.ok(cfg.indexOf('"/admin/:path*"') > cfg.indexOf('"/admin/volunteering"'));   // the catch-all is last
  const login = src("app/login/page.tsx");
  assert.doesNotMatch(login, /\/admin|@ishakerala/);
  assert.match(login, /router\.push\("\/scheduling"\);/);
  const walk = (d) => readdirSync(new URL(`../${d}`, import.meta.url)).flatMap((n) => (statSync(new URL(`../${d}/${n}`, import.meta.url)).isDirectory() ? walk(`${d}/${n}`) : [`${d}/${n}`]));
  for (const f of [...walk("app"), ...walk("components"), ...walk("lib")].filter((x) => /\.tsx?$/.test(x))) assert.doesNotMatch(src(f), /components\/admin|["'`]\/admin\/|api\/admin\/delete/, f);
});

test("the sign-in pages use the app's look, and never send a password in the address", () => {
  const login = src("app/login/page.tsx"), reset = src("app/reset-password/page.tsx");
  for (const x of [login, reset]) { assert.match(x, /<AuthShell title=/); assert.doesNotMatch(x, /rounded-|#1F2A63/); }
  assert.match(login, /<button type="submit" disabled=\{loading \|\| !ready\}>/);   // no sending the form before the page's own code runs
  assert.match(src("app/AuthShell.tsx"), /useSyncExternalStore\(never, \(\) => true, \(\) => false\)/);
  assert.match(src("components/public/PublicHeader.tsx"), /pathname === "\/login" \|\| pathname === "\/reset-password"/);
});

test("sql/186: narrows by role, drops no existing rule, and keeps request sessions for the request", () => {
  const q = src("sql/186_website_admin_role.sql");
  assert.match(q, /^begin;$/m); assert.match(q, /^commit;$/m); assert.match(q, /not p\.prosecdef/);
  const made = new Set([...q.matchAll(/create policy (\w+)/g)].map((m) => m[1]));
  for (const [, n] of q.matchAll(/drop policy if exists (\w+)/g)) assert.ok(made.has(n), `${n} is one of its own`);
  for (const n of made) assert.ok(q.includes(`drop policy if exists ${n} on`), `${n} can be run again`);
  for (const t of ["programs", "sessions"]) for (const c of ["insert", "update", "delete"]) assert.match(q, new RegExp(`create policy ${t}_only_web_${c} on public\\.${t} as restrictive for ${c} to anon, authenticated`));
  for (const c of ["update", "delete"]) assert.match(q, new RegExp(`sessions_only_web_${c}[^;]*not exists \\(select 1 from public\\.request_sessions rs where rs\\.session_id = sessions\\.id\\)`));
  assert.doesNotMatch(q, /volunteering_\w+ on public\.volunteering_interests[^;]*for insert/);   // the public form is not touched
  assert.match(q, /else true end/);   // every other storage folder is as before
});

test("sessions: the two views together list every session once", () => {
  assert.equal(sessionViewFilter(true, "2026-12-24"), "end_date.lt.2026-12-24,and(end_date.is.null,start_date.lt.2026-12-24)");
  assert.equal(sessionViewFilter(false, "2026-12-24"), "start_date.gte.2026-12-24,start_date.is.null,end_date.gte.2026-12-24");
});

test("session form: what it refuses", () => {
  const ok = { id: null, program: "p", city: "", venue: "v", contact: "", start: "2027-01-10", end: "", from: "", to: "", language: "", published: false, reg: false, link: "", walkin: false };
  assert.equal(sessionProblem(ok), null);
  assert.match(sessionProblem({ ...ok, venue: "" }), /program and a venue/);
  assert.match(sessionProblem({ ...ok, start: "" }), /start date/);
  assert.match(sessionProblem({ ...ok, end: "2027-01-09" }), /before the start/);
  assert.match(sessionProblem({ ...ok, from: "10:00", to: "09:00" }), /end time/);
  assert.equal(sessionProblem({ ...ok, end: "2027-01-12", from: "18:00", to: "09:00" }), null);   // several days
  assert.match(sessionProblem({ ...ok, reg: true, link: "javascript:alert(1)" }), /https/);
  assert.equal(sessionProblem({ ...ok, reg: true, link: "https://example.org/x" }), null);
});

test("programs: nested order, no program hidden, and no loops offered", () => {
  const p = (id, name, parent_id = null) => ({ id, name, parent_id });
  const all = [p("b", "B"), p("a", "A"), p("a1", "Z in A", "a"), p("a2", "Deep", "a1"), p("o", "Orphan", "gone"), p("x", "X", "y"), p("y", "Y", "x")];
  assert.deepEqual(programRows(all).map((r) => `${r.p.id}${r.depth}`), ["a0", "a11", "a22", "b0", "o0", "x0", "y1"]);
  assert.deepEqual(parentChoices(all, "a").map((r) => r.id), ["b", "o", "x", "y"]);
  assert.equal(parentChoices(all, null).length, all.length);
});

test("download: quotes and formulas in the public form's text are made safe", () => {
  assert.equal(csvCell('a "b", c'), '"a ""b"", c"');
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell("9876543210"), '"9876543210"');
});
