// sql/202 run in an in-memory Postgres: the history triggers, the sync guard, saving, removing, and who may read.
// Needs PGlite, which is not a dependency of the app. Run with PGLITE=<path to @electric-sql/pglite/dist/index.js> node --test tests/;
// without it these tests are skipped.
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { groupHistory } from "../lib/ishangaSheet.ts";

const at = process.env.PGLITE;
const skip = at ? false : "set PGLITE to run the SQL tests";
const file = readFileSync(new URL("../sql/202_program_calendar.sql", import.meta.url), "utf8");
const file203 = readFileSync(new URL("../sql/203_program_calendar_unassigned.sql", import.meta.url), "utf8");
const T1 = "00000000-0000-4000-8000-000000000001", T2 = "00000000-0000-4000-8000-000000000002";
const L1 = "00000000-0000-4000-8000-000000000011", L2 = "00000000-0000-4000-8000-000000000012";
const V1 = "00000000-0000-4000-8000-000000000021", V2 = "00000000-0000-4000-8000-000000000022";
const U1 = "00000000-0000-4000-8000-000000000031", U2 = "00000000-0000-4000-8000-000000000032", U3 = "00000000-0000-4000-8000-000000000033";
const C1 = "00000000-0000-4000-8000-000000000041", R1 = "00000000-0000-4000-8000-000000000051";
let db;
const q = async (s, a) => (await db.query(s, a)).rows;
const as = async (uid) => { await db.exec(`reset role; select set_config('test.uid', '${uid}', false); set role authenticated;`); };
const owner = () => db.exec("reset role");
const hist = async () => { await owner(); return q("select *, entry_date::text as entry_date from ishanga_calendar_history order by id"); };
const wipe = async () => { await owner(); await db.exec("delete from teacher_plans; delete from ishanga_calendar_entries; delete from calendar_program_volunteers; delete from calendar_programs; truncate ishanga_calendar_history"); };
const rpc = async (fn, p) => (await q(`select ${fn}($1::jsonb) as r`, [JSON.stringify(p)]))[0].r;
const prog = (o) => ({ label_id: L1, title: "", start: "2027-01-04", end: "2027-01-06", place: "Kochi", organisation: "", status: "Planned", ...o });

before(async () => {
  if (skip) return;
  const { PGlite } = await import(pathToFileURL(at).href);
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create schema auth; grant usage on schema auth, public to anon, authenticated;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create table app_users (email text primary key, full_name text, roles text[]);
    create function has_role(r text) returns boolean language sql stable security definer as $$ select exists (select 1 from app_users p join auth.users u on u.email = p.email where u.id = auth.uid() and (r = any(p.roles) or 'admin' = any(p.roles))) $$;
    create table teachers (id uuid primary key, name text); create table cities (id uuid primary key, name text);
    create table requests (id uuid primary key);
    create table plan_labels (id uuid primary key, label text not null);
    create table teacher_plans (id uuid primary key default gen_random_uuid(), teacher_id uuid not null references teachers(id), label_id uuid references plan_labels(id), start_date date not null, end_date date, note text, days integer, status text not null default 'Planned', place text);
    create table ishanga_calendar_entries (teacher_id uuid not null references teachers(id) on delete cascade, entry_date date not null, program_text text not null default '', place_text text not null default '', synced_at timestamptz not null default now(), primary key (teacher_id, entry_date));
    create table ishanga_calendar_place_map (place_key text primary key, place_text text not null, kind text not null, city_id uuid);
    grant select on teachers, cities, plan_labels, requests, app_users to authenticated;
    grant all on teacher_plans, ishanga_calendar_entries, ishanga_calendar_place_map to authenticated;
    alter table teacher_plans enable row level security; alter table ishanga_calendar_entries enable row level security; alter table ishanga_calendar_place_map enable row level security;
    create policy r on ishanga_calendar_place_map for select using (has_role('scheduling')); create policy s on teacher_plans for all using (has_role('scheduling')); create policy s on ishanga_calendar_entries for all using (has_role('scheduling'));
    insert into auth.users values ('${U1}', 'asha.nair@example.test'), ('${U2}', 'no.name@example.test'), ('${U3}', 'web@example.test');
    insert into app_users values ('asha.nair@example.test', 'Asha Nair', '{scheduling}'), ('no.name@example.test', null, '{admin}'), ('web@example.test', 'Web Person', '{web_update,hatha_scheduling}');
    insert into teachers values ('${T1}', 'Bhadra'), ('${T2}', 'Anup'); insert into cities values ('${C1}', 'Kochi'); insert into requests values ('${R1}');
    insert into plan_labels values ('${L1}', 'IEP/Mal 7days'), ('${L2}', 'Satsang');`);
  await db.exec(file);
  await db.exec(file);   // safe to run twice
  await db.exec(file203); await db.exec(file203);
  await db.exec(`insert into volunteers (id, name) values ('${V1}', 'Vol One'), ('${V2}', 'Vol Two')`);
});

test("sheet sync: added, changed and removed are logged as the sheet's, by the person's name", { skip }, async () => {
  await wipe(); await as(U1);
  await q("insert into ishanga_calendar_entries (teacher_id, entry_date, program_text, place_text) values ($1,'2027-01-04','Satsang','Kochi'),($1,'2027-01-05','Satsang','Kochi')", [T1]);
  await q("update ishanga_calendar_entries set place_text = 'Kollam' where entry_date = '2027-01-05'");
  await q("delete from ishanga_calendar_entries where entry_date = '2027-01-04'");
  await q("update ishanga_calendar_entries set synced_at = now()");   // nothing changed: nothing logged
  const h = await hist();
  assert.deepEqual(h.map((x) => [x.entry_date, x.kind, x.source, x.by_name, x.old_place, x.new_place]), [
    ["2027-01-04", "added", "sheet", "Asha Nair", "", "Kochi"], ["2027-01-05", "added", "sheet", "Asha Nair", "", "Kochi"],
    ["2027-01-05", "changed", "sheet", "Asha Nair", "Kochi", "Kollam"], ["2027-01-04", "removed", "sheet", "Asha Nair", "Kochi", ""]]);
});

test("a person with no name set is shown by a name made from the address, never the address", { skip }, async () => {
  await wipe(); await as(U2);
  await rpc("calendar_save", prog({ plans: [{ id: null, teacher_id: T1, start: "2027-01-04", end: "2027-01-04" }] }));
  assert.equal((await hist())[0].by_name, "No Name");
});

test("app add, edit and remove: every day is logged, and the days of one save become one line", { skip }, async () => {
  await wipe(); await as(U1);
  const pid = await rpc("calendar_save", prog({ organisation: "Rotary", plans: [T1, T2].map((t) => ({ id: null, teacher_id: t, start: "2027-01-04", end: "2027-01-06" })) }));
  let h = await hist();
  assert.equal(h.length, 6);
  assert.ok(h.every((x) => x.kind === "added" && x.source === "app" && x.new_program === "IEP/Mal 7days" && x.new_organisation === "Rotary" && x.program_id === pid));
  assert.deepEqual(groupHistory(h).map((g) => [g.kind, g.from, g.to, g.people.length]), [["added", "2027-01-04", "2027-01-06", 2]]);
  const id = (await q("select id from teacher_plans where teacher_id = $1", [T1]))[0].id;
  await as(U1);
  await rpc("calendar_save", prog({ program_id: pid, organisation: "Rotary", place: "Kollam", start: "2027-01-05", end: "2027-01-07", plans: [{ id, teacher_id: T1, start: "2027-01-05", end: "2027-01-07" }] }));
  h = (await hist()).slice(6);
  assert.deepEqual(h.map((x) => [x.entry_date, x.kind]).sort(), [["2027-01-04", "removed"], ["2027-01-05", "changed"], ["2027-01-06", "changed"], ["2027-01-07", "added"]]);
  await as(U1);
  await rpc("calendar_remove", { program_id: pid, drop_plans: (await q("select id from teacher_plans")).map((x) => x.id) });
  assert.equal((await hist()).slice(10).filter((x) => x.kind === "removed").length, 6);
  assert.equal((await q("select 1 from calendar_programs")).length, 0);
});

test("a sheet day edited in the app wins: a sync cannot overwrite it, also one that read the row earlier", { skip }, async () => {
  await wipe(); await as(U1);
  await q("insert into ishanga_calendar_entries (teacher_id, entry_date, program_text, place_text) values ($1,'2027-01-04','Satsang','Kochi'),($1,'2027-01-05','Satsang','Kochi')", [T1]);
  await rpc("calendar_save", prog({ label_id: L2, start: "2027-01-04", end: "2027-01-04", place: "Kollam", entries: [{ teacher_id: T1, entry_date: "2027-01-04", program_text: "Satsang", place_text: "Kollam", edited: true }], blanks: [{ teacher_id: T1, entry_date: "2027-01-05" }] }));
  const sync = () => q(`insert into ishanga_calendar_entries (teacher_id, entry_date, program_text, place_text, edited_in_app) values ($1,'2027-01-04','Satsang','Kochi',false),($1,'2027-01-05','Satsang','Kochi',false)
    on conflict (teacher_id, entry_date) do update set program_text = excluded.program_text, place_text = excluded.place_text, edited_in_app = excluded.edited_in_app`, [T1]);
  await sync();
  const rows = () => q("select entry_date::text as d, place_text, edited_in_app, edited_by from ishanga_calendar_entries order by entry_date");
  assert.deepEqual(await rows(), [{ d: "2027-01-04", place_text: "Kollam", edited_in_app: true, edited_by: "Asha Nair" }, { d: "2027-01-05", place_text: "", edited_in_app: true, edited_by: "Asha Nair" }]);
  // "Use the sheet again": logged, the day stays, and the next sync writes it.
  assert.equal(await rpc("calendar_follow_sheet", [{ teacher_id: T1, entry_date: "2027-01-05" }]), 1);
  assert.equal((await rows())[1].place_text, "");
  await sync();
  assert.deepEqual((await rows()).map((x) => x.place_text), ["Kollam", "Kochi"]);
  const h = await hist();
  assert.deepEqual(h.slice(2).map((x) => [x.entry_date, x.kind, x.source]), [["2027-01-05", "removed", "app"], ["2027-01-04", "changed", "app"], ["2027-01-05", "follow", "app"], ["2027-01-05", "added", "sheet"]]);
});

test("organisation alone on a sheet program: logged as the app's, and the days still follow the sheet", { skip }, async () => {
  await wipe(); await as(U1);
  await q("insert into ishanga_calendar_entries (teacher_id, entry_date, program_text, place_text) values ($1,'2027-01-04','Satsang','Kochi')", [T1]);
  await rpc("calendar_save", prog({ label_id: L2, start: "2027-01-04", end: "2027-01-04", organisation: "NSS", entries: [{ teacher_id: T1, entry_date: "2027-01-04", program_text: "Satsang", place_text: "Kochi", edited: false }] }));
  assert.equal((await q("select edited_in_app from ishanga_calendar_entries"))[0].edited_in_app, false);
  const h = (await hist())[1];
  assert.deepEqual([h.kind, h.source, h.old_organisation, h.new_organisation], ["changed", "app", "", "NSS"]);
});

test("volunteers: a program with volunteers only, moved, and one taken off", { skip }, async () => {
  await wipe(); await as(U1);
  const pid = await rpc("calendar_save", prog({ end: "2027-01-04", volunteers: [V1, V2] }));
  await rpc("calendar_save", prog({ program_id: pid, start: "2027-01-05", end: "2027-01-05", volunteers: [V1] }));
  await rpc("calendar_save", prog({ program_id: pid, start: "2027-01-05", end: "2027-01-05", volunteers: null }));   // null leaves them
  const h = await hist();
  assert.deepEqual(h.map((x) => [x.volunteer_id === V1 ? 1 : 2, x.entry_date, x.kind]).sort(), [[1, "2027-01-04", "added"], [1, "2027-01-04", "removed"], [1, "2027-01-05", "added"], [2, "2027-01-04", "added"], [2, "2027-01-04", "removed"]]);
  assert.equal((await q("select 1 from calendar_program_volunteers")).length, 1);
});

test("a request's organisation is kept once per request and logged; it cannot be removed from the calendar", { skip }, async () => {
  await wipe(); await as(U1);
  const a = await rpc("calendar_save", prog({ request_id: R1, organisation: "Rotary" }));
  assert.equal(await rpc("calendar_save", prog({ request_id: R1, organisation: "NSS" })), a);
  await assert.rejects(rpc("calendar_remove", { program_id: a }), /comes from a request/);
  assert.deepEqual((await hist()).map((x) => `${x.old_organisation}>${x.new_organisation}`), [">Rotary", ">Rotary", ">Rotary", "Rotary>NSS", "Rotary>NSS", "Rotary>NSS"]);
});

test("sql/203: a program with no one on it yet is kept, its own days logged; once someone is added only theirs are", { skip }, async () => {
  await wipe(); await as(U1);
  const a = await rpc("calendar_save", prog({ unassigned: true }));
  await rpc("calendar_save", prog({ program_id: a, unassigned: true, place: "Kollam", end: "2027-01-05" }));
  let g = groupHistory((await hist()).filter((x) => !x.teacher_id));
  assert.deepEqual(g.map((x) => [x.kind, x.from, x.to]).sort(), [["added", "2027-01-04", "2027-01-06"], ["changed", "2027-01-04", "2027-01-05"], ["removed", "2027-01-06", "2027-01-06"]]);
  const n = (await hist()).length; await as(U1);
  await rpc("calendar_save", prog({ program_id: a, unassigned: false, place: "Kollam", end: "2027-01-05", plans: [{ id: null, teacher_id: T1, start: "2027-01-04", end: "2027-01-05" }] }));
  assert.deepEqual((await hist()).slice(n).map((x) => [x.teacher_id, x.kind]), [[T1, "added"], [T1, "added"]]);
  assert.equal((await q("select unassigned from calendar_programs"))[0].unassigned, false); await as(U1);
  const b = await rpc("calendar_save", prog({ unassigned: true })); await rpc("calendar_remove", { program_id: b });
  assert.equal((await hist()).filter((x) => x.program_id === b && x.kind === "removed").length, 3); await as(U1);
  await rpc("calendar_save", prog({ request_id: R1, unassigned: true, organisation: "X" }));
  assert.equal((await q("select unassigned from calendar_programs where request_id is not null"))[0].unassigned, false);
});

test("a save is all or nothing", { skip }, async () => {
  await wipe(); await as(U1);
  await assert.rejects(rpc("calendar_save", prog({ volunteers: [V1], plans: [{ id: L1, teacher_id: T1, start: "2027-01-04", end: "2027-01-06" }] })), /changed by someone else/);
  assert.equal((await hist()).length, 0);
  assert.equal((await q("select 1 from calendar_programs")).length, 0);
});

test("only the scheduling team and admins reach volunteers, programs and history; nobody can change the history", { skip }, async () => {
  await wipe(); await as(U1);
  await rpc("calendar_save", prog({ volunteers: [V1] }));
  assert.equal((await q("select 1 from volunteers")).length, 2);
  await assert.rejects(q("delete from ishanga_calendar_history"), /permission denied/);
  await assert.rejects(q("insert into ishanga_calendar_history (entry_date, kind, source, by_name) values (now(), 'added', 'app', 'x')"), /permission denied/);
  await assert.rejects(q("select calendar_log_days(null,null,null,'app',null,null,null,null,null,null,null,null,null,null)"), /permission denied/);
  await as(U3);   // web update and Hatha scheduling
  for (const t of ["volunteers", "calendar_programs", "calendar_program_volunteers", "ishanga_calendar_history"]) assert.equal((await q(`select 1 from ${t}`)).length, 0, t);
  await assert.rejects(q("insert into volunteers (name) values ('x')"), /row-level security/);
  await assert.rejects(rpc("calendar_save", prog({})), /Only the scheduling team/);
  await db.exec("reset role; set role anon"); await assert.rejects(q("select 1 from volunteers"), /permission denied/); await owner();
});

test("the scheduling team may add a centre's own name to the place list, nothing else", { skip }, async () => {
  await wipe(); await as(U1);
  await rpc("calendar_save", prog({ place_map: { place_key: "kochi", place_text: "Kochi", city_id: C1 } }));
  await owner(); assert.equal((await q("select 1 from ishanga_calendar_place_map")).length, 1); await as(U1);
  await assert.rejects(q("insert into ishanga_calendar_place_map values ('x','Somewhere','centre',$1)", [C1]), /row-level security/);
  await owner();
});
