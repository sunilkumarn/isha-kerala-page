// A centre coordinator's Contacts and Venues: cards in a two-column grid (one column on a phone), only Edit is a link,
// plain numbers (no call or message buttons), no centre name. Other roles' pages (Settings, Contacts and Venues) are not touched.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const css = src("app/scheduling/scheduling.css");
const contacts = src("app/scheduling/contacts/page.tsx");
const venues = src("app/scheduling/venues/page.tsx");
const vform = src("app/scheduling/VenueForm.tsx");
const dialog = src("app/scheduling/ContactDialog.tsx");

test("grid: 1 column below 720px, 2 equal columns from 720px, gap 10px, cards never overflow", () => {
  assert.match(css, /\.sch \.cclist\{display:grid;grid-template-columns:minmax\(0,1fr\);gap:10px;align-items:start\}/);
  assert.match(css, /@media\(min-width:720px\)\{\.sch \.cclist\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\}/);
  assert.match(css, /\.sch \.cccard\{min-width:0;[^}]*border:1px solid var\(--line\);border-radius:14px/);
  assert.match(css, /\.sch \.cccardh b\{flex:1;min-width:0;[^}]*overflow-wrap:anywhere\}/);
  assert.match(css, /\.sch \.ccmut\{min-width:0;[^}]*overflow-wrap:anywhere\}/);
  assert.match(css, /\.sch \.cclist>\.ccempty\{grid-column:1\/-1;text-align:center\}/);   // empty and loading span the grid, centred
});

test("hover raises the border, no shadow; only Edit is a link and keeps a visible focus ring", () => {
  assert.match(css, /\.sch \.cccard:hover\{border-color:color-mix\(in srgb,var\(--ac\) 30%,var\(--line\)\)\}/);
  assert.doesNotMatch(css.match(/\.sch \.cccard[^{]*\{[^}]*\}/g).join(""), /box-shadow/);
  assert.match(css, /\.sch \.cccardh button\.cclink:focus-visible\{outline:2px solid var\(--ac\)/);
  for (const s of [contacts, venues]) {
    assert.match(s, /<div className=\{?[`"]cccard/);
    assert.doesNotMatch(s, /<a |href=|onClick=\{[^}]*\}[^>]*className=\{?[`"]cccard/);
    assert.match(s, /className="sm cclink"/);
  }
});

test("contacts: type and Edit, then Phone and WhatsApp as plain text; no call or message buttons; the default card is dashed", () => {
  assert.match(contacts, /\{ph \? <span>Phone \{ph\}<\/span> : null\}/);
  assert.match(contacts, /\{wa \? <span>WhatsApp \{wa\}<\/span> : null\}/);
  assert.match(contacts, /select\(`\$\{CONTACT_COLS\}, whatsapp`\)/);      // the same one read, one more column
  assert.doesNotMatch(contacts, /tel:|wa\.me|CallBtns|sms:|<Ic n="phone"|<Ic n="chat"/);
  assert.match(contacts, /cccard\$\{dflt \? " dflt" : ""\}/);
  assert.match(contacts, /Used for any program without its own number/);
  assert.match(css, /\.sch \.cccard\.dflt\{border-style:dashed\}/);
});

test("venues: name and Edit, then the address line", () => {
  assert.match(venues, /<b>\{v\.name\}<\/b>/);
  assert.match(venues, /<div className="ccmut">\{line \|\| "Address not added"\}<\/div>/);
});

test("header: title and subtitle left, the solid Add button right, wrapping under them on a phone; no centre name", () => {
  assert.match(css, /@media\(max-width:719px\)\{\.sch \.pghd\.pgrow\.cchd\{display:flex;flex-wrap:wrap;/);
  for (const s of [contacts, venues]) assert.doesNotMatch(s, /\{centre/);
  assert.match(venues, /fixedCentre districts/);
  assert.match(vform, /<h2>\{form\.id \? "Edit venue" : "Add venue"\}<\/h2>/);
  assert.match(contacts, /<ContactDialog init=\{ed\} centre=""/);
  assert.match(dialog, /centre \|\| "Edit number"/);
});

test("other roles: Settings, Contacts and Venues keep their own lists and still name the centre in the form and dialog", () => {
  const sc = src("app/scheduling/settings/contacts/page.tsx"), sv = src("app/scheduling/settings/venues/page.tsx");
  for (const s of [sc, sv]) assert.doesNotMatch(s, /cccard|cclist|cclink/);
  assert.match(sc, /<ContactDialog init=\{ed\} centre=\{cityName\(ed\.cid\)\}/);
  assert.match(sv, /<VenueForm key=\{form\.id \?\? "new"\} init=\{form\} cities=\{cities\} districts=/);   // no fixedCentre: Centre choice stays
});
