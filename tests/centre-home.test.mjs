// A centre coordinator's requests list is their Home: the menu item reads Home (same route), and the page greets them by name.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { greeting } from "../lib/scheduling.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const layout = src("app/scheduling/layout.tsx");
const list = src("app/scheduling/CentreRequests.tsx");
const css = src("app/scheduling/scheduling.css");

test("greeting: Namaskaram with the person's name; just Namaskaram without one; never the email", () => {
  assert.equal(greeting("Asha Menon"), "Namaskaram, Asha Menon");
  assert.equal(greeting("  Asha   Menon "), "Namaskaram, Asha Menon");
  for (const none of [null, undefined, "", "   "]) assert.equal(greeting(none), "Namaskaram");
  assert.equal(greeting("asha@example.org"), "Namaskaram");   // a name field holding an email is never shown
  assert.match(list, /<h1>\{greeting\(me\?\.full_name\)\}<\/h1>/);
  assert.doesNotMatch(list, /me\?\.email\}|\{me\.email|greeting\(me\?\.email/);
  assert.doesNotMatch(list, /<h1>Requests<\/h1>/);
});

test("menu: Home for the centre coordinator, on the same route, highlighted on the list and on an open request", () => {
  assert.match(layout, /centreOnly \? \[\s*\["inbox", "Home", "\/scheduling", pathname === "\/scheduling"\]/);
  // An open request is the same page (/scheduling?open=<id>), so Home stays highlighted there.
  assert.match(list, /const openId = sp\.get\("open"\);/);
  assert.match(list, /back="Back to Home"/);
});

test("other roles keep their menu: staff Home or My requests, nobody else gets a renamed item", () => {
  assert.match(layout, /\["home", isStaff\(me\) \? "Home" : "My requests", "\/scheduling"/);
  assert.match(layout, /if \(teamOnly && me\.roles\.includes\("requester"\)\) items\.push\(\["home", "My requests", "\/scheduling"/);
  assert.equal((layout.match(/"inbox", "Home"/g) ?? []).length, 1);
});

test("the heading line is only the greeting; the subtitle and the view toggle share the next line, wrapping on a phone", () => {
  assert.match(list, /<h1>\{greeting\(me\?\.full_name\)\}<\/h1>\s*<div className="ccrt">\s*<div className="sub">/);
  assert.match(list, /"Every request from your centre, newest first\."/);
  assert.match(css, /\.sch \.ccrt\{display:flex;align-items:center;justify-content:space-between;gap:6px 12px;flex-wrap:wrap/);
  assert.match(css, /\.sch \.ccrt \.sub\{flex:1 1 240px;min-width:0;margin:0\}/);
});
