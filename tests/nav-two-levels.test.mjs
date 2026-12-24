// The /scheduling menu, two levels: for every role the same pages are reachable as before the flattening; only the grouping changed.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canTemplates, isAdmin, isCentreOnly, isCreative, isCreativeCoordinator, isStaff } from "../lib/scheduling.ts";
import { navTree, reachable } from "../lib/navTree.ts";

const H = { isStaff, isAdmin, isCreative, isCreativeCoordinator, canTemplates, isCentreOnly };
const me = (roles, centre_ids = ["c1"]) => ({ email: "x@y.z", full_name: "X", roles, centre_ids });
const layout = readFileSync(new URL("../app/scheduling/layout.tsx", import.meta.url), "utf8");

/** The menu before (the layout's code up to this change): top items, the Calendars and More menus, the Settings tabs. */
function before(m) {
  const r = (x) => m.roles.includes(x);
  const out = [];
  const creative = isCreative(m), staff = isStaff(m), admin = isAdmin(m), cc = isCreativeCoordinator(m), centreOnly = isCentreOnly(m);
  const teamOnly = !staff && (creative || r("communication"));
  if (!teamOnly) out.push(...(centreOnly ? ["/scheduling", "/scheduling/venues", "/scheduling/contacts"] : ["/scheduling"]));
  if (staff) out.push("/scheduling/ishangas", "/scheduling/satsang", "/scheduling/share");
  if (creative || r("communication")) out.push("/scheduling/creatives");
  if (r("communication") || admin) out.push("/scheduling/communication");
  if (teamOnly && r("requester")) out.push("/scheduling");
  if (admin || r("communication")) out.push("/scheduling/people");
  if (staff || cc) out.push("/scheduling/settings/program-setup");
  if (cc) out.push("/scheduling/settings/custom-creatives");
  if (admin) out.push("/scheduling/settings/plan-labels", "/scheduling/settings/fees");
  if (staff) out.push("/scheduling/settings/ishanga-sync");
  if (canTemplates(m)) out.push("/scheduling/settings/templates");
  if (admin) out.push("/scheduling/settings/centres", "/scheduling/settings/venues", "/scheduling/settings/temples");
  if (m.roles.some((x) => x === "admin" || x === "scheduling" || x === "hatha_scheduling")) out.push("/scheduling/settings/institutions");
  if (staff) out.push("/scheduling/settings/short-links");
  if (staff || (!centreOnly && r("requester") && m.centre_ids.length > 0)) out.push("/scheduling/settings/contacts");
  if (cc) out.push("/scheduling/settings/source-files");
  return [...new Set(out)].sort();
}

const ROLES = ["admin", "scheduling", "hatha_scheduling", "web_update", "communication", "creative_coordinator", "creative_volunteer", "requester"];
const COMBOS = [...ROLES.map((r) => [r]), ["requester", "scheduling"], ["requester", "communication"], ["requester", "creative_volunteer"], ["communication", "creative_coordinator"], ["web_update", "communication"]];

test("every role reaches exactly the same pages as before", () => {
  for (const roles of COMBOS) for (const c of [["c1"], []]) {
    assert.deepEqual(reachable(navTree(me(roles, c), "/scheduling", H)), before(me(roles, c)), `${roles.join("+")} centres=${c.length}`);
  }
});

test("the new grouping: Calendars, Creatives, Communication and Settings hold what the mapping says", () => {
  const a = Object.fromEntries(navTree(me(["admin"]), "/scheduling", H).map((x) => [x.label, x.items.map((i) => i.label)]));
  assert.deepEqual(Object.keys(a), ["Home", "Calendars", "Creatives", "Communication", "Settings"]);
  assert.deepEqual(a.Calendars, ["Ishanga Calendar", "Satsang Ishanga Calendar", "Ishanga calendar sync", "Share upcoming programs"]);
  assert.deepEqual(a.Creatives, ["Creatives", "Custom creatives"]);
  assert.deepEqual(a.Communication, ["Communication", "Messages"]);
  assert.deepEqual(a.Settings, ["Team", "Program setup", "Plan labels", "Fees", "Places", "Website"]);
  assert.ok(!Object.values(a).flat().includes("Programs"));
});

test("an area shows only with an item in it; with one item it is a plain link (no sub-bar)", () => {
  const t = navTree(me(["communication"]), "/scheduling/creatives", H);
  assert.deepEqual(t.map((x) => [x.label, x.items.length]), [["Creatives", 1], ["Communication", 2], ["Settings", 1]]);
  const v = navTree(me(["creative_volunteer"]), "/scheduling", H);
  assert.deepEqual(v.map((x) => x.label), ["Creatives"]);
  assert.match(layout, /const sub = openArea && openArea\.items\.length > 1 \? openArea : null;/);
});

test("the open area and item are highlighted, deep links and detail pages included", () => {
  const open = (p, roles = ["admin"]) => { const t = navTree(me(roles), p, H); const a = t.find((x) => x.items.some((i) => i.on)); return [a?.label, a?.items.find((i) => i.on)?.label]; };
  assert.deepEqual(open("/scheduling/settings/templates"), ["Communication", "Messages"]);
  assert.deepEqual(open("/scheduling/settings/ishanga-sync"), ["Calendars", "Ishanga calendar sync"]);
  assert.deepEqual(open("/scheduling/settings/custom-creatives"), ["Creatives", "Custom creatives"]);
  assert.deepEqual(open("/scheduling/settings/fees"), ["Settings", "Fees"]);
  assert.deepEqual(open("/scheduling/settings/program-setup/edit"), ["Settings", "Program setup"]);
  assert.deepEqual(open("/scheduling/settings/temples"), ["Settings", "Places"]);
  assert.deepEqual(open("/scheduling/settings/source-files"), ["Settings", "Website"]);
  assert.deepEqual(open("/scheduling/ishangas"), ["Calendars", "Ishanga Calendar"]);
  assert.deepEqual(open("/scheduling/communication"), ["Communication", "Communication"]);
  assert.deepEqual(open("/scheduling"), ["Home", "Home"]);
  assert.deepEqual(open("/scheduling/settings/venues"), ["Settings", "Places"]);           // not the centre coordinator's Venues
  assert.deepEqual(open("/scheduling/venues", ["requester"]), ["Venues", "Venues"]);
});

test("never more than two levels: no dropdown menus; Places and Website pages are a filter inside the page", () => {
  assert.doesNotMatch(layout, /tmenu|tmbtn|aria-haspopup="menu" aria-expanded=\{tm/);
  assert.equal((layout.match(/role="tablist"/g) ?? []).length, 1);
  assert.match(layout, /<div className="seg setsec" role="group"/);
  assert.match(layout, /<span key=\{x\.href\} id="sch-tabs" className="tbslot" \/>/);
  for (const f of ["app/scheduling/communication/page.tsx", "app/scheduling/creatives/page.tsx", "app/scheduling/page.tsx"])
    assert.match(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), /document\.getElementById\("sch-tabs"\) \?\? document\.getElementById\("sch-tbar"\)/);
});

test("the centre coordinator's menu is untouched: Home, Venues, Contacts and the centre picker", () => {
  assert.deepEqual(navTree(me(["requester"], ["c1", "c2"]), "/scheduling", H).map((a) => a.label), ["Home", "Venues", "Contacts"]);
  assert.match(layout, /\{centreOnly && <CentrePicker className="ccp-d" \/>\}/);
});
