// Hatha Scheduling alone: only Hatha programs' requests, and no calendars (sql/191). Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CALENDAR_PAGES, canTemplates, hathaOnlyRoles, isAdmin, isCalendarPage, isCentreOnly, isCreative, isCreativeCoordinator, isHathaOnly, isHathaProgram, isStaff } from "../lib/scheduling.ts";
import { navTree, reachable } from "../lib/navTree.ts";

const H = { isStaff, isAdmin, isCreative, isCreativeCoordinator, canTemplates, isCentreOnly, isHathaOnly };
const me = (roles) => ({ email: "x@example.org", full_name: "X", roles, centre_ids: ["c1"] });
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const ROLES = ["admin", "scheduling", "hatha_scheduling", "web_update", "website_admin", "communication", "creative_coordinator", "creative_volunteer", "requester"];
/** A menu in words: "Home | Settings: Program setup, Places (Private institutions)". */
const menu = (roles) => navTree(me(roles), "/scheduling", H)
  .map((a) => (a.items.length === 1 && a.items[0].label === a.label ? a.label : `${a.label}: ${a.items.map((i) => (i.pages ? `${i.label} (${i.pages.map((p) => p.label).join(", ")})` : i.label)).join(", ")}`)).join(" | ");

test("every role's menu, printed; only Hatha Scheduling alone loses the Calendars area among the scheduling roles", (t) => {
  for (const roles of [...ROLES.map((r) => [r]), ["hatha_scheduling", "scheduling"], ["hatha_scheduling", "admin"]]) t.diagnostic(`${roles.join(" + ")} -> ${menu(roles)}`);
  const cal = (roles) => navTree(me(roles), "/scheduling", H).some((a) => a.key === "cal");
  assert.deepEqual(ROLES.filter((r) => cal([r])), ["admin", "scheduling", "web_update"]);
});

test("the Hatha-only menu, exactly", () => {
  assert.equal(menu(["hatha_scheduling"]), "Home | Settings: Program setup, Places (Private institutions), Website (Contacts)");
  assert.ok(!reachable(navTree(me(["hatha_scheduling"]), "/scheduling", H)).some(isCalendarPage));
});

test("with scheduling or admin nothing changes", () => {
  assert.equal(menu(["hatha_scheduling", "scheduling"]), menu(["scheduling"]));
  assert.equal(menu(["hatha_scheduling", "admin"]), menu(["admin"]));
  assert.equal(hathaOnlyRoles(["hatha_scheduling"]), true);
  for (const r of [["hatha_scheduling", "scheduling"], ["hatha_scheduling", "admin"], ["scheduling"], ["web_update"], [], null]) assert.equal(hathaOnlyRoles(r), false, String(r));
});

test("which programs are Hatha comes from Program setup's capabilities, never from a name", () => {
  const ps = [{ name: "Hatha Yoga", capabilities: ["Hatha teacher"] }, { name: "Sun practice", capabilities: ["hatha teacher", "IE"] }, { name: "Hatha talk", capabilities: ["IE"] }, { name: "Free Yoga", capabilities: null },
    { name: "Sun practice (Private institution)", capabilities: [] }];
  assert.equal(isHathaProgram("Hatha Yoga", ps), true);
  assert.equal(isHathaProgram("Hatha Yoga (Private institution)", ps), true);           // no row of its own: its base program
  assert.equal(isHathaProgram("Sun practice", ps), true);                               // added later in Settings
  assert.equal(isHathaProgram("Sun practice (Private institution)", ps), false);        // its own row decides
  for (const p of ["Hatha talk", "Free Yoga", "Unknown"]) assert.equal(isHathaProgram(p, ps), false, p);
  assert.doesNotMatch(src("lib/hathaPrograms.ts"), /Hatha Yoga/);
  assert.doesNotMatch(src("sql/191_hatha_scheduling_only_hatha_requests.sql").split("begin;")[1], /Hatha Yoga/);
});

test("the calendar pages show Not available by a link, and never load", () => {
  assert.deepEqual([...CALENDAR_PAGES].sort(), navTree(me(["scheduling"]), "/scheduling", H).find((a) => a.key === "cal").items.map((i) => i.href).sort());
  for (const p of CALENDAR_PAGES) assert.ok(isCalendarPage(p) && isCalendarPage(`${p}/x`), p);
  for (const p of ["/scheduling", "/scheduling/shared", "/scheduling/settings/institutions"]) assert.equal(isCalendarPage(p), false, p);
  assert.match(src("app/scheduling/layout.tsx"), /\{isHathaOnly\(me\) && isCalendarPage\(pathname\) \? <NotAvailableCard \/> : children\}/);
});

test("the calendar routes refuse a Hatha-only person", () => {
  assert.match(src("lib/ishangaServer.ts"), /canRead = \(c: Caller\) => c\.roles\.size > 0 && !hathaOnlyRoles\(c\.roles\);/);
  assert.match(src("app/api/ishanga-calendar/route.ts"), /!canRead\(c\)[\s\S]*!canMap\(c\)/);
  for (const r of ["planned", "sync"]) assert.match(src(`app/api/ishanga-calendar/${r}/route.ts`), /!canSync\(c\)/, r);   // scheduling and admin only
});

test("Home, the bell and edit keep to Hatha programs", () => {
  assert.match(src("app/scheduling/page.tsx"), /const list = hatha\?\.f \? all\.filter\(\(x\) => hatha\.f\(x\.program_name\)\) : all;/);
  assert.match(src("app/scheduling/page.tsx"), /hathaOnly && openId && !loading && !error && !rows\.some/);
  assert.match(src("app/scheduling/Bell.tsx"), /if \(mine && !mine\(h\.requests\.program_name\)\) return;/);
  assert.match(src("app/scheduling/[id]/edit/page.tsx"), /if \(gone\) return <HathaNotAvailable/);
});

test("New request offers other programs too, as the public link does; editing stays with Hatha programs", () => {
  const f = src("app/scheduling/RequestForm.tsx");
  assert.match(f, /hathaOnly \? isHathaProgram\(p\.name, programs\) \|\| \(!initial && p\.centre_requestable\) : staff \|\| p\.centre_requestable/);
  assert.match(f, /if \(open \|\| \(hathaOnly && !isHathaProgram\(program, programs\)\)\) \{\s*const r = await supabase\.rpc\("submit_open_request"/);
  for (const p of ["CustomCreativeForm", "RequestTabs"]) assert.doesNotMatch(src(`app/scheduling/${p}.tsx`), /hathaOnly/, p);
});

test("sql/191 narrows every request table with restrictive rules, guards changes, and says how to undo it", () => {
  const sql = src("sql/191_hatha_scheduling_only_hatha_requests.sql"), body = sql.split("begin;")[1].split("commit;")[0];
  for (const t of ["requests", "request_history", "request_ishangas", "request_sessions", "request_message_changes"]) assert.match(body, new RegExp(`create policy ${t}_hatha_only on public\\.${t} as restrictive for all to authenticated`), t);
  assert.match(body, /has_role\('hatha_scheduling'\) and not has_role\('scheduling'\) and not has_role\('admin'\)/);
  assert.match(body, /before delete or update of status, program_name/);
  assert.match(sql, /-- BEFORE YOU RUN IT: a read-only check/);
  assert.match(sql, /-- ROLLBACK/);
});

test("sql/192: Hatha Scheduling may publish a Hatha request only, and stops when a function is not as expected", () => {
  const sql = src("sql/192_hatha_scheduling_can_publish_hatha.sql"), body = sql.split("begin;")[1].split("commit;")[0];
  for (const f of ["publish_request", "sync_venue_from_request", "adopt_typed_venue"]) assert.match(body, new RegExp(`\\('${f}', true\\)`), f);
  assert.match(body, /has_role\(''hatha_scheduling''\) and public\.is_hatha_request\(p_request\)/);
  assert.match(body, /run sql\/191 first/);
  assert.match(sql, /-- ROLLBACK/);
});
