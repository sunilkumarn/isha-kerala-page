// Boarding points: a list of their own (sql/205), offered on the trip request, when a confirmed trip changes, and on Edit request.
// The SQL part needs PGlite (see program-calendar-sql.test.mjs); without it those tests are skipped.
import test, { before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { boardingEdit, boardingFor, boardingLabel, boardingMapOf, findBoarding } from "../lib/boarding.ts";

const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const bp = (id, name, last_used = null, o = {}) => ({ id, city_id: "c1", name, address: null, name_ml: "കവല", map_url: "https://maps.app.goo.gl/x", last_used, ...o });

test("a centre's own points, the latest used first, those never used last by name", () => {
  const l = [bp("1", "Zed"), bp("2", "Old", "2026-01-02"), bp("3", "New", "2026-12-02"), bp("4", "Abc"), bp("5", "Else", "2027-01-01", { city_id: "c2" })];
  assert.deepEqual(boardingFor(l, "c1").map((b) => b.name), ["New", "Old", "Abc", "Zed"]);
  assert.equal(findBoarding(l, "  new ")?.id, "3");
  assert.equal(findBoarding(l, ""), undefined);
});

test("the address is shown only when it adds something", () => {
  assert.equal(boardingLabel(bp("1", "Vyttila", null, { address: "Vyttila" })), "Vyttila");
  assert.equal(boardingLabel(bp("1", "Kalyan", null, { address: "near North Bus Stand" })), "Kalyan, near North Bus Stand");
});

test("the map link: saved with the point, else from the form, and only a web address", () => {
  assert.equal(boardingMapOf({ boardingMap: "https://a", form: { visit: { vm: "https://b" } } }), "https://a");
  assert.equal(boardingMapOf({ form: { visit: { vm: "https://b" } } }), "https://b");
  assert.equal(boardingMapOf({ boardingMap: "", form: { visit: { vm: "https://b" } } }), "", "cleared on purpose");
  assert.equal(boardingMapOf({ boardingMap: "javascript:alert(1)" }), "");
  assert.equal(boardingMapOf(null), "");
});

test("editing to another place never keeps the old place's Malayalam or map link", () => {
  const d = { boarding: "Old", boardingMl: "പഴയ", boardingMap: "https://old", form: { pg: "x", visit: { vb: "Old", vc: "9" } } };
  assert.deepEqual(boardingEdit(d, " old ", []), { boarding: "old" });
  assert.deepEqual(boardingEdit(d, "New", [bp("1", "New")]), { boarding: "New", boardingMl: "കവല", boardingMap: "https://maps.app.goo.gl/x", form: { pg: "x", visit: { vb: "New", vc: "9", vbm: "കവല", vm: "https://maps.app.goo.gl/x" } } });
  assert.equal(boardingEdit(d, "Unknown", []).boardingMl, "");
});

test("the screens use the list, and still take a typed point", () => {
  assert.match(src("app/scheduling/RequestForm.tsx"), /boardPts\.length > 0 && \([^]*?<BoardingPick[^]*?label="Boarding point" req><input/);
  assert.match(src("app/scheduling/RequestForm.tsx"), /boardingMap: \(s\.visit\.vm/);
  assert.match(src("app/scheduling/VenueChange.tsx"), /<BoardingPick/);
  assert.match(src("app/scheduling/RequestPanel.tsx"), /href=\{boardingMapOf\(d\)\}/);
  assert.match(src("app/scheduling/[id]/edit/page.tsx"), /boardingEdit\(d, v\.board, points\)/);
});

const at = process.env.PGLITE, skip = at ? false : "set PGLITE to run the SQL tests";
const file = readFileSync(new URL("../sql/205_boarding_points.sql", import.meta.url), "utf8");
const u = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let db;
const rows = async (s) => (await db.query(s)).rows;
const pts = () => rows("select name, address, name_ml, map_url, last_used::text as used, active from boarding_points order by name");
const as = (role, r = "") => db.exec(`reset role; select set_config('test.role', '${r}', false); set role ${role};`);
const owner = () => db.exec("reset role");

before(async () => {
  if (skip) return;
  const { PGlite } = await import(pathToFileURL(at).href);
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create function has_role(r text) returns boolean language sql stable as $$ select r = current_setting('test.role', true) or 'admin' = current_setting('test.role', true) $$;
    create table cities (id uuid primary key, name text); create table programs (id uuid primary key, name text);
    create table venues (id uuid primary key, city_id uuid, name text, address text, name_ml text, google_maps_url text, active boolean);
    create table sessions (id uuid primary key default gen_random_uuid(), venue_id uuid, program_id uuid, start_date date);
    create table requests (id uuid primary key default gen_random_uuid(), city_id uuid, status text, start_date date, details jsonb default '{}');
    insert into cities values ('${u(1)}', 'Kollam'), ('${u(2)}', 'Kannur');
    insert into programs values ('${u(3)}', 'One Day Yoga Center - Visit'), ('${u(4)}', 'Satsang'), ('${u(5)}', 'Maha Shivaratri at Isha');
    insert into venues values ('${u(11)}', '${u(1)}', 'Bypass', '', 'Some venue', null, false), ('${u(12)}', '${u(1)}', 'Class Hall', 'x', 'ഹാൾ', 'https://h', true),
      ('${u(13)}', '${u(2)}', 'Bus Stand', 'Town', 'സ്റ്റാൻഡ്', 'https://b', false), ('${u(14)}', '${u(2)}', 'Test place', '', 'ടെസ്റ്റ്', null, false);
    insert into sessions (venue_id, program_id, start_date) values ('${u(11)}', '${u(3)}', '2026-01-01'), ('${u(11)}', '${u(5)}', '2026-03-01'), ('${u(12)}', '${u(4)}', '2026-04-01'), ('${u(13)}', '${u(3)}', '2026-05-01'), ('${u(14)}', '${u(3)}', '2026-05-01');
    insert into requests (city_id, status, start_date, details) values ('${u(2)}', 'Web updated', '2026-12-12', '{"boarding":"bus  stand","boardingMl":"വേറെ"}'), ('${u(2)}', 'Submitted', '2026-12-13', '{"boarding":"Not confirmed"}');`);
  await db.exec(file);
});

test("SQL: the starting list is the places trips used, not halls, tests or unconfirmed requests", { skip }, async () => {
  assert.deepEqual(await pts(), [
    { name: "Bus Stand", address: "Town", name_ml: "സ്റ്റാൻഡ്", map_url: "https://b", used: "2026-12-12", active: true },
    { name: "Bypass", address: null, name_ml: null, map_url: null, used: "2026-03-01", active: true },
  ]);
});

test("SQL: a new point joins when its trip is confirmed, gets its Malayalam later, and Settings is never overwritten", { skip }, async () => {
  const id = u(21);
  await db.exec(`insert into requests values ('${id}', '${u(1)}', 'Submitted', '2027-02-01', '{"boarding":" New  Stop ","form":{"visit":{"vm":"https://n"}}}')`);
  assert.equal((await pts()).length, 2);
  await db.exec(`update requests set status = 'Awaiting Web Update' where id = '${id}'`);
  assert.deepEqual((await pts()).find((x) => x.name === "New Stop"), { name: "New Stop", address: null, name_ml: null, map_url: "https://n", used: "2027-02-01", active: true });
  await db.exec(`update requests set details = details || '{"boardingMl":"പുതിയ"}' where id = '${id}'`);
  assert.equal((await pts()).find((x) => x.name === "New Stop").name_ml, "പുതിയ");
  await db.exec(`update boarding_points set name_ml = 'ശരി', active = false where name = 'New Stop'; update requests set details = details || '{"x":1}' where id = '${id}'`);
  const p = (await pts()).find((x) => x.name === "New Stop");
  assert.deepEqual([p.name_ml, p.active], ["ശരി", false]);
});

test("SQL: everyone reads the active ones; only the scheduling team and admins change the list; running again changes nothing", { skip }, async () => {
  await as("anon"); assert.equal((await pts()).length, 2);
  await assert.rejects(db.exec(`insert into boarding_points (city_id, name) values ('${u(1)}', 'X')`), /permission denied/);
  await as("authenticated", "requester");
  await assert.rejects(db.exec(`insert into boarding_points (city_id, name) values ('${u(1)}', 'X')`), /row-level security/);
  await assert.rejects(db.exec(`select keep_boarding_point('${u(1)}', 'X', null, null, null, null)`), /permission denied/);
  assert.equal((await rows("update boarding_points set name = 'Y' returning id")).length, 0);
  // A centre coordinator's own change to a confirmed request still saves, though they cannot write the list.
  await owner(); await db.exec("grant select, insert, update on requests to authenticated"); await as("authenticated", "requester");
  await db.exec(`insert into requests (city_id, status, start_date, details) values ('${u(1)}', 'Web updated', '2027-03-01', '{"boarding":"Bypass"}')`);
  await as("authenticated", "scheduling"); assert.equal((await rows(`insert into boarding_points (city_id, name) values ('${u(1)}', 'X') returning id`)).length, 1);
  await as("authenticated", "scheduling"); await db.exec("update boarding_points set active = false where name = 'X'");
  await owner(); const a = await pts(); await db.exec(file); assert.deepEqual(await pts(), a);
  assert.equal(a.find((x) => x.name === "Bypass").used, "2027-03-01");
});
