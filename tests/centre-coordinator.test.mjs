// The centre coordinator's pages: menu, centre filter, one request list, Venues, Contacts, creatives ready, and the database rules in sql/176.
// The pure rules are tested directly; the wiring is checked in the source, as the other tests here do (no browser in the repo).
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  centreIds, centreParam, contactCells, contactTypeOf, countByCentre, groupedByCentre, isCentreOnly, missingContactTypes, readyCreatives, resolveCentre,
} from "../lib/scheduling.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const layout = src("app/scheduling/layout.tsx");
const home = src("app/scheduling/page.tsx");
const list = src("app/scheduling/CentreRequests.tsx");
const choice = src("app/scheduling/CentreChoice.tsx");
const card = src("app/scheduling/RowCard.tsx");
const panel = src("app/scheduling/RequestPanel.tsx");
const extras = src("app/scheduling/CentreExtras.tsx");
const venues = src("app/scheduling/venues/page.tsx");
const contacts = src("app/scheduling/contacts/page.tsx");
const dialog = src("app/scheduling/ContactDialog.tsx");
const form = src("app/scheduling/RequestForm.tsx");
const vform = src("app/scheduling/VenueForm.tsx");
const sql = src("sql/176_centre_coordinator_access.sql");
const del = src("app/api/admin/delete/route.ts");
const css = src("app/scheduling/scheduling.css");

const me = (roles, centre_ids = ["c1"]) => ({ email: "x@example.org", full_name: "X", roles, centre_ids });
const MINE = [{ id: "c1", name: "Kollam", slug: "kollam" }, { id: "c2", name: "Thrissur", slug: "thrissur" }, { id: "c3", name: "Kannur", slug: null }];
const TODAY = "2027-01-10";

test("menu: a centre coordinator alone gets Requests, Venues and Contacts; every other role keeps its menu", () => {
  assert.equal(isCentreOnly(me(["requester"])), true);
  assert.equal(isCentreOnly(me(["requester"], ["c1", "c2"])), true);
  for (const r of [["requester", "scheduling"], ["requester", "web_update"], ["requester", "communication"], ["requester", "creative_volunteer"], ["requester", "creative_coordinator"], ["requester", "admin"], ["scheduling"], ["communication"], ["admin"]]) {
    assert.equal(isCentreOnly(me(r)), false, r.join("+"));
  }
  assert.equal(isCentreOnly(null), false);
  assert.match(layout, /centreOnly \? \[\s*\["inbox", "Requests", "\/scheduling"[^\]]*\],\s*\["pin", "Venues", "\/scheduling\/venues"[^\]]*\],\s*\["phone", "Contacts", "\/scheduling\/contacts"/);
  // Everybody else: the menu code is as it was.
  assert.match(layout, /\["home", isStaff\(me\) \? "Home" : "My requests", "\/scheduling"/);
  assert.match(layout, /const cal: \[string, string, string, boolean\]\[\] = isStaff\(me\)/);
  assert.match(layout, /const more: \[string, string, string, boolean\]\[\] = isStaff\(me\)/);
  assert.match(layout, /: <button className=\{`tcta\$\{newReq\[3\] \? " on" : ""\}`\} onClick=\{\(\) => router\.push\(newReq\[2\]\)\}>/);
  // No Settings for them; no bell (unchanged: staff, communication and the creative coordinator only).
  assert.match(layout, /!centreOnly && me\.roles\.includes\("requester"\) && me\.centre_ids\.length > 0\)\) sets\.push\(\["phone", "Contacts"/);
  assert.match(layout, /\(isStaff\(me\) \|\| me\.roles\.includes\("communication"\) \|\| isCreativeCoordinator\(me\)\) && <Bell/);
  // The look is scoped to this role's page root, so no other role's page changes.
  assert.match(layout, /sch \$\{hanken\.variable\}\$\{centreOnly \? " cco" : ""\}/);
  const block = css.slice(css.indexOf("/* ==== Centre coordinator"));
  for (const rule of block.match(/^(@media[^{]*\{)?\.sch[^{]*\{/gm)) assert.match(rule, /\.sch\.cco|\.sch \.cc|\.sch \.sr\{|\.sch\.mdp \.rql \.ccmore|\.sch \.pghd\.pgrow\.cchd/, rule);
  assert.match(css, /\.sch\.cco \.tools button\{[^}]*border-radius:999px;padding:6px 12px/);
  assert.match(css, /\.sch\.cco \.tools button\.on\{background:rgba\(255,255,255,\.16\);color:#fff;font-weight:500/);
  assert.match(css, /\.sch\.cco \.tools button\.tcta,\.sch\.cco \.tools button\.tcta\.on\{background:#fff/);
  assert.match(css, /\.sch\.cco \.tools\{flex-wrap:nowrap!important;overflow-x:auto/);
});

test("centre filter: shown only with several centres; chips or one dropdown above six", () => {
  assert.match(choice, /if \(!tab \|\| mine\.length < 2\) return null;/);
  assert.match(choice, /mine\.length > 6 \? \(/);
  assert.match(choice, /\["all", "All my centres", total\]/);
  assert.match(layout, /\{centreOnly && <CentreChips pathname=\{pathname\} \/>\}/);
  assert.match(css, /\.sch \.ccchip\{[^}]*border-radius:999px;padding:6px 14px;min-height:36px;font-size:13px/);
  assert.match(css, /\.sch \.ccchip\.on\{background:var\(--ink\);color:var\(--card\)\}/);
  assert.match(css, /\.sch \.ccbar \.inr\{[^}]*overflow-x:auto/);
});

test("centre filter: the address, then this browser's last choice; anything not theirs falls back to all", () => {
  assert.equal(resolveCentre("thrissur", MINE), "c2");
  assert.equal(resolveCentre("c3", MINE), "c3");
  assert.equal(resolveCentre("KOLLAM", MINE), "c1");
  for (const bad of ["", null, undefined, "all", "kochi", "c9", "00000000-0000-0000-0000-000000000000", "' or 1=1"]) assert.equal(resolveCentre(bad, MINE), "all", String(bad));
  assert.equal(centreParam("c2", MINE), "thrissur");
  assert.equal(centreParam("c3", MINE), "c3");
  assert.equal(centreParam("all", MINE), "");
  assert.equal(centreParam("c9", MINE), "");
  // The lists ask the database for exactly these centres; a forged choice never widens it.
  assert.deepEqual(centreIds("all", MINE), ["c1", "c2", "c3"]);
  assert.deepEqual(centreIds("c2", MINE), ["c2"]);
  assert.deepEqual(centreIds("c9", MINE), ["c1", "c2", "c3"]);
  // Kept in the address and in this browser, shared by the three pages (one provider around the whole layout).
  assert.match(choice, /setSelState\(resolveCentre\(fromUrl \?\? readStored\(\), m\)\)/);
  assert.match(choice, /try \{ if \(v\) localStorage\.setItem\(STORE, v\); else localStorage\.removeItem\(STORE\); \} catch/);
  assert.match(choice, /u\.searchParams\.set\("centre", p\)/);
  assert.match(choice, /path === "\/scheduling" \? "requests" : path\.startsWith\("\/scheduling\/venues"\) \? "venues" : path\.startsWith\("\/scheduling\/contacts"\) \? "contacts"/);
  assert.match(layout, /const Wrap = centreOnly \? CentreChoiceProvider : PassThrough;/);
});

test("centre filter: grouped under All with several centres, no headings with one; counts from one read per tab, kept for the session", () => {
  assert.equal(groupedByCentre("all", MINE), true);
  assert.equal(groupedByCentre("c1", MINE), false);
  assert.equal(groupedByCentre("all", MINE.slice(0, 1)), false);
  assert.deepEqual(countByCentre([{ city_id: "c1" }, { city_id: "c2" }, { city_id: "c1" }]), { c1: 2, c2: 1 });
  assert.match(choice, /cached\(`cc-count-\$\{t\}-\$\{t === "requests" \? todayIst\(\) \+ "-" : ""\}\$\{list\.join\(","\)\}`, \(\) => readCounts\(t, list\), 30 \* 60 \* 1000\)/);
  assert.match(choice, /from\("requests"\)\.select\("city_id"\)\.in\("city_id", ids\)/);
  for (const [s, unit] of [[list, "request"], [venues, "venue"], [contacts, "number"]]) {
    assert.match(s, new RegExp(`<CentreHead name=\\{[^}]+\\} n=\\{[^}]*\\} unit="${unit}" />`));
    assert.match(s, /const grouped = groupedByCentre\(sel, mine\);/);
  }
  // Rows under a heading leave the centre out.
  assert.doesNotMatch(list, /showCentre/);   // rows never repeat the centre: the filter or the heading says it
  assert.match(card, /showCentre = false/);
  assert.match(contacts, /if \(!grouped\) return c\.name;/);
});

test("requests: one list, no Overview, stage tabs or counters; 30 a page per centre, cached; same card and detail", () => {
  assert.match(home, /if \(isCentreOnly\(me\)\) return <CentreRequests \/>;\s*return <Home \/>;/);
  assert.doesNotMatch(list, /role="tablist"|createPortal|className="kpi|STG/);
  assert.match(list, /export const CENTRE_PAGE = 30;/);
  assert.match(list, /\.eq\("city_id", cid\)\s*\.not\("status", "in", "\(Archived,Central\)"\)/);
  assert.match(list, /const todo = list\.filter\(\(c\) => !pages\.has\(`\$\{who\}\|\$\{view\}\|\$\{c\}`\)\);/);
  assert.match(list, /readPage\(cid, view, CENTRE_PAGE, pg\.rows\[pg\.rows\.length - 1\]\)/);
  assert.match(list, /<RowCard key=\{r\.id\} r=\{r\} staff=\{false\}/);
  assert.match(list, /<RequestPanel r=\{r\} onChanged=/);
  assert.match(home, /import RowCard, \{ MON, ago, ymd, type Row \} from "\.\/RowCard";/);
  assert.match(css, /\.sch\.cco \.ccv \.rqlist \.rq\.cmp,\.sch\.cco \.ccv \.rqlist \.rq\.cmp\.sel\{margin:8px 0 0;border:\.5px solid var\(--line\);border-radius:14px;padding:12px 16px\}/);
});

test("add forms preselect the chosen centre, or require one with all of several", () => {
  assert.match(venues, /emptyVenue\(sel !== "all" \? sel : one\)/);
  assert.match(venues, /<VenueForm [^>]*cities=\{mine\}/);
  assert.match(vform, /if \(!form\.city_id \|\| !form\.name\.trim\(\)\) return setMsg\("Choose a centre and give the venue a name\."\);/);
  assert.match(contacts, /const target = sel !== "all" \? sel : mine\.length === 1 \? mine\[0\]\.id : "";/);
  assert.match(dialog, /if \(!ed\.cid\) return setMsg\("Choose the centre\."\);/);
  assert.match(dialog, /<select id="ct_c" required value=\{ed\.cid\}/);
  // New request: the chip's centre goes along, and the form takes it only if it is one of the person's own centres.
  assert.match(choice, /`\?centre=\$\{encodeURIComponent\(sel\)\}`/);
  assert.match(form, /if \(c && myCities\.some\(\(x\) => x\.id === c\)\) set\("cityId", c\);/);
});

test("creatives ready: only approved or delivered links, never drafts, review, cancelled or after the program", () => {
  const links = [{ name: "Poster", url: "https://drive.google.com/a" }, { name: "Reel", url: "https://drive.google.com/b" }];
  const r = (over) => ({ status: "Web updated", start_date: "2027-01-12", end_date: "2027-01-12", creative_state: "Ready", creative_links: links, ...over });
  assert.equal(readyCreatives(r({}), TODAY).length, 2);
  assert.equal(readyCreatives(r({ creative_state: "Shared" }), TODAY).length, 2);
  for (const s of [null, "Assigned", "Review"]) assert.equal(readyCreatives(r({ creative_state: s }), TODAY).length, 0, String(s));
  for (const s of ["Cancelled", "Postponed", "Archived"]) assert.equal(readyCreatives(r({ status: s }), TODAY).length, 0, s);
  assert.equal(readyCreatives(r({ start_date: "2027-01-09", end_date: "2027-01-09" }), TODAY).length, 2);
  assert.equal(readyCreatives(r({ start_date: "2027-01-08", end_date: "2027-01-08" }), TODAY).length, 0);
  assert.equal(readyCreatives(r({ creative_links: [{ name: "x", url: "javascript:alert(1)" }, links[0]] }), TODAY).length, 1);
  // On the row, from the list's own read, under the unchanged status; in the detail, one row per link and no Download all.
  assert.match(card, /readyCreatives\(r, .*?\)\.length; return n \? <span className="ccrdy" role="note"><Ic n="download" \/>\{n\} \{n === 1 \? "creative" : "creatives"\} ready<\/span>/);
  assert.match(card, /<Chip s=\{r\.status\} staff=\{staff\}/);
  assert.match(extras, /<h3>Creatives ready to download<\/h3>/);
  assert.doesNotMatch(extras, /Download all/);
  assert.match(panel, /\{!staff && !creative && <CentreDetailSections r=\{r\} \/>\}/);
  // No message feature in this change: the detail only has the place for it.
  assert.doesNotMatch(extras + panel, /Announcement|fillTemplate|communication_templates/);
});

test("venues: own centres only, Add and Edit with the shared form, no delete", () => {
  assert.match(venues, /\.from\("venues"\)\.select\([^)]*\)\.in\("city_id", list\)/);
  assert.match(venues, /<VenueForm /);
  assert.doesNotMatch(venues, /\.from\("venues"\)[^;]*\.delete\(|active: false|>Delete</);
  assert.match(src("app/scheduling/settings/venues/page.tsx"), /<VenueForm /);
  assert.match(vform, /could not be changed\. It may belong to another centre/);
});

test("contacts: own centres, plain phone text, one number per type on screen and in the database", () => {
  const cs = [
    { id: "1", name: "Kollam - Satsang", phone: "9876543210", city_id: "c1", is_center_specific: false, place: null },
    { id: "2", name: "Kollam Satsang", phone: "9000000000", city_id: "c1", is_center_specific: false, place: null },
    { id: "3", name: "Kollam", phone: "9111111111", city_id: "c1", is_center_specific: true, place: null },
  ];
  const { cell, unused } = contactCells(cs, { 2: 3 });
  assert.equal(cell["c1|Satsang"].id, "2");
  assert.deepEqual(unused.map((x) => x.id), ["1"]);
  assert.equal(contactTypeOf("Kollam - Inner Engineering"), "Inner Engineering");
  assert.equal(contactTypeOf("Thrissur - IE"), "Inner Engineering");
  assert.equal(contactTypeOf("Kollam - Free Inner Engineering Intro"), null);
  const miss = missingContactTypes(cell, "c1");
  assert.ok(!miss.includes("Satsang") && !miss.includes("Centre default") && miss.includes("Inner Engineering"));
  assert.match(contacts, /\.from\("contacts"\)\.select\([^)]*\)\.in\("city_id", list\)/);
  assert.doesNotMatch(contacts, /tel:|CallBtns|wa\.me/);
  assert.match(dialog, /rpc\("save_type_contact"/);
  assert.match(src("app/scheduling/settings/contacts/page.tsx"), /<ContactDialog /);
  assert.match(sql, /raise exception 'This centre already has a % number\. Edit that one instead\.', p_type;/);
  assert.match(sql, /has_role\('requester'\) and p_city = any \(my_centres\(\)\)/);
});

test("database: another centre's request, venue, contact, creative or a forged centre id is not reachable", () => {
  // Requests and their history are already limited to my_centres(); 176 leaves them alone. Creatives are links on those requests.
  assert.doesNotMatch(sql, /on public\.requests/);
  for (const t of ["venues", "contacts", "cities"]) {
    assert.match(sql, new RegExp(`drop policy if exists "auth write all" on public\\.${t};`));
    assert.match(sql, new RegExp(`drop policy if exists "auth delete ${t}" on public\\.${t};`));
  }
  assert.match(sql, /create policy venues_centre_insert on public\.venues for insert to authenticated\s+with check \(has_role\('requester'\) and city_id = any \(my_centres\(\)\)\);/);
  assert.match(sql, /create policy venues_centre_update on public\.venues for update to authenticated\s+using \(has_role\('requester'\) and city_id = any \(my_centres\(\)\)\)\s+with check \(has_role\('requester'\) and city_id = any \(my_centres\(\)\)\);/);
  assert.doesNotMatch(sql, /venues for delete|using \(true\)|with check \(true\)|auth\.role\(\) = 'authenticated'/);
  assert.doesNotMatch(sql, /templates/);
  assert.doesNotMatch(sql, /storage\.objects|_images/);   // images belong to the public website: not touched
  assert.match(sql, /p\.prosrc ~\* /);   // any function writing these tables with the caller's rights stops the script
  assert.match(sql, /^begin;$/m);
  assert.match(sql, /^commit;$/m);
  assert.match(sql, /not p\.prosecdef/);
  assert.match(del, /if \(!\(await mayDelete\(supabase\)\)\) \{\s*return NextResponse\.json\(\{ error: "You are not allowed to delete this" \}, \{ status: 403 \}\);/);
});

test("phone first: compact rows, 36px targets, no sideways page scroll", () => {
  assert.match(css, /\.sch \.ccedit\{flex:none;min-height:36px/);
  assert.match(css, /\.sch \.ccxb\{[^}]*min-height:36px/);
  assert.match(css, /\.sch \.ccadd\{[^}]*min-height:36px/);
  assert.match(css, /\.sch \.ccrow\{display:flex;align-items:center;gap:10px;padding:12px 16px;border:\.5px solid var\(--line\);border-radius:14px/);
});
