// Announcement messages: one store per program variant and language, the tag engine, the Messages screen, the request card,
// and the database rules in sql/177. Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SAMPLE, TAGS, dateRange, durationWords, fillMessage, fromMarked, languagesFor, monthName, numberWord, problems, resolveTemplate,
  tagsInUse, timeSlots, variantFor, normalizeBody, ALIASES, TAG_CHOICES,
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

test("Dates, one day: the date with its weekday, for every weekday, in both languages", () => {
  const days = [
    ["2027-01-03", "2027 ജനുവരി 3, ഞായറാഴ്ച", "Sunday, 3 January 2027"],
    ["2027-01-04", "2027 ജനുവരി 4, തിങ്കളാഴ്ച", "Monday, 4 January 2027"],
    ["2027-01-05", "2027 ജനുവരി 5, ചൊവ്വാഴ്ച", "Tuesday, 5 January 2027"],
    ["2027-01-06", "2027 ജനുവരി 6, ബുധനാഴ്ച", "Wednesday, 6 January 2027"],
    ["2027-01-07", "2027 ജനുവരി 7, വ്യാഴാഴ്ച", "Thursday, 7 January 2027"],
    ["2027-01-08", "2027 ജനുവരി 8, വെള്ളിയാഴ്ച", "Friday, 8 January 2027"],
    ["2027-01-09", "2027 ജനുവരി 9, ശനിയാഴ്ച", "Saturday, 9 January 2027"],
  ];
  for (const [d, ml, en] of days) {
    assert.equal(dateRange(d, d, "Malayalam"), ml);
    assert.equal(dateRange(d, d, "English"), en);
    assert.equal(dateRange(d, null, "Malayalam"), ml);   // a start date only is one day
  }
  assert.equal(fillMessage("{dates}", ctx({ start: "2027-01-03", end: null }), "English").text, "Sunday, 3 January 2027");
  assert.equal(dateRange("2028-02-29", "2028-02-29", "English"), "Tuesday, 29 February 2028");   // a leap day
  assert.equal(dateRange("2028-02-29", null, "Malayalam"), "2028 ഫെബ്രുവരി 29, ചൊവ്വാഴ്ച");
});

test("Dates, more than one day: a range with month and year and no weekday", () => {
  const ml = (a, b) => dateRange(a, b, "Malayalam"), en = (a, b) => dateRange(a, b, "English");
  assert.equal(ml("2027-02-03", "2027-02-09"), "2027 ഫെബ്രുവരി 3 മുതൽ 9 വരെ");   // the Kozhikode example
  assert.equal(ml("2027-01-28", "2027-02-03"), "2027 ജനുവരി 28 മുതൽ ഫെബ്രുവരി 3 വരെ");
  assert.equal(ml("2026-12-28", "2027-01-03"), "2026 ഡിസംബർ 28 മുതൽ 2027 ജനുവരി 3 വരെ");
  assert.equal(en("2027-02-03", "2027-02-09"), "3 to 9 February 2027");
  assert.equal(en("2027-01-28", "2027-02-03"), "28 January to 3 February 2027");
  assert.equal(en("2026-12-28", "2027-01-03"), "28 December 2026 to 3 January 2027");
  assert.equal(ml("2028-02-26", "2028-03-03"), "2028 ഫെബ്രുവരി 26 മുതൽ മാർച്ച് 3 വരെ");   // across a leap day
  assert.equal(en("2028-02-28", "2028-03-01"), "28 February to 1 March 2028");
  // the form of a pasted message stays as it was pasted
  assert.equal(dateRange("2027-01-20", "2027-01-26", "Malayalam", "range"), "ജനുവരി 20 – 26, 2027");
  assert.equal(dateRange("2026-12-30", "2027-01-02", "English", "range"), "30 December 2026 – 2 January 2027");
  // no weekday inside a range, and the old "Wed, 3 Feb 2027 to Tue, 9 Feb 2027" is gone
  const WD = /Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\b|ാഴ്ച/;
  for (const st of ["words", "range"]) for (const l of ["Malayalam", "English"]) for (const [a, b] of [["2027-02-03", "2027-02-09"], ["2027-01-28", "2027-02-03"], ["2026-12-28", "2027-01-03"]])
    assert.doesNotMatch(dateRange(a, b, l, st), WD);
  assert.doesNotMatch(src("app/scheduling/communication/page.tsx"), /fmtLong/);
});

test("Dates never renders without a month and a year; it is labelled Dates; date and date range load as Dates", () => {
  const MONTH = /January|February|March|April|May|June|July|August|September|October|November|December|ജനുവരി|ഫെബ്രുവരി|മാർച്ച്|ഏപ്രിൽ|മേയ്|ജൂൺ|ജൂലൈ|ഓഗസ്റ്റ്|സെപ്റ്റംബർ|ഒക്ടോബർ|നവംബർ|ഡിസംബർ/;
  const pairs = [["2027-02-03", "2027-02-09"], ["2027-01-28", "2027-02-03"], ["2026-12-28", "2027-01-03"], ["2027-02-03", "2027-02-03"], ["2027-02-03", null], ["2028-02-29", "2028-03-01"]];
  for (const lang of ["Malayalam", "English"]) for (const p of ["", ":range"]) for (const [a, b] of pairs) {
    const t = fillMessage(`{dates${p}}`, ctx({ start: a, end: b }), lang).text;
    assert.match(t, MONTH, `${lang} ${p} ${a} ${b}: ${t}`);
    assert.match(t, /\b20\d\d\b/, `${lang} ${p} ${a} ${b}: ${t}`);
  }
  assert.equal(TAGS.dates.label, "Dates");
  assert.ok(TAG_CHOICES.some((c) => c.type === "dates" && c.label === "Dates"));
  for (const a of ["{date}", "{date_range}", "{daterange}"]) {
    assert.equal(normalizeBody(a), "{dates}");
    assert.deepEqual(tagsInUse(a).map((t) => TAGS[t].label), ["Dates"]);
  }
  assert.equal(fillMessage("{date}", ctx({ start: "2027-02-03", end: "2027-02-09" }), "Malayalam").text, "2027 ഫെബ്രുവരി 3 മുതൽ 9 വരെ");
  // typed text is never touched
  assert.equal(fillMessage("ഞായറാഴ്ച 6 AM - 5 PM", SAMPLE, "Malayalam").text, "ഞായറാഴ്ച 6 AM - 5 PM");
  assert.match(src("lib/messageTags.ts"), /export const DATE_PHRASES: Record<"words" \| "pasted", Record<Lang, \{ single: string; sameMonth: string; sameYear: string; otherYear: string \}>> = \{/);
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
  assert.equal(fromMarked("#14 to 20 January 2027#", [SAMPLE], "English"), "{dates}");
  assert.equal(fromMarked("#March#", [SAMPLE], "English"), "{month}");
  assert.equal(fromMarked("#isha.co/kollam#", [SAMPLE], "English"), "{link}");
  assert.equal(fromMarked("#98765 43210#", [SAMPLE], "English"), "{contacts}");
  assert.equal(fromMarked("#രാവിലെ 7.00 – 9.30#", [SAMPLE], "Malayalam"), "{times:150}");
});

test("problems: unknown tags and # marks without a partner are flagged before saving", () => {
  assert.equal(problems(fromMarked("Hello #something odd#", [SAMPLE], "English")).length, 1);
  assert.match(problems("A lone # mark")[0], /# mark without its closing #/);
  assert.deepEqual(problems("{month} {nosuch}").length, 1);
  assert.ok(Object.keys(TAGS).length >= 9);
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

// Placeholders of the earlier templates are today's tags under another name.
const OLD_ML = "{centre} · ഇന്നർ എഞ്ചിനീയറിംഗ്\n📅 {date}\n⏰ {time}\n📍 {venue}\n🗺 {map}\n📞 {contact}\n👉 {url}";
const OLD_CTX = ctx({ centre: "Kozhikode", centreMl: "കോഴിക്കോട്", start: "2027-02-03", end: "2027-02-09", venue: "Town Hall", venueMl: "ടൗൺ ഹാൾ",
  address: "Main Road, Kozhikode", addressMl: "മെയിൻ റോഡ്, കോഴിക്കോട്", map: "https://maps.app.goo.gl/x", link: "https://isha.co/kozhikode" });

test("each earlier placeholder name reads as today's tag", () => {
  assert.equal(normalizeBody("{centre}"), "{centre_name}");
  assert.equal(normalizeBody("{date}"), "{dates}");
  assert.equal(normalizeBody("{contact}"), "{contacts}");
  assert.equal(normalizeBody("{url}"), "{link}");
  assert.equal(normalizeBody("{time}"), "{times}");
  assert.equal(normalizeBody("a {programs}{schedule} b"), "a  b");    // never had a value: left out
  assert.equal(normalizeBody("{venue} {map} {days} {program} {fee} {pincode} {language}"), "{venue} {map} {days} {program} {fee} {pincode} {language}");
  for (const t of Object.values(ALIASES).filter(Boolean)) assert.ok(TAGS[t], t);
  assert.equal(TAGS.map.label, "Map link");
  assert.equal(TAGS.venue.label, "Venue");
});

test("the earlier Malayalam Inner Engineering message loads with no problem and no old wording", () => {
  assert.deepEqual(problems(OLD_ML), []);
  const labels = tagsInUse(OLD_ML).map((t) => TAGS[t].label);
  assert.deepEqual(labels, ["Centre name", "Dates", "Time slots", "Venue", "Map link", "Contacts", "Link"]);
  for (const l of [...labels, ...TAG_CHOICES.map((c) => c.label)]) assert.doesNotMatch(l, /old|legacy/i);
  const f = fillMessage(OLD_ML, OLD_CTX, "Malayalam");
  assert.equal(f.ready, true);
  assert.match(f.text, /^കോഴിക്കോട് · /);                 // the Malayalam centre name, not Kozhikode
  assert.match(f.text, /📅 2027 ഫെബ്രുവരി 3 മുതൽ 9 വരെ\n/);   // the Malayalam date form with month and year, no weekdays
  assert.match(f.text, /📍 ടൗൺ ഹാൾ, മെയിൻ റോഡ്, കോഴിക്കോട്\n/);
  assert.match(f.text, /🗺 https:\/\/maps\.app\.goo\.gl\/x\n/);
  assert.match(f.text, /👉 isha\.co\/kozhikode$/);           // {url} is the short link
  assert.equal(fillMessage("{date}", OLD_CTX, "English").text, "3 to 9 February 2027");
  assert.equal(fillMessage("{centre}", OLD_CTX, "English").text, "Kozhikode");
});

test("a link that is there is shown; a gap only when it is truly missing; a truly unknown tag still errors", () => {
  assert.equal(fillMessage("👉 {url}", OLD_CTX, "Malayalam", "__").text, "👉 isha.co/kozhikode");
  const none = fillMessage("👉 {url}", ctx({ link: "" }), "Malayalam", "__");
  assert.equal(none.text, "👉 __");
  assert.deepEqual(none.missing, ["Link"]);
  assert.match(problems("{nosuch}")[0], /unknown tag \{nosuch\}/);
  assert.equal(fillMessage("{nosuch}", SAMPLE, "English").ready, false);
});

test("load → Save → load keeps the same text", () => {
  const loaded = normalizeBody(OLD_ML);            // what the screen shows and Save stores
  assert.equal(normalizeBody(loaded), loaded);     // loading the saved body changes nothing more
  assert.equal(fillMessage(loaded, OLD_CTX, "Malayalam").text, fillMessage(OLD_ML, OLD_CTX, "Malayalam").text);
  assert.match(page, /got\.forEach\(\(r\) => \{ const b = normalizeBody\(r\.body \?\? ""\); if \(b !== \(r\.body \?\? ""\)\) conv\[/);
  assert.match(page, /setDrafts\(\(d\) => \(\{ \.\.\.conv, \.\.\.d \}\)\)/);   // converted bodies are unsaved changes, kept by Save
  assert.doesNotMatch(page, /\(old\)|legacy/i);
});
