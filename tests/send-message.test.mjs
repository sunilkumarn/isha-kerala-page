// Communication: Send message to the request's coordinator, for programs that track delivery. Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const row = src("app/scheduling/communication/CommRow.tsx");
const comm = src("app/scheduling/communication/page.tsx");

test("who it goes to: always the centre's coordinator(s) from Settings, Centres, whoever raised the request; names, never email", () => {
  assert.match(comm, /const people = coords\.filter\(\(x\) => x\.city_id === r\.city_id\)\.flatMap\(\(x\) => persons\(x\.name, x\.phone\)\);/);
  assert.doesNotMatch(comm, /senderPhone/);
  assert.match(comm, /supabase\.from\("centre_people"\)\.select\("city_id, name, phone"\)\.eq\("kind", "coordinator"\)/);   // once, with the page's load
  assert.match(comm, /status\.push\(`Coordinator: \$\{contacts\.map\(\(x\) => x\.name\)\.join\(", "\)\}`\)/);
  assert.doesNotMatch(comm, /Coordinator: \$\{[^}]*email/);
});

test("Send message ▾ only for programs that track delivery; the others keep Copy message; no Call", () => {
  assert.match(row, /\{p\.text && p\.tracked && <SendMenu text=\{p\.text\} contacts=\{p\.contacts \?\? \[\]\} sheet=\{p\.phone\} \/>\}/);
  assert.match(row, /\{p\.text && !p\.tracked && \(/);
  assert.match(row, /WhatsApp \{c\.name\}<\/b><span className="sub">Opens chat with the message filled in<\/span>/);
  assert.match(row, /No number on file/);
  assert.doesNotMatch(row, /tel:|>Call</);
  // opening WhatsApp does not mark delivered
  assert.doesNotMatch(row.slice(row.indexOf("function SendMenu"), row.indexOf("function CreativeMenu")), /onDeliver|set_message_delivered/);
});

test("wa.me link: digits, 91 added to a 10-digit number, the same text as Copy message", async () => {
  const m = /export function waLink\(phone: string, text: string\): string \{([\s\S]*?)\n\}/.exec(row);
  const waLink = new Function("phone", "text", m[1].replace(/: string/g, ""));
  assert.equal(waLink("98765 43210", "*Hi* _there_"), "https://wa.me/919876543210?text=*Hi*%20_there_");
  assert.equal(waLink("09876543210", "x"), "https://wa.me/919876543210?text=x");
  assert.equal(waLink("+91 98765 43210", "x"), "https://wa.me/919876543210?text=x");
  assert.match(row, /href=\{waLink\(c\.phone, text\)\}/);
});

test("sql/184: read only, for communication and admin, on centre_people", () => {
  const q = src("sql/184_communication_reads_centre_coordinators.sql");
  assert.match(q, /create policy centre_people_comm_read on public\.centre_people for select to authenticated\s+using \(has_role\('communication'\) or has_role\('admin'\)\);/);
  assert.doesNotMatch(q, /enable row level security|disable row level security|for (insert|update|delete|all)/i);
});

test("Communication on phones: half-width buttons, a line that does not repeat the tab, desktop rules untouched", () => {
  const css = readFileSync(new URL("../app/scheduling/scheduling.css", import.meta.url), "utf8");
  const page = readFileSync(new URL("../app/scheduling/communication/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(css, /\.cmdel,[^{]*\{grid-column:1\/-1\}/);
  assert.match(page, /const inTab = phone && !past;/);
  assert.match(page, /it\?\.list === "ready" && !inTab\) status\.push\(track \? "Message ready" : "Approved"\)/);
});
