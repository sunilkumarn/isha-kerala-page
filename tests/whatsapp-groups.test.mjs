// WhatsApp groups and Mandala Home: menus per role, contacts and the contacts file, the welcome message, the 40 days, and the SQL.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { canTemplates, isAdmin, isCentreOnly, isCreative, isCreativeCoordinator, isHathaOnly, isStaff } from "../lib/scheduling.ts";
import { groupsOnly, landing, navTree, noRequests, outsideGroups, reachable } from "../lib/navTree.ts";
import { buildVcf, changedCounts, contactName, defaultGroupName, endedWithoutGroup, endingWithin, fillWelcome, filterGroups, isRunningMandala, isWebLink, mandalaDay, mandalaStart, mergeReason, mergeTargets, normalisePhone, parseContacts, parseCount, supporterChoices, unmarkedGroups, vcfName, waLink } from "../lib/waGroups.ts";

const H = { isStaff, isAdmin, isCreative, isCreativeCoordinator, canTemplates, isCentreOnly, isHathaOnly };
const me = (roles) => ({ email: "x@example.org", full_name: "X", roles, centre_ids: ["c1"] });
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const HOME = "/scheduling/mandala", GROUPS = "/scheduling/groups";
const menu = (roles, at = "/scheduling") => navTree(me(roles), at, H).map((a) => [a.label, a.items.map((i) => i.label)]);
const pages = (roles) => reachable(navTree(me(roles), "/scheduling", H));

test("Mandala Scheduling has Mandala Home and Groups only; a point of contact My groups only", () => {
  assert.deepEqual(menu(["mandala_scheduling"]), [["Groups", ["Mandala Home", "Groups"]]]);
  assert.deepEqual(menu(["group_contact"]), [["My groups", ["My groups"]]]);
  assert.deepEqual(pages(["mandala_scheduling"]), [GROUPS, HOME]);
  assert.deepEqual(pages(["group_contact"]), [GROUPS]);
});

test("admin has both pages, communication the list; no other role gains them", () => {
  assert.ok([HOME, GROUPS].every((p) => pages(["admin"]).includes(p)));
  assert.ok(pages(["communication"]).includes(GROUPS) && !pages(["communication"]).includes(HOME));
  for (const r of ["scheduling", "hatha_scheduling", "web_update", "website_admin", "creative_coordinator", "creative_volunteer", "requester"]) {
    assert.ok(!pages([r]).some((p) => p === HOME || p === GROUPS), r);
    // Together with a groups role the person keeps their own pages and gains the groups ones.
    const both = pages([r, "group_contact"]);
    assert.ok(both.includes(GROUPS) && pages([r]).every((p) => both.includes(p)), r);
  }
});

test("people with only these roles start on their own page, have no New request, and no other page by a link", () => {
  assert.equal(landing(me(["mandala_scheduling"])), HOME);
  assert.equal(landing(me(["mandala_scheduling", "group_contact"])), HOME);
  assert.equal(landing(me(["group_contact"])), GROUPS);
  assert.equal(landing(me(["website_admin"])), "/scheduling/settings/website-sessions");   // as before
  for (const r of ["admin", "scheduling", "requester", "communication"]) { assert.equal(landing(me([r, "group_contact"])), null, r); assert.equal(noRequests(me([r, "group_contact"])), false, r); }
  assert.equal(groupsOnly(me([])), false);
  for (const p of ["/scheduling/ishangas", "/scheduling/new", "/scheduling/people", "/scheduling/settings/fees", "/scheduling/groupsx"]) assert.equal(outsideGroups(me(["mandala_scheduling"]), p), true, p);
  for (const p of [HOME, GROUPS, "/scheduling/account"]) assert.equal(outsideGroups(me(["mandala_scheduling"]), p), false, p);
  assert.equal(outsideGroups(me(["group_contact"]), HOME), true);
  assert.equal(outsideGroups(me(["scheduling"]), "/scheduling/ishangas"), false);
  const l = src("app/scheduling/layout.tsx");
  assert.match(l, /creativeOnly \|\| noRequests\(me\) \? null/);
  assert.match(l, /outsideGroups\(me, pathname\) \? <NotAvailableCard \/>/);
});

test("Team offers both roles, each with a description", () => {
  const p = src("app/scheduling/people/page.tsx");
  for (const [r, l] of [["mandala_scheduling", "Mandala Scheduling"], ["group_contact", "Group contact"]]) {
    assert.ok(p.includes(`["${r}", "${l}"]`), l);
    assert.match(p, new RegExp(`\\n  ${r}: "[^"]{20,}"`), r);
  }
});

test("phones become +91 and ten digits, or nothing", () => {
  for (const v of ["9876543210", "98765 43210", "+91 98765-43210", "919876543210", "09876543210", "00919876543210", "(+91) 98765.43210"]) assert.equal(normalisePhone(v), "+919876543210", v);
  for (const v of ["", null, "12345", "1234567890", "98765432101", "+971501234567", "abc"]) assert.equal(normalisePhone(v), null, String(v));
});

test("contacts: comma, tab or semicolon, either order, a heading and a serial number left out; the lines to fix say why", () => {
  const r = parseContacts('Name,Phone\nAnu,9876543210\r\nBinu K\t98765 43211\n\n+91 98765 43212; Chitra\n4,"Devi, R",9876543213\n,9876543214\nEby,12345\nAnu again,+919876543210\nഅനു;9876543215');
  assert.deepEqual(r.ok, [["Anu", "0"], ["Binu K", "1"], ["Chitra", "2"], ["\"Devi R\"", "3"], ["അനു", "5"]].map(([name, n]) => ({ name, phone: `+91987654321${n}` })));
  assert.deepEqual(r.fix.map((x) => [x.line, x.why]), [[7, "The name is missing"], [8, "The phone number is not valid"], [9, "The same number is on line 2"]]);
  assert.deepEqual(parseContacts("  \n"), { ok: [], fix: [] });
});

test("the contacts file: the prefix on every name, CRLF line breaks, special characters escaped", () => {
  const v = buildVcf([{ name: "Anu", phone: "+919876543210" }, { name: "Binu; K, Jr", phone: "+919876543211" }], " Kollam Jan 27 ");
  assert.equal(v.split("\r\n").length, 13);
  assert.equal(v.replace(/\r\n/g, "").includes("\n"), false);
  assert.deepEqual([...v.matchAll(/^FN:(.*)\r$/gm)].map((m) => m[1]), ["Kollam Jan 27 Anu", "Kollam Jan 27 Binu\\; K\\, Jr"]);
  assert.ok(v.startsWith("BEGIN:VCARD\r\nVERSION:3.0\r\nN:;Kollam Jan 27 Anu;;;\r\n") && v.endsWith("TEL;TYPE=CELL:+919876543211\r\nEND:VCARD\r\n"));
  assert.equal(contactName("", "Anu"), "Anu");
  assert.equal(vcfName("Kollam mandala Jan 27"), "Kollam-mandala-Jan-27.vcf");
  assert.equal(vcfName("///"), "contacts.vcf");
});

test("the welcome message: every word filled once, unknown words left, and the WhatsApp link", () => {
  const v = { contact: "Anu", program: "IE", centre: "Kollam", end: "5 Jan 2027", group: "{main}", main: "Swami X", supporters: "A, B" };
  assert.equal(fillWelcome("Hi {contact},\r\n{program} {centre} {end} {group} {main} {supporters} {other} {contact}", v), "Hi Anu,\nIE Kollam 5 Jan 2027 {main} Swami X A, B {other} Anu");
  assert.equal(waLink("98765 43210", "a b&c\nd"), "https://wa.me/919876543210?text=a%20b%26c%0Ad");
  assert.equal(waLink(null, "x"), null);
});

const T = "2026-12-28";
const prog = (id, centre, start_date, end_date) => ({ id, program_name: "P", centre, start_date, end_date, main_id: null, main_name: null, supporter_ids: [], supporter_names: [] });
const grp = (x) => ({ id: "g", name: "G", group_type: "Mandala", kind: null, district: null, centre: "Kollam", language: null, members: 0, link: null, contact_email: null, request_id: "r1", started_on: "2026-12-20", state: "active", merge_into: null, merged_on: null, counted_at: null, ...x });

test("the assign window: ends today up to the days set, soonest first", () => {
  const list = [prog("late", "A", "2027-01-05", "2027-01-08"), prog("in", "A", "2027-01-01", "2027-01-07"), prog("past", "A", "2026-12-20", "2026-12-27"), prog("today", "A", "2026-12-28", null), prog("none", "A", null, null)];
  assert.deepEqual(endingWithin(list, T, 10).map((p) => p.id), ["today", "in"]);
});

test("the 40 days count from the program's Sunday", () => {
  assert.equal(mandalaStart(prog("a", "A", "2026-12-30", "2027-01-05")), "2027-01-03");   // Wednesday to Tuesday
  assert.equal(mandalaStart(prog("a", "A", "2026-12-31", "2027-01-03")), "2027-01-03");   // ends on the Sunday
  assert.equal(mandalaStart(prog("a", "A", "2026-12-28", "2026-12-29")), "2026-12-29");   // no Sunday in it: its last day
  assert.equal(mandalaStart(prog("a", "A", "2026-12-28", null)), "2026-12-28");
  assert.equal(mandalaStart(prog("a", "A", null, null)), null);
  assert.equal(mandalaDay("2026-12-27", "2026-12-27"), 1);
  assert.equal(mandalaDay("2026-12-27", "2027-02-04"), 40);
  assert.equal(mandalaDay("2027-01-03", T), -5);
});

test("due to merge: the centre's next program has started, or day 40 is over; imported groups with no program count as ended", () => {
  const own = prog("r1", "Kollam", "2026-12-16", "2026-12-22");
  assert.equal(mergeReason(grp({}), [own, prog("r2", "Kollam", "2026-12-28", "2027-01-03")], T), "Next P started on 28 Dec 2026");
  assert.equal(mergeReason(grp({}), [own, prog("r2", "Kollam", "2026-12-29", "2027-01-03"), prog("r3", "Kochi", "2026-12-24", "2026-12-30")], T), null);
  assert.equal(mergeReason(grp({ centre: "Kollam City" }), [own, prog("r2", "Kollam", "2026-12-28", null)], T), "Next P started on 28 Dec 2026");   // the program's own centre
  assert.equal(mergeReason(grp({ started_on: "2026-11-19" }), [], T), null);              // day 40
  assert.equal(mergeReason(grp({ started_on: "2026-11-18" }), [], T), "Day 40 is over");
  for (const x of [{ request_id: null, started_on: null }, { state: "merged" }, { group_type: "Meditators" }]) { assert.equal(isRunningMandala(grp(x)), false); assert.equal(mergeReason(grp({ ...x, }), [], "2027-12-01"), null); }
});

test("merge targets: the centre's running Meditators groups, largest first; its district's when it has none", () => {
  const m = (id, x) => grp({ id, name: id, group_type: "Meditators", request_id: null, ...x });
  assert.deepEqual(mergeTargets(grp({}), [m("small", { members: 5 }), m("big", { members: 50 }), m("closed", { members: 90, state: "closed" }), m("far", { centre: "Kochi", members: 99 }), grp({ id: "x" })]).map((g) => g.id), ["big", "small"]);
  const near = [m("d1", { centre: "Kollam / Kottarakara", district: "Kollam", members: 3 }), m("d2", { centre: "X", district: "Kollam", members: 9 }), m("e", { centre: "Y", district: "Idukki" })];
  assert.deepEqual(mergeTargets(grp({ district: "Kollam" }), near).map((g) => g.id), ["d2", "d1"]);
  assert.deepEqual(mergeTargets(grp({}), near), []);
});

test("a group that already exists can be marked on its program", () => {
  const ended = prog("e", "Kollam", "2026-12-16", "2026-12-22"), old = prog("o", "Kollam", "2026-10-14", "2026-10-20"), marked = prog("r1", "Kollam", "2026-12-09", "2026-12-15");
  assert.deepEqual(endedWithoutGroup([old, ended, marked, prog("n", "Kollam", "2026-12-30", "2027-01-05")], [grp({})], T).map((p) => p.id), ["e"]);
  const g = (id, x) => grp({ id, name: id, request_id: null, started_on: null, ...x });
  assert.deepEqual(unmarkedGroups([g("b", { centre: "Kochi" }), g("c", { state: "closed" }), g("a", { state: "merged" }), g("d", { group_type: "Volunteers" }), grp({})], "Kollam").map((x) => x.id), ["c", "b"]);
  assert.match(src("app/scheduling/mandala/AssignPanel.tsx"), /started_on: mandalaStart\(p\)/);
});

test("names, supporters, counts, filters and links", () => {
  assert.equal(defaultGroupName("Kollam", "2027-01-05"), "Kollam mandala Jan 27");
  const t = [{ id: "1", name: "A", capabilities: ["SPS"] }, { id: "2", name: "B", capabilities: ["satsang", "IE"] }, { id: "3", name: "C", capabilities: ["IE"] }, { id: "4", name: "D", capabilities: null }];
  assert.deepEqual(supporterChoices(t, "1").map((x) => x.id), ["2"]);
  assert.deepEqual(["12", " 0 ", "", "-1", "1.5", "x"].map(parseCount), [12, 0, null, null, null, null]);
  assert.deepEqual(changedCounts({ a: "5", b: "7", c: "" }, [{ id: "a", members: 5 }, { id: "b", members: 5 }, { id: "c", members: 1 }, { id: "d", members: 1 }]).map((x) => [x.group.id, x.n]), [["b", 7], ["c", null]]);
  const all = [grp({ id: "1" }), grp({ id: "2", state: "closed" }), grp({ id: "3", centre: "Kochi" })], f = { q: "", t: "", k: "", c: "", l: "", s: "active" };
  assert.deepEqual(filterGroups(all, f).map((g) => g.id), ["1", "3"]);
  assert.deepEqual(filterGroups(all, { ...f, s: "all", q: "kollam" }).map((g) => g.id), ["1", "2"]);
  assert.equal(isWebLink("https://chat.whatsapp.com/x"), true);
  assert.equal(isWebLink("javascript:alert(1)"), false);
});

test("the pages: no program named, never the word sender, counts saved with one button", () => {
  const files = ["groups/page.tsx", "groups/GroupForm.tsx", "mandala/page.tsx", "mandala/AssignPanel.tsx", "mandala/Welcome.tsx", "mandala/MandalaSettings.tsx"].map((f) => `app/scheduling/${f}`);
  for (const f of [...files, "lib/waGroups.ts"]) { assert.doesNotMatch(src(f), /Inner Engineering/, f); assert.doesNotMatch(src(f), /\bsender/i, f); }
  assert.equal((src(files[0]).match(/rpc\("set_group_count"/g) ?? []).length, 1);
  assert.match(src(files[0]), /onClick=\{saveCounts\}>Save counts/);
});

const FILE = "sql/190_whatsapp_groups.sql", there = existsSync(new URL(`../${FILE}`, import.meta.url));
test("the groups SQL: row level security on every table, nothing for anon", { skip: there ? false : `${FILE} is not in the repo yet` }, () => {
  const sql = src(FILE).replace(/--.*$/gm, "");
  for (const t of ["wa_groups", "wa_group_counts", "wa_group_kinds", "request_supporters", "wa_settings"]) assert.match(sql, new RegExp(`alter table (public\\.)?${t}\\s+enable row level security`, "i"), t);
  assert.doesNotMatch(sql, /grant[^;]*\bto\b[^;]*\banon\b/i);
});

test("sql/193: the names only for Mandala Scheduling and admin, the count guard, and only imported mandala groups are closed", () => {
  const sql = src("sql/193_whatsapp_groups_fixes.sql"), body = sql.split("begin;\n")[1].split("commit;")[0];
  assert.equal(readdirSync(new URL("../sql", import.meta.url)).filter((f) => f.startsWith("193_")).length, 1);
  assert.doesNotMatch(body, /grant[^;]*\banon\b/i);
  assert.match(body, /revoke all on function public\.mandala_program_choices\(\) from public, anon/);
  assert.match(body, /before update of members on public\.wa_groups/);
  assert.match(body, /where group_type = 'Mandala' and state = 'active' and request_id is null and started_on is null/);
  assert.match(sql, /-- ROLLBACK/);
});
