// What a centre coordinator reads describes their own request's outcome, never the back-office steps or teams.
// Shared screens keep the internal wording for everyone else, switched by the one role check (isCentreOnly).
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { centreHistoryLine, creativeForCentre } from "../lib/scheduling.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const INTERNAL = /schedul|web update person|communication|creative team|creative coordinator|creative volunteer|admin|Ishanga|portal/i;

test("the Requests heading line names no team", () => {
  const list = src("app/scheduling/CentreRequests.tsx");
  assert.match(list, /"Every request from your centre, newest first\."/);
  assert.doesNotMatch(list, /Scheduling assigns/);
});

test("the centre coordinator's own screens name no internal team", () => {
  for (const p of ["app/scheduling/CentreRequests.tsx", "app/scheduling/CentreExtras.tsx", "app/scheduling/venues/page.tsx", "app/scheduling/contacts/page.tsx", "app/scheduling/ContactDialog.tsx"]) {
    const visible = src(p).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").match(/"[^"]*"|>[^<>{}]+</g) ?? [];
    for (const t of visible) assert.doesNotMatch(t.replace(/^["']|["']$/g, ""), /schedul(er|ing team)|communication|creative team|coordinator|admin/i, `${p}: ${t}`);
  }
});

test("shared screens switch on isCentreOnly, keeping the old words for everyone else", () => {
  const form = src("app/scheduling/RequestForm.tsx"), venue = src("app/scheduling/VenueForm.tsx"), panel = src("app/scheduling/RequestPanel.tsx"), row = src("app/scheduling/RowCard.tsx");
  assert.match(form, /const cco = isCentreOnly\(me\);/);
  for (const [a, b] of [
    ["Fill this in once with everything about the program.", "The scheduler takes it from here."],
    ["These may change when the request is confirmed.", "The scheduler can change these when confirming."],
    ["This goes on the poster.", "The creative team puts this on the poster."],
    ["If not booked yet, choose No.", "The scheduler will follow up with the centre coordinator."],
    ["The poster and videos for this program are sent to this person.", "The creative team sends the poster"],
    ["Note (optional)", "Note for the scheduler (optional)"],
  ]) { assert.ok(form.includes(a), a); assert.ok(form.includes(b), b); }
  assert.match(venue, /const cco = isCentreOnly\(useMe\(\)\);/);
  assert.match(venue, /cco \? "Malayalam, for the posters"/);
  assert.match(panel, /const cco = isCentreOnly\(me\);/);
  assert.match(panel, /\{!cco && \(!staff \|\| \(!sched && status === "Submitted"\)\) && <span className="sub">The scheduling team will confirm this request\.<\/span>\}/);
  assert.match(panel, /creativeForCentre\(r, cco\)/);
  assert.match(row, /const plain = isCentreOnly\(useMe\(\)\);/);
  assert.match(row, /creativeForCentre\(r, plain\)/);
  // One role check, not role names spread over these files.
  for (const s of [form, venue, row]) assert.doesNotMatch(s, /roles\.includes\("requester"\)/);
});

test("the creative line follows the creative only, for everyone: no 'pending communication' step", () => {
  const r = { program_name: "Monthly Satsang", status: "Web updated", creative_state: "Ready", message_delivered_at: null };
  assert.equal(creativeForCentre(r, true).label, "Creative ready");
  assert.equal(creativeForCentre(r).label, "Creative ready");
  assert.equal(creativeForCentre({ ...r, creative_state: "Shared" }).label, "Creative delivered");
  assert.equal(creativeForCentre({ ...r, message_delivered_at: "2027-01-01" }).label, "Creative ready");   // a delivered message changes nothing
  for (const s of [null, "Assigned", "Review", "Ready", "Shared"]) {
    const c = creativeForCentre({ ...r, creative_state: s }, true);
    if (c) assert.doesNotMatch(c.label, INTERNAL);
  }
});

test("history in plain words: outcomes kept, internal steps left out", () => {
  const cases = [
    ["Created", "Requested"],
    ["Edited: changed the time", "Request edited"],
    ["Status: Submitted → Awaiting Web Update. Scheduler choices: no Ishanga", "Confirmed"],
    ["Confirmed and published to website", "Confirmed"],
    ["Status: Awaiting Web Update → Web updated. Portal and internal website", "Web updated"],
    ["Status: Web updated → Cancelled", "Cancelled"],
    ["Status: Postponed → Submitted", "Requested again"],
    ["Venue changed to Town Hall", "Venue changed"],
    ["Contact numbers changed", "Contact number changed"],
    ["Teacher changed. Ishangas: Asha, Ravi", null],
    ["Submitted for web update", null],
    ["Registration link saved", null],
    ["Ishanga calendar changed", null],
    ["msg_delivered", null],
    ["Status: Web updated → Archived", null],
    ["Venue Malayalam name set", null],
    [null, null],
  ];
  for (const [a, want] of cases) assert.equal(centreHistoryLine(a), want, String(a));
  const shown = cases.map(([a]) => centreHistoryLine(a)).filter(Boolean);
  for (const t of shown) assert.doesNotMatch(t, INTERNAL);
});
