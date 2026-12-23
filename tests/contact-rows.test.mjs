// Contact rows (the enquiry number a program uses, per centre) come from Settings > Program setup, not from code.
// Guru Pooja has its own row; Guru Purnima has none and uses the centre default. Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CONTACT_DEFAULT, contactCells, contactGroupForProgram, contactGroups, contactRowOf, missingContactTypes } from "../lib/scheduling.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const sql = src("sql/178_split_guru_pooja_poornima_contacts.sql");

// Program setup after sql/178 (as data in the test, never in the app).
const SETUPS = [
  { name: "Inner Engineering", contact_group: "Inner Engineering", sort_order: 1 },
  { name: "Monthly Satsang", contact_group: "Satsang", sort_order: 2 },
  { name: "Guru Pooja", contact_group: "Guru Pooja", sort_order: 3 },
  { name: "Guru Purnima", contact_group: null, sort_order: 4 },
  { name: "Isha Sangamam", contact_group: "Isha Sangamam", sort_order: 5 },
  { name: "Mahashivratri Screening", contact_group: null, sort_order: 6 },   // a program added later with no row
];
const C = (id, name, group, o = {}) => ({ id, name, phone: "9876543210 & 9207918703", city_id: "thr", is_center_specific: false, place: null, contact_group: group, ...o });

test("the rows come from Program setup, in its order; Poornima has none", () => {
  const g = contactGroups(SETUPS);
  assert.deepEqual(g, ["Inner Engineering", "Satsang", "Guru Pooja", "Isha Sangamam"]);
  assert.ok(!g.some((x) => /poornima|purnima/i.test(x)));
  assert.equal(contactGroupForProgram(SETUPS, "Guru Pooja"), "Guru Pooja");
  assert.equal(contactGroupForProgram(SETUPS, "Guru Purnima"), null);   // falls back to the centre default
  assert.equal(contactGroupForProgram(SETUPS, "Mahashivratri Screening"), null);   // a new program with no row: the default
  assert.equal(contactGroupForProgram(SETUPS, "Inner Engineering (Private institution)"), "Inner Engineering");
  assert.equal(contactGroupForProgram(SETUPS, "Not in setup"), null);
});

test("Guru Pooja keeps its two numbers; Poornima cannot be added as a row", () => {
  const { cell } = contactCells([C("gp", "Thrissur - Guru Pooja", "Guru Pooja"), C("d", "Thrissur", null, { is_center_specific: true })]);
  assert.equal(cell["thr|Guru Pooja"].phone, "9876543210 & 9207918703");
  assert.equal(contactRowOf(cell["thr|Centre default"]), CONTACT_DEFAULT);
  const miss = missingContactTypes(cell, "thr", contactGroups(SETUPS));
  assert.ok(!miss.includes("Guru Pooja") && !miss.some((x) => /poornima|purnima/i.test(x)));
  assert.match(sql, /raise exception 'No program uses a "%" number\. Choose another program type\.', p_type;/);
});

test("no program name in the app's contact code", () => {
  const files = ["app/scheduling/contacts/page.tsx", "app/scheduling/settings/contacts/page.tsx", "app/scheduling/ContactDialog.tsx", "app/scheduling/contactGroups.ts", "app/scheduling/CentreChoice.tsx"];
  for (const p of files) {
    const s = src(p);
    assert.doesNotMatch(s, /Guru Poo|Poornima|Purnima|CONTACT_TYPES|contactTypeOf\b|contactTypeForProgram/, p);
  }
  // The lib's contact helpers: no program names at all between the contact-row block's start and the next section.
  const lib = src("lib/scheduling.ts");
  const block = lib.slice(lib.indexOf("export type ContactGroupSource"), lib.indexOf("/** Splits a stored number"));
  assert.doesNotMatch(block, /Inner Engineering|Satsang|Hatha|Ashram|Free Yoga|Sangamam/);
  const form = src("app/scheduling/RequestForm.tsx");
  assert.match(form, /const ctype = contactGroupForProgram\(csetups, base\);/);
  assert.doesNotMatch(form, /contactTypeOf|contactTypeForProgram/);
});

test("Settings > Program setup edits a program's contact row", () => {
  const ps = src("app/scheduling/settings/program-setup/edit/page.tsx");
  assert.match(ps, /<L t="Contact row"/);
  assert.match(ps, /<option value="">None \(the centre default number\)<\/option>/);
  assert.match(ps, /contact_group: cgroup/);
});

test("sql/178: filled once, Guru Pooja renamed for all centres, functions read the columns", () => {
  assert.match(sql, /^begin;$/m);
  assert.match(sql, /^commit;$/m);
  // filled only when the column is new, so re-running never overwrites a choice made in Settings
  assert.match(sql, /if not exists \(select 1 from information_schema\.columns where table_schema = 'public' and table_name = 'program_setup' and column_name = 'contact_group'\) then/);
  assert.match(sql, /if not exists \(select 1 from information_schema\.columns where table_schema = 'public' and table_name = 'contacts' and column_name = 'contact_group'\) then/);
  assert.match(sql, /when name ilike 'Guru Pooja%' then 'Guru Pooja'/);
  assert.doesNotMatch(sql, /then 'Guru Pooja and Poornima'/);
  assert.doesNotMatch(sql, /Purnima%' then/);
  // every centre: the rename is by row, not by centre name
  const code = sql.replace(/--.*$/gm, "");
  assert.doesNotMatch(code, /Thrissur|Ernakulam|Palakkad|Kollam/);
  const rename = /regexp_replace\(name, '([^']+)', 'Guru Pooja', 'i'\)/.exec(sql);
  const re = new RegExp(rename[1].replace(/\\s/g, "\\s").replace(/\\w/g, "\\w"), "i");
  for (const [from, to] of [["Palakkad - Guru Pooja & Poornima", "Palakkad - Guru Pooja"], ["Ernakulam - Guru Poornima", "Ernakulam - Guru Pooja"], ["Kollam - Town - Guru Pooja and Poornima", "Kollam - Town - Guru Pooja"]]) {
    assert.equal(from.replace(re, "Guru Pooja"), to);
  }
  // the database matches contacts by the column, not by name
  assert.match(sql, /c\.city_id = r\.city_id and c\.contact_group = ty/);
  assert.match(sql, /\(c\.contact_group = ty or lower\(btrim\(c\.name\)\) = lower\(gen\)\)/);
  assert.match(sql, /select nullif\(btrim\(ps\.contact_group\), ''\)\s+from program_setup ps/);
  // existing requests keep their stored numbers: no update of requests
  assert.doesNotMatch(sql, /update (public\.)?requests/);
});
