// Request changes on a creative that was already delivered (sql/182). Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { creativeReworking } from "../lib/scheduling.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const sql = src("sql/182_creative_rework_after_delivery.sql");

test("sql/182: under review, ready AND delivered can be sent back; nothing else", () => {
  assert.match(sql, /if r\.creative_state is null or r\.creative_state not in \('Review','Ready','Shared'\) then raise exception 'Only a creative that is under review, ready or delivered can be sent back';/);
  assert.match(sql, /elsif not coord then raise exception 'You are not allowed to do this'/);   // the same people as before
});

test("sql/182: a delivered creative goes back to its maker without its delivered links, the old ones kept with the note and in history", () => {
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
  assert.match(comm, /if \(creativeReworking\(r\)\) status\.push\(\{ clock: true, text: "Being reworked" \}\);/);
});

test("Creatives: Request changes shows for a delivered creative (the Approved stage holds Ready and delivered); the previous version stays visible", () => {
  const cr = src("app/scheduling/creatives/page.tsx");
  assert.match(cr, /return r\.creative_state === "Shared" \|\| r\.creative_state === "Ready" \? "ready"/);
  assert.match(cr, /\{coord && \(k === "review" \|\| k === "ready"\) && <button className="o" disabled=\{busy\} onClick=\{\(\) => setChg\(chg === r\.id \? null : r\.id\)\}>Request changes<\/button>\}/);
  assert.match(cr, /\{c\.after_delivery \? " after delivery" : ""\}/);
  assert.match(cr, /Previous version\{c\.delivered_at \?/);
});

test("sql/183: the same change, rebuilt with the live argument list (defaults kept), so it cannot fail on the defaults", () => {
  const q = src("sql/183_creative_rework_after_delivery.sql");
  assert.match(q, /pg_get_function_arguments\(p\.oid\) as args/);
  assert.match(q, /execute format\('create or replace function public\.creative_action\(%s\) returns void language plpgsql security definer set search_path = public as %L',\s+f\.args, v_body\);/);
  // the body is 182's, unchanged
  const body = (t) => t.slice(t.indexOf("declare r requests%rowtype;"), t.indexOf("raise exception 'Unknown action';"));
  assert.equal(body(q).replace(/\r\n/g, "\n"), body(sql).replace(/\r\n/g, "\n"));
  assert.match(q, /Do NOT run 182; run this one\./);
});
