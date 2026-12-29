// The /scheduling menu, two levels: for every role the same pages are reachable as before the flattening; only the grouping changed.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canTemplates, isAdmin, isCentreOnly, isHathaOnly, isCreative, isCreativeCoordinator, isStaff } from "../lib/scheduling.ts";
import { navTree, reachable } from "../lib/navTree.ts";

const H = { isStaff, isAdmin, isCreative, isCreativeCoordinator, canTemplates, isCentreOnly, isHathaOnly };
const me = (roles, centre_ids = ["c1"]) => ({ email: "x@y.z", full_name: "X", roles, centre_ids });
const layout = readFileSync(new URL("../app/scheduling/layout.tsx", import.meta.url), "utf8");

const WEB = ["/scheduling/settings/website-sessions", "/scheduling/settings/website-programs", "/scheduling/settings/centre-images", "/scheduling/settings/volunteering"];
/** The menu before (the layout's code up to this change): top items, the Calendars and More menus, the Settings tabs. */
function before(m) {
  const r = (x) => m.roles.includes(x);
  const out = [];
  const creative = isCreative(m), staff = isStaff(m), admin = isAdmin(m), cc = isCreativeCoordinator(m), centreOnly = isCentreOnly(m);
  const teamOnly = !staff && (creative || r("communication"));
  if (!teamOnly) out.push(...(centreOnly ? ["/scheduling", "/scheduling/venues", "/scheduling/contacts"] : ["/scheduling"]));
  const hatha = isHathaOnly(m);   // Hatha Scheduling alone: no calendars and no short links, since sql/191
  if (staff && !hatha) out.push("/scheduling/ishangas", "/scheduling/satsang", "/scheduling/share");
  if (admin || r("scheduling")) out.push("/scheduling/program-calendar", "/scheduling/people");   // the Program calendar, and People for its volunteers (sql/202)
  if (creative || r("communication")) out.push("/scheduling/creatives");
  if (r("communication") || admin) out.push("/scheduling/communication");
  if (admin) out.push("/scheduling/mandala", "/scheduling/settings/mandala");
  if (admin || r("communication") || (r("requester") && m.centre_ids.length)) out.push("/scheduling/groups");   // WhatsApp groups
  if (teamOnly && r("requester")) out.push("/scheduling");
  if (admin || r("communication")) out.push("/scheduling/people");
  if (staff || cc) out.push("/scheduling/settings/program-setup");
  if (cc) out.push("/scheduling/settings/custom-creatives");
  if (admin) out.push("/scheduling/settings/plan-labels", "/scheduling/settings/fees");
  if (staff && !hatha) out.push("/scheduling/settings/ishanga-sync");
  if (canTemplates(m)) out.push("/scheduling/settings/templates");
  if (admin) out.push("/scheduling/settings/centres", "/scheduling/settings/venues", "/scheduling/settings/boarding-points", "/scheduling/settings/temples");
  if (m.roles.some((x) => x === "admin" || x === "scheduling" || x === "hatha_scheduling")) out.push("/scheduling/settings/institutions");
  if (staff && !hatha) out.push("/scheduling/settings/short-links");
  if (staff || (!centreOnly && r("requester") && m.centre_ids.length > 0)) out.push("/scheduling/settings/contacts");
  if (cc) out.push("/scheduling/settings/source-files");
  if (admin) out.push(...WEB);   // the old /admin site's pages, moved here
  return [...new Set(out)].sort();
}

const ROLES = ["admin", "scheduling", "hatha_scheduling", "web_update", "communication", "creative_coordinator", "creative_volunteer", "requester"];
const COMBOS = [...ROLES.map((r) => [r]), ["requester", "scheduling"], ["requester", "communication"], ["requester", "creative_volunteer"], ["communication", "creative_coordinator"], ["web_update", "communication"], ["hatha_scheduling", "scheduling"], ["hatha_scheduling", "admin"]];

test("every role reaches exactly the same pages as before (Hatha Scheduling alone: without the calendars and short links)", () => {
  for (const roles of COMBOS) for (const c of [["c1"], []]) {
    assert.deepEqual(reachable(navTree(me(roles, c), "/scheduling", H)), before(me(roles, c)), `${roles.join("+")} centres=${c.length}`);
  }
});

test("the new grouping: Calendars, Creatives, Communication and Settings hold what the mapping says", () => {
  const a = Object.fromEntries(navTree(me(["admin"]), "/scheduling", H).map((x) => [x.label, x.items.map((i) => i.label)]));
  assert.deepEqual(Object.keys(a), ["Home", "Calendars", "Creatives", "Communication", "Groups", "Settings"]);
  assert.deepEqual(a.Groups, ["Mandala Home", "Groups"]);
  assert.deepEqual(a.Calendars, ["Ishanga Calendar", "Program Calendar", "Satsang Ishanga Calendar", "Ishanga calendar sync", "Share upcoming programs"]);
  assert.deepEqual(a.Creatives, ["Dashboard", "To make", "Assigned", "Under review", "Approved", "Cancelled", "Custom creatives"]);
  assert.deepEqual(a.Communication, ["Dashboard", "Central creatives", "Messages"]);
  assert.deepEqual(a.Settings, ["Team", "Program setup", "Plan labels", "Fees", "Mandala", "Places", "Website"]);
  assert.ok(!Object.values(a).flat().includes("Programs"));
});

test("an area shows only with an item in it; with one item it is a plain link (no sub-bar)", () => {
  const t = navTree(me(["communication"]), "/scheduling/creatives", H);
  assert.deepEqual(t.map((x) => [x.label, x.items.length]), [["Creatives", 1], ["Communication", 3], ["Groups", 1], ["Settings", 1]]);
  const v = navTree(me(["creative_volunteer"]), "/scheduling", H);
  assert.deepEqual(v.map((x) => x.label), ["Creatives"]);
  assert.match(layout, /const sub = openArea && openArea\.items\.length > 1 \? openArea : null;/);
});

test("the open area and item are highlighted, deep links and detail pages included", () => {
  const open = (p, roles = ["admin"]) => { const [path, q = ""] = p.split("?"); const t = navTree(me(roles), path, H, q); const a = t.find((x) => x.items.some((i) => i.on)); return [a?.label, a?.items.filter((i) => i.on).map((i) => i.label).join("+")]; };
  assert.deepEqual(open("/scheduling/settings/templates"), ["Communication", "Messages"]);
  assert.deepEqual(open("/scheduling/settings/ishanga-sync"), ["Calendars", "Ishanga calendar sync"]);
  assert.deepEqual(open("/scheduling/settings/custom-creatives"), ["Creatives", "Custom creatives"]);
  assert.deepEqual(open("/scheduling/settings/fees"), ["Settings", "Fees"]);
  assert.deepEqual(open("/scheduling/settings/program-setup/edit"), ["Settings", "Program setup"]);
  assert.deepEqual(open("/scheduling/settings/temples"), ["Settings", "Places"]);
  assert.deepEqual(open("/scheduling/settings/source-files"), ["Settings", "Website"]);
  assert.deepEqual(open("/scheduling/ishangas"), ["Calendars", "Ishanga Calendar"]);
  assert.deepEqual(open("/scheduling/communication"), ["Communication", "Dashboard"]);
  assert.deepEqual(open("/scheduling/communication?tab=central"), ["Communication", "Central creatives"]);
  assert.deepEqual(open("/scheduling/creatives"), ["Creatives", "Dashboard"]);
  assert.deepEqual(open("/scheduling/creatives?t=review&q=Kollam"), ["Creatives", "Under review"]);   // other filters in the address do not matter
  assert.deepEqual(open("/scheduling/creatives", ["creative_volunteer"]), ["Creatives", "Creatives"]);
  assert.deepEqual(open("/scheduling/mandala"), ["Groups", "Mandala Home"]);
  assert.deepEqual(open("/scheduling/groups?t=Mandala"), ["Groups", "Groups"]);
  assert.deepEqual(open("/scheduling/groups", ["requester"]), ["My groups", "My groups"]);
  assert.deepEqual(open("/scheduling"), ["Home", "Home"]);
  assert.deepEqual(open("/scheduling/settings/venues"), ["Settings", "Places"]);           // not the centre coordinator's Venues
  assert.deepEqual(open("/scheduling/venues", ["requester"]), ["Venues", "Venues"]);
});

test("never more than two levels: no dropdown menus; Places and Website pages are a filter inside the page", () => {
  assert.doesNotMatch(layout, /tmenu|tmbtn|aria-haspopup="menu" aria-expanded=\{tm/);
  assert.equal((layout.match(/role="tablist"/g) ?? []).length, 1);
  assert.match(layout, /<div className="seg setsec" role="group"/);
  // every tab of an area comes from the one menu definition; the area pages draw no tab strip of their own
  for (const f of ["app/scheduling/communication/page.tsx", "app/scheduling/creatives/page.tsx"]) {
    const src2 = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(src2, /getElementById\("sch-t|createPortal\(/, f);
    assert.match(src2, /useNavBadges\(/, f);
  }
  assert.match(layout, /\{sub\.items\.map\(\(x\) => \(\s*<button key=\{x\.href\} className=\{`tb \$\{x\.on \? "on" : ""\}`\}/);
  // the moved pages have no "Back to home" row
  const sp = readFileSync(new URL("../app/scheduling/SetPage.tsx", import.meta.url), "utf8");
  assert.match(sp, /back = false \}/);                                   // no "Back to home" row on a page in the menu
  assert.match(readFileSync(new URL("../app/scheduling/account/page.tsx", import.meta.url), "utf8"), /<SetPage back title="Change password"/);   // outside the menu: kept
  assert.doesNotMatch(readFileSync(new URL("../app/scheduling/settings/templates/page.tsx", import.meta.url), "utf8"), /Back to home|SetPage/);
});

test("the centre coordinator's menu: Home, Venues, Contacts, My groups and the centre picker", () => {
  assert.deepEqual(navTree(me(["requester"], ["c1", "c2"]), "/scheduling", H).map((a) => a.label), ["Home", "Venues", "Contacts", "My groups"]);
  assert.match(layout, /\{centreOnly && <CentrePicker className="ccp-d" \/>\}/);
});

test("route → area > item, for the pages that moved and every Settings page", () => {
  const map = (p) => { const [path, q = ""] = p.split("?"); const t = navTree(me(["admin"]), path, H, q); const a = t.find((x) => x.items.some((i) => i.on)); return `${a?.label} > ${a?.items.find((i) => i.on)?.label}`; };
  const want = {
    "/scheduling/settings/templates": "Communication > Messages",
    "/scheduling/settings/custom-creatives": "Creatives > Custom creatives",
    "/scheduling/settings/ishanga-sync": "Calendars > Ishanga calendar sync",
    "/scheduling/share": "Calendars > Share upcoming programs",
    "/scheduling/people": "Settings > Team",
    "/scheduling/settings/program-setup": "Settings > Program setup",
    "/scheduling/settings/program-setup/edit": "Settings > Program setup",
    "/scheduling/settings/plan-labels": "Settings > Plan labels",
    "/scheduling/settings/fees": "Settings > Fees",
    "/scheduling/settings/mandala": "Settings > Mandala",
    "/scheduling/settings/centres": "Settings > Places",
    "/scheduling/settings/institutions": "Settings > Places",
    "/scheduling/settings/short-links": "Settings > Website",
    "/scheduling/settings/contacts": "Settings > Website",
    "/scheduling/settings/source-files": "Settings > Website",
    "/scheduling/settings/website-sessions": "Settings > Website",
    "/scheduling/settings/website-programs": "Settings > Website",
    "/scheduling/settings/centre-images": "Settings > Website",
    "/scheduling/settings/volunteering": "Settings > Website",
  };
  for (const [p, w] of Object.entries(want)) assert.equal(map(p), w, p);
});
