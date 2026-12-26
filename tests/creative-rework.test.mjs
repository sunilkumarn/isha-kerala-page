// Request changes on a creative that was already delivered (sql/183). Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { creativeReworking, liveCreativeLinks, readyCreatives } from "../lib/scheduling.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const sql = src("sql/183_creative_rework_after_delivery.sql");

test("sql/183: under review, ready AND delivered can be sent back; nothing else", () => {
  assert.match(sql, /if r\.creative_state is null or r\.creative_state not in \('Review','Ready','Shared'\) then raise exception 'Only a creative that is under review, ready or delivered can be sent back';/);
  assert.match(sql, /elsif not coord then raise exception 'You are not allowed to do this'/);   // the same people as before
});

test("sql/183: a delivered creative goes back to its maker without its delivered links, the old ones kept with the note and in history", () => {
  assert.match(sql, /update requests set creative_state = 'Assigned', creative_links = '\[\]'::jsonb, creative_delivered_at = null,/);
  assert.match(sql, /'after_delivery', true, 'delivered_at', r\.creative_delivered_at, 'previous_links', coalesce\(r\.creative_links, '\[\]'::jsonb\)/);
  assert.match(sql, /'Creative sent back after delivery: ' \|\| left\(btrim\(p_text\), 300\)/);
  assert.match(sql, /insert into request_history\(request_id, by_email, by_name, action, changes\)/);
  assert.doesNotMatch(sql.split("'changes' then")[1].split("elsif p_action = 'ready'")[0], /message_delivered/);   // the message's delivered status is untouched
  // the review step still needs at least one link, so the new version must get fresh ones
  assert.match(sql, /if jsonb_array_length\(links\) = 0 then raise exception 'Add at least one link first';/);
  // it stops if the live function is not the one this file replaces
  assert.match(sql, /raise exception 'Stopped, nothing changed: creative_action is/);
});

test("Being reworked: only while a creative sent back after delivery is being made again", () => {
  const after = [{ after_delivery: true }];
  assert.equal(creativeReworking({ creative_state: "Assigned", creative_changes: after }), true);
  assert.equal(creativeReworking({ creative_state: "Review", creative_changes: after }), true);
  assert.equal(creativeReworking({ creative_state: "Ready", creative_changes: after }), false);    // ready again
  assert.equal(creativeReworking({ creative_state: "Assigned", creative_changes: [{}] }), false); // an ordinary send-back
  const comm = src("app/scheduling/communication/page.tsx");
  assert.match(comm, /if \(creativeReworking\(r\)\) status\.push\(\{ clock: true, text: "Creative not ready yet" \}, "Being reworked"\);/);
});

test("Creatives: Request changes shows for a delivered creative (the Approved stage holds Ready and delivered); the previous version stays visible", () => {
  const cr = src("app/scheduling/creatives/page.tsx");
  assert.match(cr, /return r\.creative_state === "Shared" \|\| r\.creative_state === "Ready" \? "ready"/);
  assert.match(cr, /\{coord && \(k === "review" \|\| k === "ready"\) && <button className="o" disabled=\{busy\} onClick=\{\(\) => \{ setPick\(links\.length === 1 \? \[links\[0\]\.url\] : \[\]\); setChg\(chg === r\.id \? null : r\.id\); \}\}>Request changes<\/button>\}/);
  assert.match(cr, /\{c\.after_delivery \? " after delivery" : ""\}/);
  assert.match(cr, /"Previous version" : c\.done \? "Files changed" : "Files to change"\}\{c\.delivered_at \?/);
});

test("sql/183: rebuilt with the live argument list (defaults kept), so it cannot fail on the defaults", () => {
  assert.match(sql, /pg_get_function_arguments\(p\.oid\) as args/);
  assert.match(sql, /execute format\('create or replace function public\.creative_action\(%s\) returns void language plpgsql security definer set search_path = public as %L',\s+f\.args, v_body\);/);
});

test("a program that already ended: old links stay expired, the reworked version's links are fresh", () => {
  const link = (added) => ({ name: "Poster", url: "https://example.test/x", added });
  const r = (added) => ({ status: "Web updated", start_date: "2026-12-10", end_date: "2026-12-16", creative_state: "Ready", creative_links: [link(added)] });
  assert.equal(liveCreativeLinks(r("2026-12-12T00:00:00Z"), "2026-12-17").length, 1);   // until the day after the program ends
  assert.equal(liveCreativeLinks(r("2026-12-12T00:00:00Z"), "2026-12-24").length, 0);
  assert.equal(liveCreativeLinks(r(undefined), "2026-12-24").length, 0);
  assert.equal(liveCreativeLinks(r("2026-12-20T00:00:00Z"), "2026-12-24").length, 1);
  assert.equal(readyCreatives(r("2026-12-20T00:00:00Z"), "2026-12-24").length, 1);
  const cr = src("app/scheduling/creatives/page.tsx");
  assert.match(cr, /if \(creativeReworking\(r\)\) return true;/);
  assert.match(cr, /&& !links\.length && !creativeReworking\(r\);/);
});

test("sql/189 and Creatives: more creatives at every stage, never unapproved, never losing the last or a typed link", () => {
  const s9 = src("sql/189_more_creatives_at_every_stage.sql"), cr = src("app/scheduling/creatives/page.tsx");
  assert.doesNotMatch(s9.split("$body$")[1], /Links can only be changed before the creative goes for review/);
  assert.match(s9, /creative_state = case when r\.creative_state in \('Ready','Shared'\) and not coord then 'Review' else r\.creative_state end/);
  assert.match(s9, /This is the only link\./);
  assert.match(s9, /creative_action is not the version from sql\/183/);
  assert.match(cr, /const canAdd = canWork\(r\) && k !== "make" && k !== "cx" && !expired;/);
  assert.doesNotMatch(cr, /links\.length < 12/);
  assert.match(cr, /idx: \(r\.creative_links \?\? \[\]\)\.indexOf\(l\)/);   // the place in the saved list, not in the shown one
  assert.match(cr, /onClick=\{\(\) => sendForReview\(r\.id\)\}/);
});

test("Request changes names the files: one file is selected by itself, several need a choice, the others stay in the list", () => {
  const s9 = src("sql/189_more_creatives_at_every_stage.sql"), cr = src("app/scheduling/creatives/page.tsx");
  assert.match(s9, /creative_links = keep, creative_delivered_at = null/);
  assert.match(cr, /links\.length > 0 && !pick\.length/);
  assert.match(cr, /act\(r\.id, "changes", \{ text: note\.trim\(\), url: pick\.join\("\\n"\) \|\| undefined \}\)/);
});
