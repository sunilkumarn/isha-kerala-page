// Announcement messages: the tag engine, versions and approval, the request card, the Messages screen and sql/177.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ALIASES, SAMPLE, TAGS, TAG_CHOICES, dateRange, durationWords, fillMessage, fromMarked, messageName, monthName, normalizeBody, numberWord, problems,
  tagsInUse, timeSlots, unknownToken,
} from "../lib/messageTags.ts";
import { approve, attachOnWebUpdated, cardFor, commItem, commList, downloadUrl, makeActive, nextPeriod, unapprove, variantOf } from "../lib/messageVersions.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
// The real Malayalam Inner Engineering 7-day message, as pasted, with # marks.
const marked = src("tests/fixtures/ie-7day-ml.txt").replace(/\r\n/g, "\n").replace(/\n+$/, "");
const route = src("app/api/request-message/route.ts");
const card = src("app/scheduling/AnnouncementCard.tsx");
const page = src("app/scheduling/settings/templates/page.tsx");
const editor = src("app/scheduling/settings/templates/MessageEditor.tsx");
const wa = src("app/scheduling/settings/templates/WaPreview.tsx");
const panel = src("app/scheduling/RequestPanel.tsx");
const comm = src("app/scheduling/communication/page.tsx");
const sql = src("sql/177_message_versions.sql");
const ctx = (o = {}) => ({ ...SAMPLE, ...o });

/* ---------- the tag engine ---------- */

test("paste → chips → fill: every marker but the Sunday line is recognised; with that line as typed text the message comes back exactly", () => {
  const body = fromMarked(marked, [SAMPLE], "Malayalam");
  assert.doesNotMatch(body, /#/);
  assert.equal(problems(body).length, 1);                     // there is no Sunday tag: that marker stays an unknown chip (a warning)
  assert.deepEqual(tagsInUse(body), ["month", "centre_name", "dates", "duration", "times", "address", "link", "contacts"]);
  const sunday = "ഞായർ (ജനുവരി 24) മാത്രം: രാവിലെ 6.00 – വൈകിട്ട് 5.00";
  const typed = body.replace(unknownToken(sunday), sunday);   // what the person does: keeps it as their own text
  assert.deepEqual(problems(typed), []);
  const f = fillMessage(typed, SAMPLE, "Malayalam");
  assert.equal(f.ready, true);
  // the one Dates format: the pasted "ജനുവരി 20 – 26, 2027" now reads "2027 ജനുവരി 20 മുതൽ 26 വരെ"; every other line is as pasted
  assert.equal(f.text, marked.replace(/#/g, "").replace("ജനുവരി 20 – 26, 2027", "2027 ജനുവരി 20 മുതൽ 26 വരെ"));
});

test("Dates: one day with its weekday; a range with month and year and never a weekday", () => {
  assert.equal(dateRange("2027-01-03", "2027-01-03", "English"), "Sunday, 3 January 2027");
  assert.equal(dateRange("2027-01-03", null, "Malayalam"), "2027 ജനുവരി 3, ഞായറാഴ്ച");
  assert.equal(dateRange("2027-02-03", "2027-02-09", "English"), "3 to 9 February 2027");
  assert.equal(dateRange("2027-02-03", "2027-02-09", "Malayalam"), "2027 ഫെബ്രുവരി 3 മുതൽ 9 വരെ");
  assert.equal(dateRange("2027-01-28", "2027-02-03", "English"), "28 January to 3 February 2027");
  assert.equal(dateRange("2027-01-28", "2027-02-03", "Malayalam"), "2027 ജനുവരി 28 മുതൽ ഫെബ്രുവരി 3 വരെ");
  assert.equal(dateRange("2026-12-28", "2027-01-03", "English"), "28 December 2026 to 3 January 2027");
  assert.equal(dateRange("2026-12-28", "2027-01-03", "Malayalam"), "2026 ഡിസംബർ 28 മുതൽ 2027 ജനുവരി 3 വരെ");
  assert.equal(dateRange("2028-02-29", null, "English"), "Tuesday, 29 February 2028");
  for (const l of ["English", "Malayalam"]) assert.doesNotMatch(dateRange("2027-02-03", "2027-02-09", l), /day|ാഴ്ച/);
  const wd = [["ഞായറാഴ്ച", "Sunday"], ["തിങ്കളാഴ്ച", "Monday"], ["ചൊവ്വാഴ്ച", "Tuesday"], ["ബുധനാഴ്ച", "Wednesday"], ["വ്യാഴാഴ്ച", "Thursday"], ["വെള്ളിയാഴ്ച", "Friday"], ["ശനിയാഴ്ച", "Saturday"]];
  wd.forEach(([ml, en], i) => {
    const d = `2027-01-${String(3 + i).padStart(2, "0")}`;
    assert.equal(dateRange(d, d, "Malayalam"), `2027 ജനുവരി ${3 + i}, ${ml}`);
    assert.equal(dateRange(d, d, "English"), `${en}, ${3 + i} January 2027`);
  });
});

test("month names, number words, durations and time slots", () => {
  assert.equal(monthName(2, "Malayalam"), "ഫെബ്രുവരി");
  assert.equal(numberWord(7, "Malayalam"), "ഏഴു");
  assert.equal(durationWords(7, "Malayalam"), "ഏഴു ദിവസം");
  assert.equal(durationWords(1, "English"), "one day");
  assert.equal(timeSlots({ batches: ["6:00 am", "6:00 pm"], timeFrom: "", timeTo: "" }, "Malayalam", 180), "രാവിലെ 6.00 – 9.00 -or- വൈകിട്ട് 6.00 – 9.00");
  assert.equal(timeSlots({ batches: ["6:00 pm"], timeFrom: "", timeTo: "" }, "English", 180), "6:00 – 9:00 pm");
});

test("the tag list: the ten offered tags, no Sunday tag, no 'old' labels; earlier placeholder names become chips", () => {
  assert.deepEqual(TAG_CHOICES.map((c) => c.label), ["Batch month", "Centre name", "Dates", "Duration in words", "Time slots", "Venue address", "Map link", "Link", "Contacts", "Optional line"]);
  assert.ok(!TAGS.sunday);
  for (const t of Object.values(TAGS)) assert.doesNotMatch(t.label, /old|legacy|sunday/i);
  assert.equal(normalizeBody("{centre} {date} {venue} {map} {contact} {url} {time}"), "{centre_name} {dates} {address} {map} {contacts} {link} {times}");
  for (const t of Object.values(ALIASES).filter(Boolean)) assert.ok(TAGS[t], t);
  const f = fillMessage("{centre} · {date} · {venue} · {url}", ctx({ start: "2027-02-03", end: "2027-02-09", centreMl: "കോഴിക്കോട്" }), "Malayalam");
  assert.equal(f.text, `കോഴിക്കോട് · 2027 ഫെബ്രുവരി 3 മുതൽ 9 വരെ · ${SAMPLE.addressMl} · isha.co/thrissur`);
  assert.match(problems("{nosuch}")[0], /unknown tag \{nosuch\}/);
});

test("an Optional line disappears when a tag on it is empty; a required empty tag is a visible gap, never dropped", () => {
  const body = "a\n{optional}Map: {map}\nb";
  assert.equal(fillMessage(body, ctx({ map: "" }), "English").text, "a\nb");
  assert.equal(fillMessage(body, ctx({ map: "https://m.app/x" }), "English").text, "a\nMap: https://m.app/x\nb");
  const g = fillMessage("Call {contacts}", ctx({ contacts: [] }), "English", "__");
  assert.deepEqual([g.ready, g.missing, g.text], [false, ["Contacts"], "Call __"]);
});

/* ---------- versions: attach, approve, unapprove, active ---------- */

const V7 = { id: "pl7", program_name: "Inner Engineering", days: 7, language: null, label: "IE 7 days" };
const tpl = (o) => ({ id: "t1", program_name: "Inner Engineering", label_id: "pl7", language: "Malayalam", versioning: "rolling", active_version: null, active: true, ...o });
const ver = (id, version, status, o = {}) => ({ id, template_id: "t1", version, period: null, body: `{centre_name} v${version}`, status, ...o });
const reqOf = (o = {}) => ({ program_name: "Inner Engineering", language: "Malayalam", start_date: "2027-01-20", end_date: "2027-01-26", details: {}, status: "Web updated", message_version_id: null, message_detached: false, cities: { name: "Thrissur", name_ml: "തൃശ്ശൂർ" }, ...o });

test("approving: 'Approve and make active', 'Approve only', and the first approval always becomes active", () => {
  let s = { templates: [tpl()], versions: [ver("a", 1, "draft"), ver("b", 2, "draft")] };
  s = approve(s, "a", false);
  assert.equal(s.templates[0].active_version, "a");                 // no active version yet: approving makes it active
  s = approve(s, "b", false);
  assert.equal(s.templates[0].active_version, "a");                 // Approve only
  s = approve({ ...s, versions: [...s.versions, ver("c", 3, "draft")] }, "c", true);
  assert.equal(s.templates[0].active_version, "c");                 // Approve and make active
  assert.throws(() => approve(s, "c", true), /Only a draft/);
});

test("make active works on any approved version, even an older one", () => {
  const s = { templates: [tpl({ active_version: "b" })], versions: [ver("a", 1, "approved"), ver("b", 2, "approved"), ver("c", 3, "draft")] };
  assert.equal(makeActive(s, "a").templates[0].active_version, "a");
  assert.throws(() => makeActive(s, "c"), /Only an approved/);
  assert.throws(() => makeActive({ ...s, templates: [tpl({ versioning: "monthly" })] }, "a"), /rolling/);
});

test("unapprove: back to draft, hidden on cards; the active falls back to the newest other approved version, or none", () => {
  const s = { templates: [tpl({ active_version: "c" })], versions: [ver("a", 1, "approved"), ver("b", 2, "approved"), ver("c", 3, "approved")] };
  const u = unapprove(s, "c");
  assert.equal(u.store.versions.find((v) => v.id === "c").status, "draft");
  assert.deepEqual([u.store.templates[0].active_version, u.active], ["b", 2]);
  const none = unapprove({ templates: [tpl({ active_version: "a" })], versions: [ver("a", 1, "approved")] }, "a");
  assert.deepEqual([none.store.templates[0].active_version, none.active], [null, null]);
  const notActive = unapprove(s, "a");
  assert.deepEqual([notActive.store.templates[0].active_version, notActive.active], ["c", 3]);
  // a card on the unapproved version now shows nothing
  const c = cardFor(reqOf({ message_version_id: "c" }), null, u.store, [V7]);
  assert.deepEqual([c.version.id, c.why], ["c", "not-approved"]);
});

test("rolling: a request gets the active version as it becomes Web updated, nothing without one; only approved versions show", () => {
  const s = { templates: [tpl({ active_version: "b" })], versions: [ver("a", 1, "approved"), ver("b", 2, "approved"), ver("c", 3, "draft")] };
  assert.equal(attachOnWebUpdated(reqOf(), "Awaiting Web Update", s, [V7]), "b");
  assert.equal(attachOnWebUpdated(reqOf(), "Web updated", s, [V7]), null);                       // already Web updated: no attach now
  assert.equal(attachOnWebUpdated(reqOf({ message_detached: true }), "Awaiting Web Update", s, [V7]), null);
  assert.equal(attachOnWebUpdated(reqOf(), "Awaiting Web Update", { ...s, templates: [tpl()] }, [V7]), null);   // no active version
  assert.equal(attachOnWebUpdated(reqOf({ status: "Awaiting Web Update" }), "Submitted", s, [V7]), null);
  assert.equal(cardFor(reqOf({ message_version_id: "a" }), null, s, [V7]).why, null);             // an older approved version still shows
  assert.equal(cardFor(reqOf({ message_version_id: "b", status: "Awaiting Web Update" }), null, s, [V7]).why, "not-web-updated");
  assert.equal(cardFor(reqOf({ message_detached: true }), null, s, [V7]).why, "detached");
  assert.equal(cardFor(reqOf(), null, s, [V7]).why, "not-attached");
  assert.equal(cardFor(reqOf(), null, { ...s, templates: [tpl()] }, [V7]).why, "no-active");
  assert.equal(cardFor(reqOf({ program_name: "Hatha Yoga" }), null, s, [V7]), null);              // no message for the program: no block
});

test("monthly: no attaching; the approved message of the program's month and year in the language", () => {
  const T = [tpl({ id: "m1", label_id: null, versioning: "monthly" }), tpl({ id: "m2", label_id: null, versioning: "monthly", language: "English" })];
  const s = { templates: T, versions: [
    ver("j", 1, "approved", { template_id: "m1", period: "2027-01" }), ver("f", 2, "draft", { template_id: "m1", period: "2027-02" }),
    ver("je", 1, "approved", { template_id: "m2", period: "2027-01" }),
  ] };
  const jan = cardFor(reqOf(), null, s, []);
  assert.deepEqual([jan.version.id, jan.why, jan.languages], ["j", null, ["English", "Malayalam"]]);
  assert.equal(cardFor(reqOf(), "English", s, []).version.id, "je");
  assert.equal(cardFor(reqOf({ start_date: "2027-02-03", end_date: "2027-02-09" }), null, s, []).why, "no-month");   // February is a draft
  assert.equal(cardFor(reqOf({ start_date: "2026-01-20", end_date: "2026-01-26" }), null, s, []).why, "no-month");   // same month, other year
  assert.equal(attachOnWebUpdated(reqOf(), "Awaiting Web Update", s, []), null);
  // unapprove January: a January request shows nothing
  const noJan = { ...s, versions: s.versions.map((v) => (v.id === "j" || v.id === "je" ? { ...v, status: "draft" } : v)) };
  assert.equal(cardFor(reqOf(), null, noJan, []).why, "no-month");
  assert.equal(cardFor(reqOf(), null, noJan, []).version, null);
  assert.equal(nextPeriod(["2027-01", "2026-12"]), "2027-02");
  assert.equal(nextPeriod(["2027-12"]), "2028-01");
  assert.equal(variantOf(reqOf(), "Malayalam", T, []).id, "m1");
});

test("the variant: a Plan label's own message first, else the whole program's", () => {
  const T = [tpl({ id: "x7" }), tpl({ id: "xp", label_id: null })];
  assert.equal(variantOf(reqOf(), "Malayalam", T, [V7]).id, "x7");
  assert.equal(variantOf(reqOf({ end_date: "2027-01-23" }), "Malayalam", T, [V7]).id, "xp");
  assert.equal(variantOf(reqOf({ program_name: "Inner Engineering (Private institution)" }), "Malayalam", T, [V7]).id, "x7");
});

/* ---------- the card, the screen, the database ---------- */

test("a centre coordinator's card: the message and Copy, or nothing; only staff get the version, the reason and Change version", () => {
  assert.match(route, /if \(!show && !staff\) return NextResponse\.json\(NONE\);/);
  assert.match(route, /const info = staff \? \{/);
  assert.ok(route.indexOf('db.from("requests")') < route.indexOf("createSupabaseAdminServerClient()"));   // their own sign-in decides first
  const reply = route.slice(route.lastIndexOf("return NextResponse.json({"));
  assert.doesNotMatch(reply, /body/);
  assert.match(route, /\.or\(`status\.eq\.approved/);                                 // drafts never leave the server, except the attached one for staff
  assert.match(card, /if \(!got \|\| \(!got\.show && !got\.staff\)\) return null;/);
  assert.match(card, /rpc\("set_request_message_version"/);
  assert.match(card, /Detach from the message/);
  assert.doesNotMatch(card, /\.email|by_email/);
  assert.match(panel, /\{!creative && \(cco \|\| canTemplates\(me\)\) && <AnnouncementCard key=\{r\.id\} id=\{r\.id\} folded=\{foldMessage\(me\)\} \/>\}/);
  assert.match(card, /useState\(!folded\)/);
  assert.match(card, /\{open && got\.show && got\.text \?/);
  assert.match(card, /\{open && st && \(/);
  assert.doesNotMatch(comm, /communication_templates|resolveTemplate/);
  assert.match(comm, /commItem\(r as unknown as CardRequest, store, variants, today,/);   // the same card rule decides the lists
});

test("Messages screen: picker, version menu, read-only approved versions, one write per action, confirm before approving", () => {
  assert.match(page, /<h1>Messages<\/h1>/);
  assert.match(page, /\[\["all", "All"\], \["draft", `Needs approval · \$\{needs\}`\], \["approved", "Approved"\]\]/);
  assert.match(page, /\+ New month for \{tpl\.program_name\} · \{lang\}/);
  assert.match(page, />\+ New message</);
  assert.match(page, /Make active/);
  assert.match(page, /Approve and make active/);
  assert.match(page, /"Approve only"/);
  assert.match(page, /Approved versions can't be edited\. Start a new version to change the text\./);
  assert.match(page, /readOnly = !ver \|\| ver\.status === "approved"/);
  for (const fn of ["save_message_draft", "approve_message_version", "unapprove_message_version", "make_active_message_version", "new_message_version", "create_message"])
    assert.match(page, new RegExp(`"${fn}"`));
  assert.doesNotMatch(page, /from\("message_(templates|versions)"\)\.(insert|update|upsert|delete)/);
  assert.match(page, /"All tags recognised"/);
  assert.match(page, /Missing for this request: /);
  assert.match(page, /Complete for this request/);
  assert.match(page, /Sample without a Malayalam centre name/);
  assert.doesNotMatch(page + editor, /\(old\)|legacy/i);
  assert.match(editor, /\+ Insert tag ▾/);
  assert.match(editor, /role="menu" aria-label="Make this a tag"/);
  assert.match(wa, /<WaText text=\{text\} gaps=\{gaps\} \/>/);   // formatting: tests/waformat.test.mjs
  assert.doesNotMatch(page + editor + wa + card, /hourglass/);
});

test("sql/177: versions, attach on Web updated, the guard, the functions, reading by communication and admin only", () => {
  assert.match(sql, /create table if not exists public\.message_versions/);
  assert.match(sql, /status text not null default 'draft' check \(status in \('draft', 'approved'\)\)/);
  assert.match(sql, /add column if not exists versioning text not null default 'rolling'/);
  assert.match(sql, /add column if not exists active_version uuid/);
  assert.match(sql, /add column if not exists message_version_id uuid references public\.message_versions\(id\) on delete set null/);
  assert.match(sql, /add column if not exists message_detached boolean not null default false/);
  assert.match(sql, /create table if not exists public\.request_message_changes/);
  assert.match(sql, /insert into public\.message_versions \(template_id, version, body, status, created_by_name\)\s+select t\.id, 1, t\.body, 'draft'/);   // drafts, not approved
  assert.match(sql, /if new\.status = 'Web updated' and old\.status is distinct from 'Web updated'/);
  assert.match(sql, /and not \(has_role\('communication'\) or has_role\('admin'\)\) then\s+new\.message_version_id := old\.message_version_id;/);
  assert.match(sql, /create policy message_versions_comm_read on public\.message_versions for select to authenticated using \(has_role\('communication'\) or has_role\('admin'\)\);/);
  for (const fn of ["create_message", "save_message_draft", "approve_message_version", "unapprove_message_version", "make_active_message_version", "new_message_version", "set_request_message_version"])
    assert.match(sql, new RegExp(`create or replace function public\\.${fn}\\(`));
  assert.match(sql, /drop function if exists public\.save_message_variants\(jsonb\);/);
  assert.doesNotMatch(sql, /my_centres|requester/);
  // DATA: the Monthly Satsang variants become monthly (any case); the code only reads versioning
  assert.match(sql, /update public\.message_templates set versioning = 'monthly', active_version = null\s+where lower\(trim\(program_name\)\) like 'monthly satsang%' and versioning <> 'monthly';/);
  assert.match(sql, /create or replace function public\.set_message_versioning\(p_template uuid, p_versioning text\)/);
  for (const f of ["lib/messageVersions.ts", "app/api/request-message/route.ts", "app/scheduling/settings/templates/page.tsx", "app/scheduling/AnnouncementCard.tsx"])
    assert.doesNotMatch(src(f), /satsang/i, f);
});

test("Versioning on an existing message: a plain warning and an explicit confirm when it has approved texts", () => {
  assert.match(page, /Rolling \(new cards use the active version\)/);
  assert.match(page, /Monthly \(one message per month, picked by the program's month and year\)/);
  assert.match(page, /if \(versOf\(tpl\.id\)\.some\(\(v\) => v\.status === "approved"\)\) return setVConfirm\(to\);/);
  assert.match(page, /className="msgvs" aria-haspopup="menu"/);   // a small text control, not a full-width select
  assert.doesNotMatch(page, /<select value=\{vConfirm/);
  assert.match(page, />Change to \{vConfirm\}</);
  assert.match(page, /run\("set_message_versioning"/);
});

test("the picker's name says a repeated program once", () => {
  assert.equal(messageName("Ashram Visit", "Ashram Visit", "Malayalam"), "Ashram Visit · Malayalam");
  assert.equal(messageName("Ashram Visit", " ashram visit ", "English"), "Ashram Visit · English");
  assert.equal(messageName("Inner Engineering", "Whole program", "Malayalam"), "Inner Engineering · Whole program · Malayalam");
  assert.match(page, /messageName\(tpl\.program_name, vName\(tpl\.label_id\), lang\)/);
});

test("Messages: every action says it is running and shows its error under the buttons", () => {
  for (const t of ["Creating…", "Approving…", "Unapproving…", "Making active…"]) assert.ok(page.includes(t), t);
  assert.match(page, /if \(error\) \{ setFail\(error\.message/);
  assert.match(page, /\{fail && <div className="sub msgerr" role="alert">\{fail\}<\/div>\}/);
});

/* ---------- the Communication page: the message never waits for the creative ---------- */

test("Communication lists: ready once Web updated with an approved, complete message, whatever the creative; reasons otherwise; past after the event", () => {
  const s0 = { templates: [tpl({ active_version: "b" })], versions: [ver("a", 1, "approved"), ver("b", 2, "approved")] };
  const all = () => true, none = () => false;
  const T = "2027-01-10";
  // no creative at all, or a creative still being made: the message is ready
  for (const creative_state of [null, "Assigned", "Review"]) assert.equal(commItem({ ...reqOf({ message_version_id: "b" }), creative_state }, s0, [V7], T, all).list, "ready");
  assert.deepEqual([commItem(reqOf({ message_version_id: "b", status: "Awaiting Web Update" }), s0, [V7], T, all).list, commItem(reqOf({ message_version_id: "b", status: "Awaiting Web Update" }), s0, [V7], T, all).why], ["wait", "Waiting for the web update"]);
  assert.equal(commItem(reqOf({ message_version_id: "b" }), s0, [V7], T, none).why, "Some details are missing");
  assert.equal(commItem(reqOf(), { ...s0, templates: [tpl()] }, [V7], T, all).why, "No active version");
  assert.equal(commItem(reqOf({ message_version_id: "b" }), s0, [V7], "2027-02-01", all).list, "past");        // the event ended: no longer in the lists
  assert.equal(commItem(reqOf({ program_name: "Hatha Yoga" }), s0, [V7], T, all), null);                       // no message for the program
  const M = { templates: [tpl({ id: "m1", label_id: null, versioning: "monthly" })], versions: [ver("f", 1, "draft", { template_id: "m1", period: "2027-01" })] };
  assert.equal(commItem(reqOf(), M, [], T, all).why, "No approved message for January");
});

test("Communication page: no creative condition, no program list, no delivered marker, Copy from the row", () => {
  assert.doesNotMatch(comm, /creative_state === "Ready" \|\| r\.creative_state === "Shared"\) && r\.status === "Web updated"/);
  assert.doesNotMatch(comm, /const COMM =|Waiting for creatives|Not delivered yet|"msg_undo"/);
  assert.match(comm, /\["share", "To deliver", shareList\.length\], \["wait", "Not ready yet", lists\.wait\.length\], \["delivered", "Delivered", lists\.delivered\.length\]/);
  assert.match(comm, /Copy message/);
  assert.match(comm, /Show past/);
  assert.match(comm, /aria-label="Centre"/);
  assert.match(comm, /aria-label="Program"/);
  assert.match(comm, /const soonest = \(a: Row, b: Row\) => \(a\.start_date \?\? "9999"\)\.localeCompare/);
  // central creatives keep their own send screen and Mark delivered
  assert.match(comm, /<ShareCard r=\{r\} busy=\{busy\} onShared=\{markShared\} \/>/);
});

/* ---------- delivery, for the programs that track it ---------- */

test("Delivered: only for a program that tracks delivery; it stays there (another version is sent by hand); past wins", () => {
  const ready = { list: "ready", why: null, version: null, language: "English" }, wait = { ...ready, list: "wait" }, past = { ...ready, list: "past" };
  assert.equal(commList(ready, true, false), "ready");
  assert.equal(commList(ready, true, true), "delivered");
  assert.equal(commList(wait, true, true), "delivered");        // marked, then the message changed: still delivered (manual)
  assert.equal(commList(ready, false, true), "ready");          // a program that does not track delivery has no delivered state
  assert.equal(commList(past, true, true), "past");
});

test("Download: a Google Drive file becomes one-tap download; other links open as they are", () => {
  assert.equal(downloadUrl("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing"), "https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOp");
  assert.equal(downloadUrl("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp"), "https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOp");
  assert.equal(downloadUrl("https://www.canva.com/design/x/view"), "https://www.canva.com/design/x/view");
});

test("the Message item (CommRow): Mark delivered and Undo for tracked programs, the Creative menu once ready, Creative pending otherwise", () => {
  const row = src("app/scheduling/communication/CommRow.tsx");
  assert.match(row, /\{p\.tracked && !p\.delivered && p\.text && \(\s*<button type="button" className="cma cmdel"/);
  assert.match(row, /<span className="lw">Mark delivered<\/span><span className="ln">Delivered<\/span>/);
  assert.match(row, /<span className="lw">Copy message<\/span><span className="ln">Copy<\/span>/);
  assert.match(row, /\{p\.delivered && <button type="button" className="cma cmundo"/);
  assert.match(row, /\{p\.links\.length > 0 && <CreativeMenu links=\{p\.links\} sheet=\{p\.phone\} \/>\}/);
  assert.match(row, /href=\{downloadUrl\(l\.url\)\}/);
  assert.match(comm, /rpc\("set_message_delivered", \{ p_request: id, p_on: on \}\)/);
  assert.match(comm, /Delivered\$\{r\.message_delivered_by_name \? ` by \$\{r\.message_delivered_by_name\}` : ""\}/);
  assert.match(comm, /else if \(r\.creative_state \|\| track\) status\.push\(\{ clock: true, text: "Creative pending" \}\);/);
  assert.match(comm, /The venue changed after the message was delivered\. Copy it again and send it\./);
  assert.match(comm, /supabase\.from\("program_setup"\)\.select\("name, track_delivery"\)/);
  assert.doesNotMatch(comm, /\["Inner Engineering", "Monthly Satsang"\]/);
  assert.equal((comm.match(/"msg_delivered"/g) ?? []).length, 1);
});

test("Creative menu: Copy image as PNG through the clipboard inside the tap, Share on touch devices, only when the browser can", () => {
  const row = src("app/scheduling/communication/CommRow.tsx");
  assert.match(row, /new ClipboardItem\(\{ "image\/png": fetchCreative\(url\)\.then\(asPng\) \}\)/);   // a promise, so the tap counts
  assert.match(row, /c\.toBlob\(\(x\) => \(x \? ok\(x\) : no\(new Error\("png"\)\)\), "image\/png"\)/);       // JPEG drawn and exported as PNG
  assert.match(row, /Couldn't copy, use Download/);
  assert.match(row, /if \(\(e as Error\)\?\.name !== "AbortError"\)/);
  assert.match(row, /const share = canShareFiles\(\), copy = !share && canCopyImage\(\);/);
  assert.match(row, /\{share && <button/);
  assert.match(row, /\{copy && <button/);
  assert.match(row, /if \(e\.key === "Escape"\) \{ setOpen\(false\); btn\.current\?\.focus\(\); \}/);
  const api = src("app/api/creative-file/route.ts");
  assert.match(api, /if \(!roles\.some\(\(x\) => x\.data === true\)\) return NextResponse\.json\(\{ error: "Not allowed\." \}, \{ status: 403 \}\);/);
  assert.match(api, /const HOSTS = \/\^\(drive\\\.google\\\.com/);
  assert.match(api, /if \(!type\.startsWith\("image\/"\)\)/);
});

test("Program setup: the Track delivery of announcement switch, admin only, saved through its own function", () => {
  const ps = src("app/scheduling/settings/program-setup/edit/page.tsx");
  assert.match(ps, /<Ck t="Track delivery of announcement"/);
  assert.match(ps, /disabled=\{!admin\} onChange=\{\(v\) => setS\(\{ \.\.\.s, track_delivery: v \}\)\}/);
  assert.match(ps, /rpc\("set_program_track_delivery", \{ p_name: name, p_on: s\.track_delivery \}\)/);
});

test("sql/180: the setting with its first value as data, who delivered, and the two functions", () => {
  const q = src("sql/180_message_delivery.sql");
  assert.match(q, /alter table public\.program_setup add column track_delivery boolean not null default false;\s+update public\.program_setup set track_delivery = true where lower\(trim\(name\)\) in \('inner engineering', 'monthly satsang'\);/);
  assert.match(q, /add column if not exists message_delivered_by uuid;/);
  assert.match(q, /add column if not exists message_delivered_by_name text;/);
  assert.match(q, /if not \(has_role\('communication'\) or has_role\('admin'\)\) then/);
  assert.match(q, /if not exists \(select 1 from program_setup where name = v_prog and track_delivery\) then/);
  assert.match(q, /if not has_role\('admin'\) then raise exception 'Only an admin can change this\.'/);
  assert.doesNotMatch(q, /message_delivered_version|create table/i);
});

test("sql/181: attaches only upcoming Web-updated rolling requests without a version, through the guard, and records it", () => {
  const q = src("sql/181_attach_existing_requests.sql");
  assert.match(q, /select set_config\('app\.message_attach', '1', true\);/);
  assert.match(q, /join public\.message_templates t on t\.id = m\.tpl and t\.versioning = 'rolling'/);
  assert.match(q, /join public\.message_versions v on v\.id = t\.active_version and v\.status = 'approved'/);
  assert.match(q, /where r\.status = 'Web updated'\s+and r\.message_version_id is null\s+and not r\.message_detached/);
  assert.match(q, /insert into public\.request_message_changes/);
  assert.doesNotMatch(q, /create table|drop |delete from|alter table/i);
});
