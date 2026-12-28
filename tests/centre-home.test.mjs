// A centre coordinator's requests list is their Home: the menu item reads Home (same route), and the page greets them by name.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canTemplates, greeting, isAdmin, isCentreOnly, isHathaOnly, isCreative, isCreativeCoordinator, isStaff } from "../lib/scheduling.ts";
import { navTree } from "../lib/navTree.ts";
const H = { isStaff, isAdmin, isCreative, isCreativeCoordinator, canTemplates, isCentreOnly, isHathaOnly };
const me = (roles, centre_ids = ["c1"]) => ({ email: "x@y.z", full_name: "X", roles, centre_ids });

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
  const home = (p) => navTree(me(["requester"]), p, H)[0];
  assert.deepEqual([home("/scheduling").label, home("/scheduling").items[0].href, home("/scheduling").items[0].on], ["Home", "/scheduling", true]);
  assert.equal(home("/scheduling/venues").items[0].on, false);
  // An open request is the same page (/scheduling?open=<id>), so Home stays highlighted there.
  assert.match(list, /const openId = sp\.get\("open"\);/);
  assert.match(list, /back="Back to Home"/);
});

test("other roles keep their menu: staff Home or My requests, nobody else gets a renamed item", () => {
  const top = (roles) => navTree(me(roles), "/scheduling", H).map((a) => a.label);
  assert.equal(top(["scheduling"])[0], "Home");
  assert.ok(top(["creative_volunteer", "requester"]).includes("My requests"));
  assert.equal(top(["requester", "scheduling"])[0], "Home");
  assert.match(layout, /navTree\(me, pathname,/);
});

test("the greeting and the view toggle share one line; the subtitle sits under the greeting; the toggle wraps under it on a phone", () => {
  assert.match(list, /<div className="pghd ccrh">\s*<div className="ccrt">\s*<h1>\{greeting\(me\?\.full_name\)\}<\/h1>\s*<div className="sub">[^\n]+<\/div>\s*<\/div>\s*<div className="ccvt"/);
  assert.match(list, /"Every request from your centre, newest first\."/);
  assert.match(css, /\.sch\.cco \.pghd\.ccrh\{flex-direction:row;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 12px;margin:0\}/);
  assert.match(css, /\.sch \.ccrt\{flex:1 1 240px;min-width:0;display:flex;flex-direction:column;gap:2px\}/);
  assert.match(css, /\.sch \.ccrt \.sub\{margin:0;font-size:13px;line-height:1\.35;color:var\(--mut\)\}/);
  // desktop: the toggle is centred on the greeting line
  assert.match(css, /@media\(min-width:720px\)\{\.sch\.cco \.pghd\.ccrh\{align-items:flex-start\}\.sch \.ccrh \.ccvt\{margin-top:-7px\}\}/);
});

test("Home spacing: 12px above the header (8px on a phone) and 12px below it", () => {
  assert.match(css, /\.sch\.cco \.w:has\(>\.ccrh\)\{padding-top:12px;gap:12px\}/);
  assert.match(css, /@media\(max-width:719px\)\{\.sch\.cco \.w:has\(>\.ccrh\)\{padding-top:8px\}\}/);
});

test("no card edge is clipped: the list card is not a scroll box, no hairline above the first card, 4px room above and below", () => {
  assert.match(css, /\.sch\.cco \.card\.rql\.ccv\{background:transparent;border:0;box-shadow:none;padding:0;overflow:visible\}/);
  assert.match(css, /\.sch\.cco \.ccv \.rqlist\{border-top:0;padding:4px 0\}/);
  assert.match(css, /\.sch\.cco \.ccv \.rqlist \.rq\.cmp,\.sch\.cco \.ccv \.rqlist \.rq\.cmp\.sel\{margin:8px 0 0;border:1px solid var\(--line\);border-radius:14px/);
});

test("list and detail side by side from 1024px, starting on the same grid row so their tops line up", () => {
  assert.match(list, /setWide\(window\.innerWidth >= 1024\)/);
  assert.match(css, /\.sch\.cco\.mdp \.card\.rql\.ccv>\.rqlist,\.sch\.cco\.mdp \.card\.rql\.ccv>#dtl\{grid-row:1\}/);
  assert.match(css, /\.sch\.cco\.mdp \.card\.rql\.ccv\{row-gap:0\}/);
  assert.match(css, /@media\(min-width:1024px\) and \(max-width:1279px\)\{[^@]*#dtl\{display:block;grid-column:2;position:sticky;top:12px/);
});
