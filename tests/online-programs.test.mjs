// Online programs (Settings > Program setup > Online): a request has no venue at all.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isOnline, markOnline, venueChangeOf, venueProblem } from "../lib/scheduling.ts";
import { fillMessage, messageContext } from "../lib/messageTags.ts";
import { buildCopyText } from "../lib/requestCopy.ts";
import { sessionProblem, siteOnline } from "../lib/website.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("isOnline: only when the setting is on; off when the column is missing or the program is unknown", () => {
  assert.equal(isOnline({ online: true }), true);
  for (const x of [{ online: false }, { online: null }, {}, null, undefined]) assert.equal(isOnline(x), false);
});

test("markOnline marks only the online programs' requests, and an online request has no venue change", () => {
  const vc = { venueChange: { fromName: "A", toName: "B", at: new Date().toISOString() } };
  const rows = [{ program_name: "X", details: vc }, { program_name: "Y", details: vc }];
  const [x, y] = markOnline(rows, [{ name: "X", online: true }, { name: "Y", online: false }]);
  assert.equal(venueChangeOf(x), null);
  assert.ok(venueChangeOf(y));
  assert.equal(rows[0].online, undefined);           // the loaded row itself is not changed
  assert.equal(markOnline(rows, []), rows);          // column missing: nothing changes
});

test("request form: an online program needs no hall answer, count or venue, only the inquiry contact", () => {
  const f = { online: true, meeting: true, atInstitution: false, hall: "", reg: "", contact: "9000000001", newVenue: null };
  assert.equal(venueProblem(f), null);
  assert.equal(venueProblem({ ...f, newVenue: ["", "", "", ""] }), null);
  assert.equal(venueProblem({ ...f, contact: " " }), "Fill in: first inquiry contact.");
});

test("request form: other programs are checked as before", () => {
  const f = { online: false, meeting: false, atInstitution: false, hall: "", reg: "", contact: "", newVenue: null };
  assert.equal(venueProblem(f), "Fill in: hall booked, registrations expected, first inquiry contact.");
  const ok = { ...f, hall: "Yes", reg: "20", contact: "9000000001" };
  assert.equal(venueProblem(ok), null);
  assert.match(venueProblem({ ...ok, newVenue: ["Hall", "Road", "", ""] }), /^For a new venue/);
  assert.equal(venueProblem({ ...ok, newVenue: ["Hall", "Road", "ഹാൾ", "റോഡ്"] }), null);
  assert.equal(venueProblem({ ...ok, atInstitution: true, newVenue: ["", "", "", ""] }), null);
  assert.equal(venueProblem({ ...f, meeting: true, contact: "9000000001" }), null);
});

const req = {
  program_name: "X", language: "English", start_date: "2027-02-02", end_date: "2027-02-02",
  details: { pincode: "680001", map: "https://maps.example/x", contact1: "9000000001" },
  venues: { name: "Isha Place", name_ml: "ഈശ പ്ലേസ്", address: "Church Road", address_ml: "ചർച്ച് റോഡ്", pincode: "680001", google_maps_url: "https://maps.example/x" },
};
const body = "At {address}\nVenue: {venue}\nMap: {map}\nPin: {pincode}\nCall {contacts}";

test("message tags: a normal program shows its venue, and an empty map link is still reported", () => {
  assert.equal(fillMessage(body, messageContext(req), "English").text, "At Isha Place, Church Road\nVenue: Isha Place, Church Road\nMap: https://maps.example/x\nPin: 680001\nCall 9000000001");
  const none = fillMessage(body, messageContext({ ...req, venues: null, details: { contact1: "9000000001" } }), "English");
  assert.equal(none.ready, false);
  assert.ok(none.missing.includes("Map link"));
});

test("message tags: an online program reads Online, with no address, map link or pincode, and the message is ready", () => {
  for (const lang of ["English", "Malayalam"]) for (const venues of [req.venues, null]) {
    const m = fillMessage(body, messageContext({ ...req, venues, online: true }), lang);
    assert.equal(m.text, "At Online\nVenue: Online\nMap: \nPin: \nCall 9000000001");
    assert.equal(m.ready, true);
  }
  assert.equal(fillMessage("Map: {map} {optional}\nBye", messageContext({ ...req, online: true }), "English").text, "Bye");   // an optional line still goes
  assert.equal(fillMessage("Call {contacts}", messageContext({ ...req, details: {}, online: true }), "English").ready, false);   // other tags are still needed
});

test("Copy details: one Online line and no address", () => {
  const t = buildCopyText({ title: "X", centre: "Thrissur", status: "Submitted", start: "2027-02-02", end: "2027-02-02", visit: false, hatha: false, venueName: "Online", venueAddr: "", pincode: "", map: "", mlName: "", mlAddr: "", institutionSame: false, details: {} });
  assert.match(t, /📍 \*Online\*/);
  assert.doesNotMatch(t, /Map:/);
});

test("website session: an online program needs a centre and no venue; every other program needs a venue", () => {
  const f = { id: null, program: "p", city: "c", venue: "", contact: "", start: "2027-02-02", end: "", from: "", to: "", language: "", published: true, reg: false, link: "", walkin: false };
  assert.equal(sessionProblem(f, true), null);
  assert.equal(sessionProblem({ ...f, city: "" }, true), "Choose a program and a centre.");
  assert.equal(sessionProblem(f), "Choose a program and a venue.");
  assert.equal(sessionProblem({ ...f, venue: "v" }), null);
});

test("website: a program inside an online one is online too; a shared website program keeps the venue of a session that has one", () => {
  const s = [{ name: "X", online: true, program_id: "1" }, { name: "Y", online: false, program_id: "2" }, { name: "Z", online: true, program_id: "2" }, { name: "N", online: true, program_id: null }];
  assert.equal(siteOnline(s, { id: "1" }, true), true);
  assert.equal(siteOnline(s, { id: "9", parent_id: "1" }), true);
  assert.equal(siteOnline(s, { id: "2" }, true), false);
  assert.equal(siteOnline(s, { id: "2" }), true);
  assert.equal(siteOnline(s, { id: "9", parent_id: null }), false);
  assert.equal(siteOnline([], { id: "1" }), false);
});

test("before the column exists: the edit page, the panel and Program setup go on without it", () => {
  assert.match(src("app/scheduling/[id]/edit/page.tsx"), /select\("fee, venue_optional, online"\)[\s\S]{0,120}if \(pf\.error\)[\s\S]{0,80}select\("fee, venue_optional"\)/);
  assert.match(src("app/scheduling/RequestPanel.tsx"), /centre_can_say_assigned, online"\)[\s\S]{0,160}x\.error \?[\s\S]{0,240}centre_can_say_assigned"\)/);
  assert.match(src("app/scheduling/settings/program-setup/edit/page.tsx"), /online: _on, \.\.\.rest/);
  assert.match(src("lib/onlinePrograms.ts"), /r\.error \? \[\]/);
});
