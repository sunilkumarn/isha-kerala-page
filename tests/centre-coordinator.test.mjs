// The centre coordinator's pages: menu, centre picker, one request list, Venues, Contacts, creatives ready, and the database rules in sql/176.
// The pure rules are tested directly; the wiring is checked in the source, as the other tests here do (no browser in the repo).
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { navTree } from "../lib/navTree.ts";
import {
  canTemplates, isAdmin, isCreative, isCreativeCoordinator, isStaff,
  contactCells, isCentreOnly, missingContactTypes, pickCentre, readyCreatives,
} from "../lib/scheduling.ts";

const H = { isStaff, isAdmin, isCreative, isCreativeCoordinator, canTemplates, isCentreOnly };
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

test("menu: a centre coordinator alone gets Home (their requests), Venues and Contacts; every other role keeps its menu", () => {
  assert.equal(isCentreOnly(me(["requester"])), true);
  assert.equal(isCentreOnly(me(["requester"], ["c1", "c2"])), true);
  for (const r of [["requester", "scheduling"], ["requester", "web_update"], ["requester", "communication"], ["requester", "creative_volunteer"], ["requester", "creative_coordinator"], ["requester", "admin"], ["scheduling"], ["communication"], ["admin"]]) {
    assert.equal(isCentreOnly(me(r)), false, r.join("+"));
  }
  assert.equal(isCentreOnly(null), false);
  const nav = (roles, c = ["c1"]) => navTree(me(roles, c), "/scheduling", H).map((a) => [a.label, a.items.map((x) => x.label)]);
  assert.deepEqual(nav(["requester"]), [["Home", ["Home"]], ["Venues", ["Venues"]], ["Contacts", ["Contacts"]]]);
  // Everybody else keeps what they see (tests/nav-two-levels.test.mjs compares every role before and after).
  assert.equal(nav(["scheduling"])[0][0], "Home");
  assert.match(layout, /: <button className=\{`tcta\$\{newReq\[3\] \? " on" : ""\}`\} aria-label=\{newReq\[1\]\} onClick=\{\(\) => router\.push\(newReq\[2\]\)\}>/);
  // No Settings for them; no bell (unchanged: staff, communication and the creative coordinator only).
  assert.ok(!nav(["requester"]).some(([a]) => a === "Settings"));
  assert.match(layout, /\(isStaff\(me\) \|\| me\.roles\.includes\("communication"\) \|\| isCreativeCoordinator\(me\)\) && <Bell/);
  // The look is scoped to this role's page root, so no other role's page changes.
  assert.match(layout, /sch \$\{hanken\.variable\}\$\{centreOnly \? " cco" : ""\}/);
  const block = css.slice(css.indexOf("/* ==== Centre coordinator"));
  for (const rule of block.match(/^(@media[^{]*\{)?\.sch[^{]*\{/gm)) assert.match(rule, /\.sch\.cco|\.sch \.cc|\.sch \.sr\{|\.sch\.mdp \.rql \.ccmore|\.sch \.pghd\.pgrow\.cchd/, rule);
  assert.match(css, /\.sch\.cco \.tools button\{[^}]*border-radius:999px;padding:6px 12px/);
  assert.match(css, /\.sch\.cco \.tools button\.on\{background:rgba\(110,168,255,\.18\);color:#9CC3FF;font-weight:500;border:0\}/);
  assert.match(css, /\.sch\.cco \.tools button\.tcta,\.sch\.cco \.tools button\.tcta\.on\{background:#fff/);
  assert.match(css, /\.sch\.cco \.tools\{flex-wrap:nowrap!important;overflow-x:auto/);
});

test("centre picker: one centre, never all; the address, then this browser's last choice, else the first by name", () => {
  assert.equal(pickCentre(["thrissur"], MINE), "c2");
  assert.equal(pickCentre(["c3"], MINE), "c3");
  assert.equal(pickCentre(["KOLLAM"], MINE), "c1");
  assert.equal(pickCentre(["", "c2"], MINE), "c2");          // nothing in the address: what this browser chose last
  assert.equal(pickCentre(["kochi", "c2"], MINE), "c2");     // a value not theirs is skipped
  for (const bad of ["", null, undefined, "all", "kochi", "c9", "00000000-0000-0000-0000-000000000000", "' or 1=1"]) assert.equal(pickCentre([bad, bad], MINE), "c3", String(bad));   // Kannur, first by name
  assert.equal(pickCentre(["c1"], []), "");
  // Kept in the address and in this browser, shared by the three pages (one provider around the whole layout).
  assert.match(choice, /pickCentre\(\[new URLSearchParams\(window\.location\.search\)\.get\("centre"\), readStored\(\)\], m\)/);
  assert.match(choice, /try \{ if \(v\) localStorage\.setItem\(STORE, v\); else localStorage\.removeItem\(STORE\); \} catch/);
  assert.match(choice, /if \(id\) u\.searchParams\.set\("centre", id\); else u\.searchParams\.delete\("centre"\);/);
  assert.match(layout, /const Wrap = centreOnly \? CentreChoiceProvider : PassThrough;/);
  assert.doesNotMatch(choice, /"all"|All my centres|readCounts|CentreChips/);
});

test("lists: only the chosen centre, filtered in the query; no centre headings and no centre on rows", () => {
  assert.match(list, /\.eq\("city_id", cid\)\s*\.not\("status", "in", "\(Archived,Central\)"\)/);
  assert.match(list, /\.eq\("city_id", cid\)\.eq\("details->>kind", "custom"\)/);
  assert.match(venues, /\.from\("venues"\)\.select\(VENUE_COLS\)\.eq\("city_id", cid\)/);
  assert.match(contacts, /\.from\("contacts"\)\.select\(`\$\{CONTACT_COLS\}, whatsapp`\)\.eq\("city_id", cid\)/);
  for (const s of [list, venues, contacts]) {
    assert.doesNotMatch(s, /CentreHead|groupedByCentre|centreIds|\.in\("city_id"/);
    assert.doesNotMatch(s, /\.filter\(\([a-z]\) => [a-z]\.city_id ===/);   // never filtered on the client
  }
  assert.doesNotMatch(list, /showCentre|cities\?\.name/);
  assert.match(card, /showCentre = false/);
  assert.match(contacts, /never the centre \(the picker in the menu bar says it\)/);
});

test("requests: one list, no Overview, stage tabs or counters; 30 a page per centre, cached; same card and detail", () => {
  assert.match(home, /if \(isCentreOnly\(me\)\) return <CentreRequests \/>;\s*return <Home \/>;/);
  assert.doesNotMatch(list, /role="tablist"|className="kpi|STG/);   // (createPortal is now used once: the phone request screen)
  assert.match(list, /export const CENTRE_PAGE = 30;/);
  assert.match(list, /\.eq\("city_id", cid\)\s*\.not\("status", "in", "\(Archived,Central\)"\)/);
  assert.match(list, /pages\.has\(`\$\{who\}\|\$\{view\}\|\$\{cid\}`\) \? \[\] : \[fetchFirst\(cid, view\)\]/);
  assert.match(list, /readPage\(cid, view, CENTRE_PAGE, pg\.rows\[pg\.rows\.length - 1\]\)/);
  assert.match(list, /<RowCard key=\{r\.id\} r=\{r\} staff=\{false\}/);
  assert.match(list, /<RequestPanel r=\{r\} onChanged=/);
  assert.match(home, /import RowCard, \{ MON, ago, ymd, type Row \} from "\.\/RowCard";/);
  assert.match(css, /\.sch\.cco \.ccv \.rqlist \.rq\.cmp,\.sch\.cco \.ccv \.rqlist \.rq\.cmp\.sel\{margin:8px 0 0;border:1px solid var\(--line\);border-radius:14px;padding:12px 16px\}/);
});

test("forms: New request, Add venue and Add contact use the chosen centre, with no Centre choice", () => {
  assert.match(venues, /emptyVenue\(sel\)/);
  assert.match(venues, /<VenueForm [^>]*fixedCentre /);
  assert.match(vform, /\{fixedCentre \? null : <div className="vfc"><label htmlFor="v_c">Centre<\/label>/);
  assert.match(vform, /if \(!form\.city_id \|\| !form\.name\.trim\(\)\) return setMsg\("Choose a centre and give the venue a name\."\);/);
  assert.match(contacts, /setEd\(\{ \.\.\.contactEdit\(sel, ""\), types: missing \}\)/);
  assert.doesNotMatch(dialog, /id="ct_c"|centres\b/);
  assert.match(dialog, /rpc\("save_type_contact", \{ p_city: ed\.cid/);
  // New request: the picker's centre goes along, and the form is for it (an edit keeps the request's own centre).
  assert.match(choice, /`\?centre=\$\{encodeURIComponent\(sel\)\}`/);
  assert.match(form, /const fixedCentre = cco && !open;/);
  assert.match(form, /if \(!fixedCentre \|\| initial\) return;\s*const c = chosen\?\.default_city_id \|\| pickedCentre;/);
  assert.match(form, /\{fixedCentre \? <div className="ccfix"/);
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
  // The announcement message comes from the server, filled in (tests/message-variants); the detail never reads a template itself.
  assert.doesNotMatch(extras + panel, /communication_templates|message_templates/);
});

test("venues: own centres only, Add and Edit with the shared form, no delete", () => {
  assert.match(venues, /\.from\("venues"\)\.select\([^)]*\)\.eq\("city_id", cid\)/);
  assert.match(venues, /<VenueForm /);
  assert.doesNotMatch(venues, /\.from\("venues"\)[^;]*\.delete\(|active: false|>Delete</);
  assert.match(src("app/scheduling/settings/venues/page.tsx"), /<VenueForm /);
  assert.match(vform, /could not be changed\. It may belong to another centre/);
});

test("contacts: own centres, plain phone text, one number per type on screen and in the database", () => {
  const cs = [
    { id: "1", name: "Kollam - Satsang", phone: "9876543210", city_id: "c1", is_center_specific: false, place: null, contact_group: "Satsang" },
    { id: "2", name: "Kollam Satsang", phone: "9000000000", city_id: "c1", is_center_specific: false, place: null, contact_group: "Satsang" },
    { id: "3", name: "Kollam", phone: "9111111111", city_id: "c1", is_center_specific: true, place: null },
  ];
  const { cell, unused } = contactCells(cs, { 2: 3 });
  assert.equal(cell["c1|Satsang"].id, "2");
  assert.deepEqual(unused.map((x) => x.id), ["1"]);
  const miss = missingContactTypes(cell, "c1", ["Inner Engineering", "Satsang"]);
  assert.ok(!miss.includes("Satsang") && !miss.includes("Centre default") && miss.includes("Inner Engineering"));
  assert.match(contacts, /\.from\("contacts"\)\.select\([^)]*\)\.eq\("city_id", cid\)/);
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

test("phone first: compact cards, 36px targets, no sideways page scroll", () => {
  assert.match(css, /\.sch \.ccxb\{[^}]*min-height:36px/);
  assert.match(css, /\.sch \.ccadd\{[^}]*min-height:36px/);
  assert.match(css, /\.sch \.cccard\{min-width:0;[^}]*border-radius:14px/);
});
