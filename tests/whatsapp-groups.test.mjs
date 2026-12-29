// WhatsApp groups and Mandala Home: menus per role, contacts and the contacts file, the welcome message, the 40 days, and the SQL.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { PROGRAM_OFFERINGS, canTemplates, isAdmin, isCentreOnly, isCreative, isCreativeCoordinator, isHathaOnly, isStaff } from "../lib/scheduling.ts";
import { groupsOnly, landing, navTree, noRequests, outsideGroups, reachable } from "../lib/navTree.ts";
import { endsLine, withSavedCoordinators, recipientsOf, recipientFor, buildVcf, canCountGroup, changedCounts, contactName, contactOf, coordinatorsOf, defaultGroupName, endingWithin, fillWelcome, filterGroups, filterIshangas, ishangaLabel, firstTask, isRepeated, isWebLink, MANDALA_TASKS, mandalaDay, mandalaRows, mandalaStart, mandalaTasks, mergeTargets, programTitle, parseDays, placeLabel, readRules, ruleFor, ruleProblem, newRule, normalisePhone, parseContacts, parseCount, supporterChoices, supporterLabels, toDrafts, toSaved, vcfName, waLink } from "../lib/waGroups.ts";

const H = { isStaff, isAdmin, isCreative, isCreativeCoordinator, canTemplates, isCentreOnly, isHathaOnly };
const me = (roles) => ({ email: "x@example.org", full_name: "X", roles, centre_ids: ["c1"] });
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const HOME = "/scheduling/mandala", GROUPS = "/scheduling/groups", SET = "/scheduling/settings/mandala";
const menu = (roles, at = "/scheduling") => navTree(me(roles), at, H).map((a) => [a.label, a.items.map((i) => i.label)]);
const pages = (roles) => reachable(navTree(me(roles), "/scheduling", H));

test("Mandala Scheduling has Mandala Home, Groups and the Mandala settings only; a centre coordinator also My groups", () => {
  assert.deepEqual(menu(["mandala_scheduling"]), [["Groups", ["Mandala Home", "Groups"]], ["Settings", ["Mandala"]]]);
  assert.deepEqual(menu(["requester", "mandala_scheduling"]).slice(-2), [["Groups", ["Mandala Home", "Groups"]], ["Settings", ["Mandala"]]]);
  assert.deepEqual(menu(["requester"]).at(-1), ["My groups", ["My groups"]]);
  assert.ok(!reachable(navTree({ ...me(["requester"]), centre_ids: [] }, "/scheduling", H)).includes(GROUPS));   // no centre, no groups
  assert.deepEqual(pages(["mandala_scheduling"]), [GROUPS, HOME, SET]);
});

test("admin has both pages, communication the list; no other role gains them", () => {
  assert.ok([HOME, GROUPS, SET].every((p) => pages(["admin"]).includes(p)));
  assert.ok(pages(["communication"]).includes(GROUPS) && !pages(["communication"]).includes(HOME));
  for (const r of ["scheduling", "hatha_scheduling", "web_update", "website_admin", "creative_coordinator", "creative_volunteer"]) {
    assert.ok(!pages([r]).some((p) => [HOME, GROUPS, SET].includes(p)), r);
    // Together with a groups role the person keeps their own pages and gains the groups ones.
    const both = pages([r, "mandala_scheduling"]);
    assert.ok(both.includes(GROUPS) && pages([r]).every((p) => both.includes(p)), r);
  }
});

test("people with only these roles start on their own page, have no New request, and no other page by a link", () => {
  assert.equal(landing(me(["mandala_scheduling"])), HOME);
  assert.equal(landing(me(["website_admin"])), "/scheduling/settings/website-sessions");   // as before
  for (const r of ["admin", "scheduling", "requester", "communication"]) { assert.equal(landing(me([r, "mandala_scheduling"])), null, r); assert.equal(noRequests(me([r, "mandala_scheduling"])), false, r); }
  assert.equal(groupsOnly(me([])), false);
  for (const p of ["/scheduling/ishangas", "/scheduling/new", "/scheduling/people", "/scheduling/settings/fees", "/scheduling/groupsx"]) assert.equal(outsideGroups(me(["mandala_scheduling"]), p), true, p);
  for (const p of [HOME, GROUPS, SET, "/scheduling/account"]) assert.equal(outsideGroups(me(["mandala_scheduling"]), p), false, p);
  assert.match(src("app/scheduling/settings/layout.tsx"), /settings\/mandala"\) \? !!me\?\.roles\.some\(\(r\) => r === "admin" \|\| r === "mandala_scheduling"\)/);
  assert.equal(outsideGroups(me(["scheduling"]), "/scheduling/ishangas"), false);
  const l = src("app/scheduling/layout.tsx");
  assert.match(l, /creativeOnly \|\| noRequests\(me\) \? null/);
  assert.match(l, /outsideGroups\(me, pathname\) \? <NotAvailableCard \/>/);
});

test("Team offers the role, with a description", () => {
  const p = src("app/scheduling/people/page.tsx");
  for (const [r, l] of [["mandala_scheduling", "Mandala Scheduling"]]) {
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
  assert.deepEqual(r.fix.map((x) => [x.line, x.why]), [[7, "The name is missing"], [8, "The phone number is not valid. For a number outside India, start with + and the country code"], [9, "The same number is on line 2"]]);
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
  const v = { contact: "Anu", program: "IE", centre: "Kollam", end: "5 Jan 2027", group: "{main}", days: "48", main: "Swami X", supporters: "A, B" };
  assert.equal(fillWelcome("Hi {contact},\r\n{program} {centre} {end} {group} {days} {main} {supporters} {other} {contact}", v), "Hi Anu,\nIE Kollam 5 Jan 2027 {main} 48 Swami X A, B {other} Anu");
  assert.equal(waLink("98765 43210", "a b&c\nd"), "https://wa.me/919876543210?text=a%20b%26c%0Ad");
  assert.equal(waLink(null, "x"), null);
});

const T = "2026-12-28";
const prog = (id, centre, start_date, end_date) => ({ id, program_name: "P", centre, start_date, end_date, main_id: null, main_name: null, supporter_ids: [], supporter_names: [] });
const grp = (x) => ({ id: "g", name: "G", group_type: "Mandala", kind: null, district: null, centre: "Kollam", language: null, members: 0, link: null, contact_email: null, request_id: "r1", started_on: "2026-12-20", state: "active", merge_into: null, merged_on: null, counted_at: null, city_id: null, welcome_sent_at: null, ...x });

test("the assign window: ends today up to the days set, soonest first", () => {
  const list = [prog("late", "A", "2027-01-05", "2027-01-08"), prog("in", "A", "2027-01-01", "2027-01-07"), prog("past", "A", "2026-12-20", "2026-12-27"), prog("today", "A", "2026-12-28", null), prog("none", "A", null, null)];
  assert.deepEqual(endingWithin(list, T, 10).map((p) => p.id), ["today", "in"]);
});

test("the 40 days count from the program's Sunday, which is day 1", () => {
  assert.equal(mandalaStart(prog("a", "A", "2026-12-30", "2027-01-05")), "2027-01-03");   // Wednesday to Tuesday
  assert.equal(mandalaStart(prog("a", "A", "2026-12-31", "2027-01-03")), "2027-01-03");   // ends on the Sunday
  assert.equal(mandalaStart(prog("a", "A", "2026-12-28", "2026-12-29")), "2026-12-29");   // no Sunday in it: its last day
  assert.equal(mandalaStart(prog("a", "A", "2026-12-28", null)), "2026-12-28");
  assert.equal(mandalaStart(prog("a", "A", null, null)), null);
  assert.equal(mandalaDay("2026-12-27", "2026-12-27"), 1);
  assert.equal(mandalaDay("2026-12-27", "2027-02-04"), 40);
});

const rowsOf = (programs, groups = [], today = T) => { const r = mandalaRows(programs, groups, readRules(["P"]), today); return { running: r.running.map((x) => [x.program.id, x.day, x.group?.id ?? null]), merge: r.merge.map((x) => [x.program.id, x.why, x.group?.id ?? null]) }; };

test("running: a program that has ended, up to day 40, with or without a group", () => {
  const list = [prog("d40", "A", "2026-11-18", "2026-11-19"), prog("ie", "A2", "2026-11-18", "2026-11-24"), prog("yesterday", "B", "2026-12-21", "2026-12-27"), prog("today", "C", "2026-12-22", "2026-12-28"), prog("later", "D", "2026-12-23", "2026-12-29"), prog("none", "E", null, null)];
  assert.deepEqual(rowsOf(list, [grp({ id: "g1", request_id: "d40" })]), { running: [["d40", 40, "g1"], ["ie", 37, null], ["yesterday", 2, null]], merge: [] });
});

test("to merge: day 40 is over, or the same program has started again at the centre; then it is not in Running too", () => {
  assert.deepEqual(rowsOf([prog("d41", "A", "2026-11-12", "2026-11-18"), prog("d42", "B", "2026-11-11", "2026-11-17")], [grp({ id: "a", request_id: "d41" }), grp({ id: "b", request_id: "d42" })]), { running: [], merge: [["d42", "Day 40 is over", "b"], ["d41", "Day 40 is over", "a"]] });
  // past day 40 with no group: the mandala is over, even when the next program has started
  assert.deepEqual(rowsOf([prog("old", "A", "2026-10-10", "2026-10-15"), prog("n", "A", "2026-12-28", "2027-01-03")]), { running: [], merge: [] });
  const own = prog("r1", "Kollam", "2026-12-16", "2026-12-22");
  assert.deepEqual(rowsOf([own, prog("r2", "Kollam", "2026-12-28", "2027-01-03")], [grp({})]), { running: [], merge: [["r1", "Next P started on 28 Dec 2026", "g"]] });
  // not started yet, another centre, or one that was going on at the same time: not the next one
  assert.deepEqual(rowsOf([own, prog("r2", "Kollam", "2026-12-29", "2027-01-04"), prog("r3", "Kochi", "2026-12-24", "2026-12-30"), prog("r4", "Kollam", "2026-12-18", "2026-12-30")]).running.map((x) => x[0]), ["r1"]);
});

test("to merge: another program, or another offering, starting at the centre does not end a running group", () => {
  const at = (id, program_name, start, end, offerings) => ({ ...prog(id, "Kollam", start, end), program_name, offerings });
  const rules = readRules([{ program: "IE", days: 40, word: "mandala" }, { program: "Temple", offering: "RD", days: 21, word: "RD" }, { program: "Temple", offering: "X", days: 10, word: "X" }]);
  const merge = (...list) => mandalaRows(list, [grp({})], rules, T).merge.map((x) => [x.program.id, x.why]);
  const ie = at("r1", "IE", "2026-12-16", "2026-12-20"), rd = at("r1", "Temple", "2026-12-20", "2026-12-20", ["RD"]);
  assert.deepEqual(merge(ie, at("n", "Temple", "2026-12-27", "2026-12-27", ["RD"])), []);
  assert.deepEqual(merge(rd, at("n", "IE", "2026-12-27", "2026-12-30")), []);
  assert.deepEqual(merge(rd, at("n", "Temple", "2026-12-27", "2026-12-27", ["X"])), []);
  assert.deepEqual(merge(rd, at("n", "Temple", "2026-12-27", "2026-12-27", ["RD"])), [["r1", "Next Temple started on 27 Dec 2026"]]);
  assert.deepEqual(merge(ie, at("o", "Temple", "2026-12-24", "2026-12-24", ["RD"]), at("n", "IE", "2026-12-27", "2026-12-30")), [["r1", "Next IE started on 27 Dec 2026"]]);
});

test("a rule whose group stays: it runs its days, is never to merge, and then leaves the lists", () => {
  const raw = [{ program: "P", days: 21, name: "RD {place}", keep: true }], rules = readRules(raw);
  assert.deepEqual(toSaved(toDrafts(raw)), raw);
  assert.ok(!("keep" in toSaved([{ ...toDrafts(raw)[0], keep: false }])[0]) && !("keep" in readRules(["P"])[0]));
  const p = prog("r1", "Kollam", "2026-12-20", "2026-12-20"), again = prog("n", "Kollam", "2026-12-27", "2026-12-28"), old = prog("r1", "Kollam", "2026-12-01", "2026-12-02");
  const g = [grp({ welcome_sent_at: "2026-12-20T05:00:00Z" })];
  assert.deepEqual(tasksOf([p, again], g, 0, rules).running, ["r1: Day 9 of 21"]);
  assert.deepEqual([tasksOf([p, again], g, 0, rules).merge, tasksOf([old], g, 10, rules)], [[], none]);
  assert.deepEqual(tasksOf([old], g).running, ["r1: Day 27 of 40"]);
  assert.deepEqual(tasksOf([prog("s", "A", "2027-01-02", "2027-01-02")], [], 10, rules).assign, ["s: Ends in 5 days · 21 days, then the group stays"]);
  assert.match(src("app/scheduling/settings/mandala/page.tsx"), /The group stays<\/option>/);
});

test("a merged or closed program is finished; an imported group is never listed or matched", () => {
  const p = [prog("r1", "Kollam", "2026-12-16", "2026-12-22")];
  for (const state of ["merged", "closed"]) assert.deepEqual(rowsOf(p, [grp({ state })]), { running: [], merge: [] }, state);
  const imported = grp({ id: "imp", request_id: null, started_on: null });
  assert.deepEqual(rowsOf([], [imported]), { running: [], merge: [] });
  assert.deepEqual(rowsOf(p, [imported]).running, [["r1", 9, null]]);   // the same centre: still "Group not named yet"
});

const tasksOf = (programs, groups = [], days = 10, rules = readRules(["P"])) => { const r = mandalaTasks(programs, groups, rules, T, days); return { ...Object.fromEntries(Object.entries(r.lists).map(([k, v]) => [k, v.map((x) => `${x.program.id}: ${x.line}`)])), assigned: r.assigned.map((x) => `${x.program.id}: ${x.line}`) }; };
const none = { assign: [], create: [], welcome: [], merge: [], running: [], assigned: [] };

test("the tasks: about to end, supporters and a group are to assign; then the message; saved ones stay under Assigned", () => {
  const p = { ...prog("s", "A", "2026-12-28", "2027-01-03") }, sup = { ...p, supporter_ids: ["t1"] }, g = grp({ request_id: "s" });
  assert.deepEqual(tasksOf([p]), { ...none, assign: ["s: Ends in 6 days · Group runs 40 days"] });
  assert.deepEqual(tasksOf([p], [], 5), none);
  assert.deepEqual(tasksOf([sup]), { ...none, assign: ["s: Ends in 6 days · Group runs 40 days"] });                                             // no group yet
  assert.deepEqual(tasksOf([p], [g]), { ...none, assign: ["s: Ends in 6 days · Group runs 40 days"], welcome: ["s: Not sent yet · Group runs 40 days"] });            // no supporters yet
  assert.deepEqual(tasksOf([sup], [g]), { ...none, welcome: ["s: Not sent yet · Group runs 40 days"], assigned: ["s: Message not sent yet · Group runs 40 days"] });
  assert.deepEqual(tasksOf([sup], [{ ...g, welcome_sent_at: "2026-12-28T05:00:00Z" }]), { ...none, assigned: ["s: Message sent · Group runs 40 days"] });
  assert.deepEqual(tasksOf([sup], [{ ...g, state: "closed" }]), none);
  assert.deepEqual(tasksOf([prog("t", "A", "2026-12-27", "2026-12-28"), prog("m", "B", "2026-12-28", "2026-12-29")]).assign, ["t: Ends today · Group runs 40 days", "m: Ends tomorrow · Group runs 40 days"]);
});

test("the tasks: ended without a group is to create; with one it runs, then merges, and is never in both", () => {
  const p = prog("r1", "Kollam", "2026-12-16", "2026-12-22"), next = prog("n", "Kollam", "2026-12-28", "2027-01-20"), sent = { welcome_sent_at: "2026-12-23T05:00:00Z" };
  assert.deepEqual(tasksOf([p]), { ...none, create: ["r1: Day 9 of 40"], running: ["r1: Day 9 of 40 · Group not named yet"] });
  assert.deepEqual(tasksOf([p], [grp({})]), { ...none, welcome: ["r1: Not sent yet · Day 9 of 40"], running: ["r1: Day 9 of 40"] });
  assert.deepEqual(tasksOf([p], [grp(sent)]), { ...none, running: ["r1: Day 9 of 40"] });
  assert.deepEqual(tasksOf([p, next], [grp({})]), { ...none, merge: ["r1: Next P started on 28 Dec 2026 · Day 9 of 40"] });
  assert.deepEqual(tasksOf([p, next]), { ...none, create: ["r1: Next P started on 28 Dec 2026 · Day 9 of 40"] });   // nothing to merge without a group
  assert.deepEqual(tasksOf([prog("old", "A", "2026-10-10", "2026-10-15")]), none);
});

test("the first number above zero opens; five numbers in the order of the work", () => {
  assert.deepEqual(MANDALA_TASKS.map((x) => x[1]), ["Assign supporters", "Name the group", "Create group, add members", "Running", "To merge"]);
  assert.equal(firstTask({ assign: [], create: [], welcome: [], merge: [1], running: [1] }), "merge");
  assert.equal(firstTask({ assign: [], create: [], welcome: [], merge: [], running: [1] }), "running");
  assert.equal(firstTask({ assign: [], create: [], welcome: [1], merge: [1], running: [1] }), "welcome");
  assert.equal(firstTask({ assign: [], create: [], welcome: [], merge: [], running: [] }), "assign");
});

test("Mandala Home: tiles, the list, and the chosen program beside it (its own screen on phones)", () => {
  const f = (n) => src(`app/scheduling/mandala/${n}.tsx`), page = f("page"), detail = f("Detail"), sup = f("Supporters"), msg = f("Message"), add = f("AddIshanga");
  for (const c of ['"ovst five"', "aria-pressed={task === k}", 'lists[k].length ? "" : " zero"', "<Pager", "Nothing to do here.", 'href="/scheduling/settings/mandala"', 'useUrlState({ t: ""', "useDetailScreen(", "endsLine(", "<Detail key={item.program.id}"]) assert.ok(page.includes(c), c);
  assert.ok(detail.includes("<DetailBack") && detail.includes("Mark merged"));
  const order = (t, ...w) => w.map((x) => { assert.ok(t.includes(x), x); return t.indexOf(x); }).reduce((p, n) => { assert.ok(n > p, `${w}`); return n; }, -1);
  order(detail, "<DetailBack", "Main Ishanga", "<Supporters", "<Message", "Save the supporters first");
  order(sup, "Supporting Ishangas</h3>", "wmch", ">Add Ishanga<", "Group name</label>", ">Save<");
  order(msg, "Welcome message</h3>", "To: <b>", "Other contacts", "wmpv", "Edit wording", "Contacts file</h3>", "<textarea", "Prefix for the names", "to fix", "Send on WhatsApp</button>", "Download contacts (.vcf)</button>", "Mark sent</button>");
  assert.match(detail, /const ready = !!g && \(p\.supporter_ids \?\? \[\]\)\.length > 0;/);      // the message waits for both
  for (const [t, one] of [[msg, "Send on WhatsApp</button>"], [msg, "Mark sent</button>"], [sup, ">Save<"]]) assert.equal(t.split(one).length, 2, one);   // no button twice
  for (const t of [page, detail, sup, msg, add]) assert.doesNotMatch(t, />Close<|"Close"|className="?\{?`?stc|<table/);
  assert.match(add, /role="dialog"[\s\S]*Search a name or centre[\s\S]*ishangaLabel\(t\)[\s\S]*>Done</);
  const css = src("app/scheduling/scheduling.css");
  assert.match(css, /\.wmg\{display:grid;grid-template-columns:minmax\(0,1fr\) minmax\(0,2fr\)/);
  assert.match(css, /\.wmg>\.wmd\{position:fixed;inset:0/);
  assert.match(css, /\.wmact\{position:fixed;left:0;right:0;bottom:0/);
  const set = src("app/scheduling/settings/mandala/page.tsx"), gr = src("app/scheduling/groups/page.tsx");
  assert.match(set, /<SetPage title="Mandala"/);
  assert.equal((set.match(/>Save</g) ?? []).length, 1);
  assert.ok(gr.includes("rq cmp cmrow") && gr.includes('"cardh cmflt"') && !gr.includes("<table"));
  assert.doesNotMatch(gr, /" sel"/);   // on a phone .sel is the full-screen request, which has its own back arrow
});

test("a line of the list: the last day and how far it is", () => {
  assert.deepEqual(["2027-01-05", "2026-12-29", T, "2026-12-27", "2026-12-08"].map((e) => endsLine(prog("a", "A", "2026-12-01", e), T)), ["5 Jan · in 8 days", "29 Dec · tomorrow", "28 Dec · today", "27 Dec · yesterday", "8 Dec · 20 days ago"]);
  assert.equal(endsLine(prog("a", "A", null, null), T), "");
});

const T1 = "Temple offerings", RD = "Rudraksha Diksha", LS = "Live streaming";
const NAME = "{centre} {month} Mandala";
const rule = (program, days = 40, offering, name = NAME) => ({ program, ...(offering ? { offering } : {}), days, name });

test("the rules: a plain name means 40 days and the default group name; an object says its own", () => {
  assert.deepEqual(PROGRAM_OFFERINGS[T1], [RD, LS]);
  assert.deepEqual(readRules(["P", { program: T1, offering: RD, days: 48, word: " diksha " }, { program: "Q", offerings: [] }, { program: "R", days: "21", word: "" }, 5, null, {}]),
    [rule("P"), rule(T1, 48, RD, "{centre} diksha {month}"), rule("Q"), rule("R", 21)]);
  assert.deepEqual(readRules(null), []);
  for (const bad of [0, 121, 1.5, -3, "x", null]) assert.equal(readRules([{ program: "P", days: bad }])[0].days, 40, String(bad));
  assert.deepEqual(["1", "120", "0", "121", "", "4.5"].map(parseDays), [1, 120, null, null, null, null]);
});

test("ruleFor: an offering rule only for a request with that offering, the program's own rule for the rest", () => {
  const rd = rule(T1, 48, RD), ls = rule(T1, 21, LS), whole = rule(T1, 30);
  assert.equal(ruleFor([rd], T1, [LS]), null);
  assert.equal(ruleFor([rd], T1, []), null);
  assert.equal(ruleFor([rd], "P", [RD]), null);
  assert.equal(ruleFor([rd, ls], T1, [LS]), ls);
  assert.equal(ruleFor([rd, ls], T1, [LS, RD]), rd);         // both: the first rule
  assert.equal(ruleFor([whole, rd], T1, [RD]), rd);
  assert.equal(ruleFor([whole, rd], T1, [LS]), whole);
  assert.equal(ruleFor([rd, ls], T1, undefined), rd);        // before sql/196 the offerings are not known
});

test("two rules with different days give different results for the same dates", () => {
  const rules = [rule("P", 40), rule("Q", 48)], sent = { welcome_sent_at: "2026-11-20T05:00:00Z" };
  const at = (start, end) => [prog("p", "A", start, end), { ...prog("q", "B", start, end), program_name: "Q" }], gs = [grp({ id: "gp", request_id: "p", ...sent }), grp({ id: "gq", request_id: "q", ...sent })];
  const old = at("2026-11-12", "2026-11-18");   // Sunday 15 Nov is day 1: day 44 today
  assert.deepEqual(tasksOf(old, gs, 10, rules), { ...none, merge: ["p: Day 40 is over"], running: ["q: Day 44 of 48"] });
  assert.deepEqual(tasksOf(old, [], 10, rules), { ...none, create: ["q: Day 44 of 48"], running: ["q: Day 44 of 48 · Group not named yet"] });
  assert.deepEqual(tasksOf(at("2026-12-16", "2026-12-22"), gs, 10, rules).running, ["p: Day 9 of 40", "q: Day 9 of 48"]);
  assert.deepEqual(tasksOf(at("2026-12-28", "2027-01-03"), [], 10, rules).assign, ["p: Ends in 6 days · Group runs 40 days", "q: Ends in 6 days · Group runs 48 days"]);
  const temple = { ...prog("t", "A", "2026-12-20", "2026-12-20"), program_name: T1 }, one = [rule(T1, 5, RD), rule(T1, 60)];
  assert.deepEqual([[RD], [LS]].map((offerings) => tasksOf([{ ...temple, offerings }], [], 10, one).running), [[], ["t: Day 9 of 60 · Group not named yet"]]);
  assert.equal((src("lib/waGroups.ts").match(/\b40\b/g) ?? []).length, 1);   // the default, and nowhere else
  assert.doesNotMatch(src("lib/waGroups.ts"), /MANDALA_DAYS/);
});

test("the rules list: read into rows and saved back; a repeated program and offering is refused", () => {
  const d = (program, offering = "", days = "40", name = NAME) => ({ program, offering, days, name });
  const saved = ["P", { program: T1, offering: RD, days: 48, name: "RD {place}" }, { program: T1, days: 21 }];
  assert.deepEqual(toDrafts(saved), [d("P"), d(T1, RD, "48", "RD {place}"), d(T1, "", "21")]);
  assert.deepEqual(toSaved(toDrafts(saved)), [rule("P"), rule(T1, 48, RD, "RD {place}"), rule(T1, 21)]);   // Any is saved with no offering
  assert.ok(!("offering" in toSaved([d("P")])[0]));
  assert.deepEqual(toDrafts([]), []);
  assert.deepEqual(toSaved([]), []);
  assert.deepEqual(toSaved([d("P", "", " 7 ", "  ")]), [rule("P", 7)]);
  const twice = [d(T1, RD), d(T1), d(T1, LS), d(T1, RD, "10"), d("P"), d("P")];   // the same program with another offering is fine
  assert.deepEqual(twice.map((_, i) => isRepeated(twice, i)), [false, false, false, true, false, true]);
  assert.match(ruleProblem(twice, 3), /program and offering are already/);
  assert.match(ruleProblem(twice, 5), /program is already/);
  assert.equal(toSaved(twice), null);
  assert.equal(isRepeated([newRule(), newRule()], 1), false);   // two empty rows: "Choose the program"
  assert.match(ruleProblem([newRule()], 0), /Choose the program/);
  for (const days of ["0", "121", "", "2.5"]) assert.match(ruleProblem([d("P", "", days)], 0), /1 to 120/, days);
  assert.equal(programTitle({ ...prog("a", "A", null, null), offerings: [RD] }), "P: Rudraksha Diksha");
  assert.equal(programTitle(prog("a", "A", null, null)), "P");
  assert.deepEqual(["Shiva Temple", " ", null, "A"].map((place) => placeLabel({ ...prog("a", "A", null, null), place })), ["A · Shiva Temple", "A", "A", "A"]);
  assert.match(src("app/scheduling/RequestForm.tsx"), /PROGRAM_OFFERINGS\["Temple offerings"\]/);   // one list for the form and the setting
  const page = src("app/scheduling/settings/mandala/page.tsx");
  for (const l of ["Programs that start a WhatsApp group when they end", "No program starts a group yet. Add a rule.", "Add rule", "Runs for (days)", ">Group name<", "Remove", ">Any<"]) assert.ok(page.includes(l), l);
  assert.doesNotMatch(page, /type="checkbox"|Temple|Rudraksha/);
  const p = prog("a", "Pathanamthitta", "2026-12-30", "2027-01-05");
  assert.equal(defaultGroupName(p, "IE {centre} {month} Mandala"), "IE Pathanamthitta Jan 2027 Mandala");   // the user's format; the month it ends in
  assert.deepEqual([{ ...p, place: "Shiva Temple" }, p].map((x) => defaultGroupName(x, "RD {place} {x}")), ["RD Shiva Temple {x}", "RD Pathanamthitta {x}"]);
  assert.equal(defaultGroupName({ ...p, start_date: null, end_date: null }), "Pathanamthitta Mandala");
});

test("Temple offerings has its own tile on the request form", () => {
  const f = src("app/scheduling/RequestForm.tsx");
  assert.match(f, /const TOP = \[[^\]]*"Temple offerings"\]/);
  assert.doesNotMatch(f, /"Free offerings": \[[^\]]*Temple offerings/);
  assert.match(src("sql/197_temple_offerings_own_tile.sql"), /set form_group = null, sort_order = 45 where name = 'Temple offerings'/);
});

test("sql/196: the same confirmed list, with offerings and place", () => {
  const sql = src("sql/196_mandala_offerings_and_place.sql");
  assert.match(sql, /r\.status in \('Awaiting Web Update', 'Web updated'\)/);
  assert.match(sql, /offerings jsonb, place text\)/);
  assert.match(sql, /revoke all on function public\.mandala_confirmed_programs\(\) from public, anon/);
  assert.doesNotMatch(sql, /grant[^;]*\banon\b/i);
});

test("merge targets: the centre's running Meditators groups, largest first; its district's when it has none", () => {
  const m = (id, x) => grp({ id, name: id, group_type: "Meditators", request_id: null, ...x });
  assert.deepEqual(mergeTargets(grp({}), [m("small", { members: 5 }), m("big", { members: 50 }), m("closed", { members: 90, state: "closed" }), m("far", { centre: "Kochi", members: 99 }), grp({ id: "x" })]).map((g) => g.id), ["big", "small"]);
  const near = [m("d1", { centre: "Kollam / Kottarakara", district: "Kollam", members: 3 }), m("d2", { centre: "X", district: "Kollam", members: 9 }), m("e", { centre: "Y", district: "Idukki" })];
  assert.deepEqual(mergeTargets(grp({ district: "Kollam" }), near).map((g) => g.id), ["d2", "d1"]);
  assert.deepEqual(mergeTargets(grp({}), near), []);
});

const co = (email, full_name, centre_ids, phone = "9876543210") => ({ email, full_name, phone, centre_ids });

test("the point of contact is one of the centre's coordinators, by name, and no one else is picked", () => {
  const all = [co("a@x", "Anu", ["c1"]), co("b@x", "Binu", ["c1", "c2"]), co("d@x", "Devi", null)];
  assert.deepEqual(coordinatorsOf(all, "c1").map((x) => x.full_name), ["Anu", "Binu"]);
  assert.deepEqual([coordinatorsOf(all, "c3"), coordinatorsOf(all, null)], [[], []]);
  assert.equal(contactOf(all, "c1", null).full_name, "Anu");       // none chosen: the centre's first
  assert.equal(contactOf(all, "c1", "B@x").full_name, "Binu");
  assert.equal(contactOf(all, "c2", "a@x").full_name, "Binu");     // no longer that centre's coordinator
  assert.equal(contactOf(all, "c3", "a@x"), null);
  const w = src("app/scheduling/mandala/Message.tsx");
  assert.match(w, /waLink\(r\?\.phone, textFor\(r\)\)/);
  assert.match(src("lib/waGroups.ts"), /contact: contact\?\.name/);
  const f = src("app/scheduling/PointOfContact.tsx");
  assert.match(f, />Point of contact</);
  assert.doesNotMatch(f, /<input|>\{(c|now)\.email\}</);          // chosen by name, no email shown or typed
  for (const p of ["groups/GroupForm.tsx"]) assert.match(src(`app/scheduling/${p}`), /<PointOfContact/, p);
  for (const p of ["groups/GroupForm.tsx", "groups/page.tsx", "mandala/Detail.tsx", "mandala/Supporters.tsx", "mandala/Message.tsx", "PointOfContact.tsx", "people/page.tsx"]) assert.doesNotMatch(src(`app/scheduling/${p}`), /Can update the count|Contact name"|Contact phone<|group_contact\b/, p);
});

test("a centre with no coordinator in Team uses the name and phone of Settings > Centres", () => {
  const team = [co("a@x", "Anu", ["c1"])], saved = (city_id, name, phone = "9000000001") => ({ city_id, kind: "coordinator", name, phone });
  const all = withSavedCoordinators(team, [saved("c1", "Old Name"), saved("c2", "Chitra"), saved("c3", " ")]);
  assert.deepEqual(["c1", "c2", "c3"].map((c) => contactOf(all, c, null)?.full_name ?? null), ["Anu", "Chitra", null]);   // Team first; a blank name is nobody
  assert.deepEqual([contactOf(all, "c2", "a@x").full_name, contactOf(all, "c2", null).email, contactOf(all, "c2", null).phone], ["Chitra", null, "9000000001"]);
  assert.equal(contactOf(withSavedCoordinators([co("n@x", "New", ["c2"])], [saved("c2", "Chitra")]), "c2", null).full_name, "New");   // once they get a login
  const q = src("sql/200_mandala_reads_centre_people.sql").replace(/--.*/g, "");
  assert.match(q, /for select to authenticated\s+using \(has_role\('mandala_scheduling'\)\)/);
});

test("the welcome message goes to the Meditators coordinator first; Potential meditators and the centre coordinator can be chosen", () => {
  const per = (kind, name, phone, city_id = "c1") => ({ city_id, kind, name, phone });
  const people = [per("coordinator", "Chitra", "9000000003"), per("potential_meditators", "Pia", "9000000002"), per("meditators", "Mani", "9000000001"), per("meditators", "Far", "9000000009", "c2")];
  const list = recipientsOf(people, withSavedCoordinators([], people), "c1");
  assert.deepEqual(list.map((x) => [x.name, x.role]), [["Mani", "Meditators"], ["Pia", "Potential meditators"], ["Chitra", "Centre coordinator"]]);
  assert.equal(recipientFor(list, null).name, "Mani");
  assert.equal(recipientFor(list, list[2].id).name, "Chitra");
  const one = recipientsOf([per("meditators", "Mani", "9000000001"), per("potential_meditators", "Mani K", "+91 90000 00001")], [], "c1");
  assert.deepEqual(one.map((x) => [x.name, x.role]), [["Mani", "Meditators, Potential meditators"]]);       // the same phone: listed once
  assert.equal(recipientFor(recipientsOf([per("meditators", "Mani", ""), per("potential_meditators", "Pia", "9000000002")], [], "c1"), null).name, "Pia");   // no phone: the next one
  assert.equal(recipientFor(recipientsOf(people, [], null), null), null);
  const two = (name, phone) => recipientsOf([per("meditators", name, phone)], [], "c1").map((x) => [x.name, x.phone]);
  assert.deepEqual(two("Anu / Binu", "9000000001 / +919000000002"), [["Anu", "9000000001"], ["Binu", "+919000000002"]]);   // two people in one box
  assert.deepEqual(two("Anu", "9000000001, 9000000002"), [["Anu", "9000000001"], ["Anu", "9000000002"]]);
  assert.deepEqual(two("Anu", "12"), [["Anu", "12"]]);
});

test("supporting Ishangas: name and centre, searched by either, IE, Satsang or SPS only, never the main one", () => {
  const t = (id, name, centre, capabilities = ["SPS"]) => ({ id, name, centre, capabilities });
  const all = [t("1", "Anu", "Kollam"), t("2", "Binu", null, ["satsang"]), t("3", "Devi", "Thrissur"), t("4", "Eby", "Kollam", ["Hatha teacher"])];
  assert.deepEqual(all.slice(0, 2).map(ishangaLabel), ["Anu · Kollam", "Binu"]);
  assert.equal(ishangaLabel({ name: "Anu" }), "Anu");          // before the database gives the centre
  assert.equal(ishangaLabel({ name: "Anu", centre: " " }), "Anu");
  const choices = supporterChoices(all, "3");
  assert.deepEqual(choices.map((x) => x.id), ["1", "2"]);
  assert.deepEqual(["", " KOLL ", "bin", "zz"].map((q) => filterIshangas(choices, q).map((x) => x.id)), [["1", "2"], ["1"], ["2"], []]);
  assert.deepEqual(supporterLabels({ ...prog("p", "A", null, null), supporter_ids: ["3", "9"], supporter_names: ["Devi", "Old Name"] }, all), ["Devi · Thrissur", "Old Name"]);
  assert.match(src("app/scheduling/mandala/Supporters.tsx"), /supporterLabels\([\s\S]*choices=\{supporterChoices\(ishangas, p\.main_id\)\}/);
});

test("counts go by role: admin, Mandala Scheduling and communication for every group, a centre coordinator for their own centres", () => {
  const own = { city_id: "c1" }, other = { city_id: "c2" };
  for (const r of ["admin", "mandala_scheduling", "communication"]) assert.ok(canCountGroup(me([r]), own) && canCountGroup(me([r]), other), r);
  assert.deepEqual([own, other, { city_id: null }].map((g) => canCountGroup(me(["requester"]), g)), [true, false, false]);
  for (const r of ["scheduling", "hatha_scheduling", "web_update", "website_admin", "creative_coordinator", "creative_volunteer"]) assert.equal(canCountGroup(me([r]), own), false, r);
  assert.match(src("app/scheduling/waData.ts"), /city_id: v\.cityId/);             // a new group belongs to its centre, or its coordinator would not see it
  assert.match(src("app/scheduling/groups/GroupForm.tsx"), /city_id: cityId/);
});

test("sql/194: confirmed requests only, and nothing for anon", () => {
  const sql = src("sql/194_mandala_confirmed_programs.sql");
  assert.match(sql, /r\.status in \('Awaiting Web Update', 'Web updated'\)/);
  assert.match(sql, /revoke all on function public\.mandala_confirmed_programs\(\) from public, anon/);
  assert.doesNotMatch(sql, /grant[^;]*\banon\b/i);
  assert.match(src("app/scheduling/mandala/page.tsx"), /rpc\("mandala_confirmed_programs"\)/);
  assert.doesNotMatch(src("app/scheduling/mandala/page.tsx"), /"mandala_programs"\)/);   // never the list with unconfirmed ones
});

test("names, supporters, counts, filters and links", () => {
  assert.equal(defaultGroupName(prog("a", "Kollam", "2027-01-05", null)), "Kollam Jan 2027 Mandala");
  const t = [{ id: "1", name: "A", capabilities: ["SPS"] }, { id: "2", name: "B", capabilities: ["satsang", "IE"] }, { id: "3", name: "C", capabilities: ["IE"] }, { id: "4", name: "D", capabilities: null }];
  assert.deepEqual(supporterChoices(t, "1").map((x) => x.id), ["2", "3"]);
  assert.deepEqual(["12", " 0 ", "", "-1", "1.5", "x"].map(parseCount), [12, 0, null, null, null, null]);
  assert.deepEqual(changedCounts({ a: "5", b: "7", c: "" }, [{ id: "a", members: 5 }, { id: "b", members: 5 }, { id: "c", members: 1 }, { id: "d", members: 1 }]).map((x) => [x.group.id, x.n]), [["b", 7], ["c", null]]);
  const all = [grp({ id: "1" }), grp({ id: "2", state: "closed" }), grp({ id: "3", centre: "Kochi" })], f = { q: "", t: "", k: "", c: "", l: "", s: "active" };
  assert.deepEqual(filterGroups(all, f).map((g) => g.id), ["1", "3"]);
  assert.deepEqual(filterGroups(all, { ...f, s: "all", q: "kollam" }).map((g) => g.id), ["1", "2"]);
  assert.equal(isWebLink("https://chat.whatsapp.com/x"), true);
  assert.equal(isWebLink("javascript:alert(1)"), false);
});

test("the pages: no program named, never the word sender, counts saved with one button", () => {
  const files = ["groups/page.tsx", "groups/GroupForm.tsx", "mandala/page.tsx", "mandala/Detail.tsx", "mandala/Supporters.tsx", "mandala/Message.tsx", "mandala/AddIshanga.tsx", "settings/mandala/page.tsx"].map((f) => `app/scheduling/${f}`);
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

test("sql/198: the database's own check on a changed count follows the same roles as the page", () => {
  const q = src("sql/198_group_counts_by_role.sql").replace(/--.*/g, "");
  for (const r of ["admin", "mandala_scheduling", "communication", "requester"]) assert.ok(q.includes(`has_role('${r}')`), r);
  assert.match(q, /old\.city_id::text = any \(u\.centre_ids::text\[\]\)/);
  assert.doesNotMatch(q, /contact_email/);
});
