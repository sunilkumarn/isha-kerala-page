// Announcement messages: one store per program variant and language, the tag engine, the Messages screen, the request card,
// and the database rules in sql/177. Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SAMPLE, TAGS, dateRange, durationWords, fillMessage, fromMarked, languagesFor, monthName, numberWord, problems, resolveTemplate,
  tagsInUse, timeSlots, variantFor,
} from "../lib/messageTags.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
// The real Malayalam Inner Engineering 7-day message, as pasted, with # marks.
const marked = src("tests/fixtures/ie-7day-ml.txt").replace(/\r\n/g, "\n").replace(/\n+$/, "");
const route = src("app/api/request-message/route.ts");
const card = src("app/scheduling/AnnouncementCard.tsx");
const page = src("app/scheduling/settings/templates/page.tsx");
const panel = src("app/scheduling/RequestPanel.tsx");
const comm = src("app/scheduling/communication/page.tsx");
const sql = src("sql/177_message_variants.sql");

const ctx = (o = {}) => ({ ...SAMPLE, ...o });

test("paste → tags → stored body → fill gives back the original message for the sample request", () => {
  const body = fromMarked(marked, [SAMPLE], "Malayalam");
  assert.doesNotMatch(body, /#/);                       // the # marks are gone
  assert.deepEqual(problems(body), []);                 // every marked text was recognised
  assert.deepEqual(tagsInUse(body), ["month", "centre_name", "dates", "duration", "times", "sunday", "address", "link", "contacts"]);
  assert.match(body, /^\{month\} ബാച്ച് · \{centre_name\}$/m);
  assert.match(body, /^\{dates:range\} \(\{duration\}\)$/m);
  assert.match(body, /^- ദിവസേന \{times:180\}$/m);
  assert.match(body, /^- \{sunday\?\} മാത്രം: രാവിലെ 6\.00 – വൈകിട്ട് 5\.00$/m);   // the rest of a marked line stays as text
  const f = fillMessage(body, SAMPLE, "Malayalam");
  assert.equal(f.ready, true);
  assert.equal(f.text, marked.replace(/#/g, ""));
});

test("month names in Malayalam and English", () => {
  assert.equal(monthName(1, "Malayalam"), "ജനുവരി");
  assert.equal(monthName(2, "Malayalam"), "ഫെബ്രുവരി");
  assert.equal(monthName(12, "Malayalam"), "ഡിസംബർ");
  assert.equal(monthName(1, "English"), "January");
  assert.equal(fillMessage("{month}", ctx({ start: "2027-08-03", end: "2027-08-09" }), "English").text, "August");
  assert.equal(fillMessage("{month}", ctx({ start: "2027-08-03", end: "2027-08-09" }), "Malayalam").text, "ഓഗസ്റ്റ്");
});

test("number to words, and the duration in words", () => {
  assert.equal(numberWord(7, "Malayalam"), "ഏഴു");
  assert.equal(numberWord(4, "Malayalam"), "നാലു");
  assert.equal(numberWord(7, "English"), "seven");
  assert.equal(numberWord(40, "English"), "40");
  assert.equal(durationWords(7, "Malayalam"), "ഏഴു ദിവസം");
  assert.equal(durationWords(1, "English"), "one day");
  assert.equal(durationWords(4, "English"), "four days");
});

test("date ranges: same month and across months, both styles, both languages", () => {
  assert.equal(dateRange("2027-01-14", "2027-01-20", "Malayalam"), "14 മുതൽ 20 വരെ");
  assert.equal(dateRange("2027-01-30", "2027-02-05", "Malayalam"), "ജനുവരി 30 മുതൽ ഫെബ്രുവരി 5 വരെ");
  assert.equal(dateRange("2027-01-14", "2027-01-20", "English"), "14 to 20 January");
  assert.equal(dateRange("2027-01-30", "2027-02-05", "English"), "30 January to 5 February");
  assert.equal(dateRange("2027-01-20", "2027-01-26", "Malayalam", "range"), "ജനുവരി 20 – 26, 2027");
  assert.equal(dateRange("2027-01-30", "2027-02-05", "Malayalam", "range"), "ജനുവരി 30 – ഫെബ്രുവരി 5, 2027");
  assert.equal(dateRange("2026-12-30", "2027-01-02", "English", "range"), "30 December 2026 – 2 January 2027");
  assert.equal(dateRange("2027-01-20", "2027-01-20", "English", "range"), "20 January 2027");
});

test("an optional line is left out when its tag is empty and shown when it has a value", () => {
  const body = "a\n- {sunday?} full day\nb";
  assert.equal(fillMessage(body, ctx({ start: "2027-01-20", end: "2027-01-26" }), "English").text, "a\n- Sunday (24 January) full day\nb");
  const noSunday = fillMessage(body, ctx({ start: "2027-01-18", end: "2027-01-22" }), "English");
  assert.equal(noSunday.text, "a\nb");
  assert.equal(noSunday.ready, true);
});

test("time slots: morning and evening joined by ' -or- ', one batch alone, and a program time", () => {
  assert.equal(timeSlots({ batches: ["6:00 am", "6:00 pm"], timeFrom: "", timeTo: "" }, "Malayalam", 180), "രാവിലെ 6.00 – 9.00 -or- വൈകിട്ട് 6.00 – 9.00");
  assert.equal(timeSlots({ batches: ["6:00 am", "6:00 pm"], timeFrom: "", timeTo: "" }, "English", 180), "6:00 – 9:00 am -or- 6:00 – 9:00 pm");
  assert.equal(timeSlots({ batches: ["6:00 pm"], timeFrom: "", timeTo: "" }, "Malayalam", 180), "വൈകിട്ട് 6.00 – 9.00");
  assert.equal(timeSlots({ batches: [], timeFrom: "07:30", timeTo: "09:30" }, "English"), "7:30 – 9:30 am");
  assert.equal(timeSlots({ batches: ["10:00 am"], timeFrom: "", timeTo: "" }, "Malayalam", 180), "രാവിലെ 10.00 – ഉച്ചയ്ക്ക് 1.00");
});

test("a required tag without a value: not ready, never dropped silently; the card shows the quiet line", () => {
  const f = fillMessage("Call {contacts}", ctx({ contacts: [] }), "English", "__");
  assert.equal(f.ready, false);
  assert.deepEqual(f.missing, ["Contacts"]);
  assert.equal(f.text, "Call __");                      // the preview's visible gap
  assert.equal(fillMessage("{centre_name}", ctx({ centreMl: "" }), "Malayalam").ready, false);   // no English name in a Malayalam message
  assert.match(route, /text: filled\.ready \? filled\.text : null/);
  assert.match(card, /The message will appear here once the details are complete/);
  assert.doesNotMatch(card, /scheduler|web update|communication|creative team|pending/i);
});

const V7 = { id: "v7", program_name: "Inner Engineering", days: 7, language: null, label: "IE 7 days" };
const V4 = { id: "v4", program_name: "Inner Engineering", days: 4, language: null, label: "IE 4 days" };
const req = (o = {}) => ({ program_name: "Inner Engineering", language: "Malayalam", start_date: "2027-01-20", end_date: "2027-01-26", details: {}, ...o });
const T = (o) => ({ program_name: "Inner Engineering", label_id: null, language: "Malayalam", body: "x", active: true, ...o });

test("resolution: the variant's own message, else the whole program's, else none", () => {
  const both = [T({ label_id: "v7", body: "seven" }), T({ body: "program" })];
  assert.equal(variantFor(req(), [V7, V4])?.id, "v7");
  assert.equal(resolveTemplate(req(), "Malayalam", both, [V7, V4])?.body, "seven");
  assert.equal(resolveTemplate(req({ end_date: "2027-01-23" }), "Malayalam", both, [V7, V4])?.body, "program");   // 4 days: no 4-day message
  assert.equal(resolveTemplate(req(), "English", both, [V7, V4]), null);
  assert.equal(resolveTemplate(req({ program_name: "Inner Engineering (Private institution)" }), "Malayalam", both, [V7])?.body, "seven");
  assert.equal(resolveTemplate(req(), "Malayalam", [T({ active: false })], [V7]), null);   // inactive copies are kept, never used
  assert.deepEqual(languagesFor(req(), [...both, T({ language: "English" })], [V7]), ["English", "Malayalam"]);
});

test("a program without a message shows no card; cancelled requests and custom creatives neither", () => {
  assert.deepEqual(languagesFor(req({ program_name: "Inner Engineering Online" }), [T({})], [V7]), []);
  assert.match(route, /if \(!languages\.length\) return NextResponse\.json\(NONE\);/);
  assert.match(route, /const HIDDEN = \["Cancelled", "Postponed", "Archived"\];/);
  assert.match(card, /if \(!got \|\| !got\.show\) return null;/);
  // no program or variant name in the engine or the route
  assert.doesNotMatch(src("lib/messageTags.ts").split("/** Built-in sample")[0].replace(/\/\*[\s\S]*?\*\//g, ""), /"Inner Engineering"|Monthly Satsang|"7 days"/);
  assert.doesNotMatch(route, /Inner Engineering|Satsang/);
});

test("a centre coordinator never reads a template and cannot get another centre's message", () => {
  // the request is read with the caller's own sign-in first: the database's rules decide (their centres only)
  assert.match(route, /createClient\(url, anon, \{[^}]*\}, global: \{ headers: \{ Authorization: `Bearer \$\{token\}` \} \} \}\)/);
  assert.ok(route.indexOf('db.from("requests")') < route.indexOf("createSupabaseAdminServerClient()"));
  assert.match(route, /if \(!r\.data\) return NextResponse\.json\(\{ error: "No such request\." \}, \{ status: 404 \}\);/);
  // only the filled text goes back, never the body
  const reply = route.slice(route.lastIndexOf("return NextResponse.json({"));
  assert.match(reply, /show: true, languages, language, ready: filled\.ready/);
  assert.doesNotMatch(reply, /body/);
  // the detail asks the server; it never reads the tables
  assert.doesNotMatch(card + panel, /from\("message_templates"\)|from\("communication_templates"\)/);
  assert.match(panel, /\{!creative && \(cco \|\| canTemplates\(me\)\) && <AnnouncementCard key=\{r\.id\} id=\{r\.id\} \/>\}/);
  // sql/177: every other policy on the two tables is dropped; reading is the communication coordinator and admin only
  assert.match(sql, /for p in select policyname, tablename from pg_policies\s+where schemaname = 'public' and tablename in \('message_templates', 'communication_templates'\)/);
  assert.match(sql, /create policy message_templates_comm_read on public\.message_templates for select to authenticated\s+using \(has_role\('communication'\) or has_role\('admin'\)\);/);
  assert.match(sql, /create policy communication_templates_comm_read on public\.communication_templates for select to authenticated\s+using \(has_role\('communication'\) or has_role\('admin'\)\);/);
  assert.doesNotMatch(sql, /requester|my_centres/);
  assert.match(sql, /if not \(has_role\('communication'\) or has_role\('admin'\)\) then\s+raise exception/);
});

test("Messages screen: one store, Save writes once, no autosave", () => {
  assert.match(page, /<SetPage title="Messages" sub="One message per program variant and language\.">/);
  assert.match(page, /\{dirty\.length > 0 && <span className="sub">Unsaved changes<\/span>\}/);
  assert.equal((page.match(/supabase\.rpc\(/g) ?? []).length, 1);
  assert.match(page, /supabase\.rpc\("save_message_variants", \{ p_items: dirty\.map/);
  assert.doesNotMatch(page, /from\("message_templates"\)\.(insert|update|upsert|delete)|communication_templates/);
  assert.match(page, /if \(allProbs\.length\) return setMsg/);   // unknown or unfinished # marks block Save
  assert.match(page, /"Make this a tag"/);
  assert.match(page, /Tags in use:/);
  assert.match(page, /\+ Add variant/);
  // the communication page reads the same one store and fills with the same engine
  assert.doesNotMatch(comm, /communication_templates/);
  assert.match(comm, /fillMessage\(body, messageContext\(r as unknown as MsgRequest\)/);
  assert.match(src("app/scheduling/layout.tsx"), /\["mail", "Messages", "\/scheduling\/settings\/templates", "Programs"\]/);
});

test("marked text no sample request has is still recognised by its shape", () => {
  assert.equal(fromMarked("#14 to 20 January#", [SAMPLE], "English"), "{dates}");
  assert.equal(fromMarked("#March#", [SAMPLE], "English"), "{month}");
  assert.equal(fromMarked("#isha.co/kollam#", [SAMPLE], "English"), "{link}");
  assert.equal(fromMarked("#98765 43210#", [SAMPLE], "English"), "{contacts}");
  assert.equal(fromMarked("#രാവിലെ 7.00 – 9.30#", [SAMPLE], "Malayalam"), "{times:150}");
});

test("problems: unknown tags and # marks without a partner are flagged before saving", () => {
  assert.equal(problems(fromMarked("Hello #something odd#", [SAMPLE], "English")).length, 1);
  assert.match(problems("A lone # mark")[0], /# mark without its closing #/);
  assert.deepEqual(problems("{month} {nosuch}").length, 1);
  assert.ok(Object.values(TAGS).filter((t) => !t.legacy).length >= 9);
});

test("names, never emails: who saved a message is a name set by the database", () => {
  assert.match(sql, /select nullif\(trim\(full_name\), ''\) into v_name from app_users/);
  assert.match(sql, /updated_by_id = auth\.uid\(\), updated_by_name = v_name/);
  assert.match(page, /Last saved by \{cur\.by\}/);
  assert.doesNotMatch(page + card + route, /\.email|updated_by[^_]|by_email/);
});

test("sql/177: no new tables, existing messages kept, safe to run twice", () => {
  assert.doesNotMatch(sql, /create table/i);
  assert.match(sql, /add column if not exists label_id uuid references public\.plan_labels\(id\) on delete set null/);
  assert.match(sql, /alter table public\.cities add column if not exists name_ml text;/);
  assert.match(sql, /update public\.message_templates t set active = false from ranked r where t\.id = r\.id and r\.n > 1;/);
  assert.match(sql, /if not exists \(select 1 from public\.message_templates m\s+where m\.name = 'From creative sharing messages \| '/);
  assert.match(sql, /create unique index if not exists message_templates_one_active/);
  assert.doesNotMatch(sql, /\bdrop table\b|\bdelete from\b/i);
});
