// The centre coordinator's centre picker: one centre at a time (no "All"), in the menu bar, kept in ?centre=<id> and this browser.
// The pure rule is tested directly; the wiring is checked in the source, as the other tests here do. The behaviour in a browser
// (switching, reload, deep links, 360px) was checked by hand with a fake session; see the commit message.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { centreInitial, ownsCentre, pickCentre } from "../lib/scheduling.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const choice = src("app/scheduling/CentreChoice.tsx");
const layout = src("app/scheduling/layout.tsx");
const list = src("app/scheduling/CentreRequests.tsx");
const venues = src("app/scheduling/venues/page.tsx");
const contacts = src("app/scheduling/contacts/page.tsx");
const form = src("app/scheduling/RequestForm.tsx");
const custom = src("app/scheduling/CustomCreativeForm.tsx");
const css = src("app/scheduling/scheduling.css");
const MINE = [{ id: "c2", name: "Thrissur", slug: "thrissur" }, { id: "c1", name: "Kollam", slug: "kollam" }];

test("a person with one centre sees a plain label: no chevron, no popover, no combobox", () => {
  assert.match(choice, /if \(mine\.length < 2\) return <span className=\{`ccp one \$\{className\}`\} aria-label=\{`Centre: \$\{cur\.name\}`\}>\{badge\}<span className="ccpn">\{cur\.name\}<\/span><\/span>;/);
  const one = choice.slice(choice.indexOf("if (mine.length < 2)"), choice.indexOf("const key = (e"));
  assert.doesNotMatch(one, /listbox|combobox|"down"/);
});

test("the choice: the address, then this browser, else the first centre by name; never another person's centre", () => {
  assert.equal(pickCentre(["c2"], MINE), "c2");
  assert.equal(pickCentre([null, "kollam"], MINE), "c1");
  assert.equal(pickCentre(["not-mine", ""], MINE), "c1");            // Kollam before Thrissur, whatever the order given
  assert.equal(pickCentre([], MINE), "c1");
  assert.equal(ownsCentre("c2", MINE), true);
  assert.equal(ownsCentre("c9", MINE), false);
  assert.equal(ownsCentre(null, MINE), false);
  assert.equal(centreInitial(" thrissur"), "T");
  // Switching writes the address (no new history entry, no reload) and this browser; nothing on the server.
  assert.match(choice, /window\.history\.replaceState\(window\.history\.state, "", u\.pathname \+ u\.search \+ u\.hash\)/);
  assert.match(choice, /writeUrl\(id\); writeStored\(id\); setSelState\(id\);/);
  assert.doesNotMatch(choice, /\.update\(|\.insert\(|\.rpc\(|location\.reload|location\.href =/);
  assert.match(choice, /if \(!mine\.some\(\(m\) => m\.id === id\)\) return;/);   // setSel never takes a centre that is not theirs
});

test("in the menu bar before New request, and in the brand row on a phone", () => {
  assert.match(layout, /\{centreOnly && <CentrePicker className="ccp-m" \/>\}/);
  assert.match(layout, /\{centreOnly && <CentrePicker className="ccp-d" \/>\}\s*\{newReq && \(centreOnly/);
  assert.doesNotMatch(layout, /CentreChips/);
  assert.match(css, /\.sch \.ccp-m\{display:none\}/);
  assert.match(css, /@media\(max-width:719px\)\{\s*\.sch\.cco \.tools \.ccp-d,\.sch\.cco \.tools button\.ccp-d\{display:none\}/);
  assert.match(css, /\.sch\.cco \.bar>\.inr\{min-width:0;flex-wrap:nowrap\}/);            // the brand row stays one row
  assert.match(css, /\.sch \.ccpl\{position:fixed;[^}]*max-width:min\(320px,calc\(100vw - 16px\)\)/);  // the popover fits a 360px screen
  assert.match(choice, /Math\.min\(window\.innerWidth - r\.right, window\.innerWidth - 228\)/);
  assert.match(css, /\.sch \.ccpl\{[^}]*border-radius:14px/);
});

test("keyboard and screen readers: combobox and listbox, Enter or Space opens, arrows move, Esc closes and focus stays on the pill", () => {
  assert.match(choice, /role="combobox" aria-haspopup="listbox" aria-expanded=\{open\} aria-controls=/);
  assert.match(choice, /aria-activedescendant=\{open \? `\$\{uid\}-o\$\{act\}` : undefined\}/);
  assert.match(choice, /role="listbox"/);
  assert.match(choice, /role="option" aria-selected=\{m\.id === sel\}/);
  assert.match(choice, /\["Enter", " ", "ArrowDown", "ArrowUp"\]\.includes\(e\.key\)\) \{ e\.preventDefault\(\); show\(\); \}/);
  assert.match(choice, /e\.key === "ArrowDown"\) \{ e\.preventDefault\(\); setAct\(\(a\) => \(a \+ 1\) % n\); \}/);
  assert.match(choice, /e\.key === "Escape"\) \{ e\.preventDefault\(\); e\.stopPropagation\(\); close\(\); \}/);
  assert.match(choice, /const close = useCallback\(\(\) => \{ setOpen\(false\); btn\.current\?\.focus\(\); \}, \[\]\);/);
  assert.match(css, /\.sch \.ccp:focus-visible\{outline:2px solid #fff;outline-offset:2px\}/);
});

test("switching reads only the new centre, one query per list, and never shows the last centre's rows meanwhile", () => {
  assert.match(list, /const \{ mine, sel: cid, setSel: setCentre, ready \} = useCentreChoice\(\);/);
  assert.match(list, /const k = \(c: string\) => `\$\{who\}\|\$\{view\}\|\$\{c\}`;/);
  for (const s of [venues, contacts]) {
    assert.match(s, /const key = `\$\{me\?\.email \?\? ""\}\|\$\{sel\}`;/);
    assert.match(s, /if \(cur\.current === key\)/);      // a late answer for the last centre is not shown
  }
  assert.match(venues, /setRows\(null\);   \/\/ never show the last centre's venues/);
  assert.match(contacts, /setData\(null\);   \/\/ never show the last centre's numbers/);
  assert.match(custom, /if \(reqCentre\) q = q\.eq\("city_id", reqCentre\);/);
});

test("deep links: another of their centres switches the picker; anything else is Not available", () => {
  assert.match(list, /if \(!r \|\| !ownsCentre\(r\.city_id, mine\)\) \{ setGone\(true\); return; \}/);
  assert.match(list, /if \(r\.city_id !== cid\) setCentre\(r\.city_id\);/);
  assert.match(list, /<NotAvailable what="request"/);
  assert.match(venues, /if \(!v \|\| !ownsCentre\(v\.city_id, mine\)\) \{ setGone\(true\); return; \}/);
  assert.match(venues, /if \(v\.city_id !== sel\) setSel\(v\.city_id\);/);
  assert.match(venues, /<NotAvailable what="venue"/);
});

test("forms are for the chosen centre; the toggle and menu use the soft tint; New request stays the one solid button", () => {
  assert.match(form, /const c = chosen\?\.default_city_id \|\| pickedCentre;/);
  assert.match(custom, /\{!forId && !cco && myCities\.length !== 1 && \(/);
  assert.match(css, /\.sch \.ccvt button\.on\{background:#fff;color:var\(--ac\);font-weight:500;/);
  assert.match(css, /\.sch \.ccpl li\.on\{background:color-mix\(in srgb,var\(--ac\) 12%,var\(--card\)\);color:var\(--ac\)/);
  assert.match(css, /\.sch\.cco \.tools button\.on\{background:rgba\(110,168,255,\.18\);color:#9CC3FF;font-weight:500;border:0\}/);
  assert.match(css, /\.sch\.cco \.tools button\.tcta,\.sch\.cco \.tools button\.tcta\.on\{background:#fff/);
  const block = css.slice(css.indexOf("/* ==== Centre coordinator"));
  assert.doesNotMatch(block, /background:var\(--ink\)/);   // no solid dark selected state left for this role
});

test("the pages ask only for columns that exist: venues and requests as before, contacts through CONTACT_COLS (sql/178)", () => {
  assert.match(venues, /const VENUE_COLS = "id, city_id, name, address, pincode, name_ml, address_ml, google_maps_url";/);
  assert.match(choice, /from\("cities"\)\.select\("id, name, slug"\)/);
  assert.match(contacts, /\.select\(`\$\{CONTACT_COLS\}, whatsapp`\)/);   // contacts.whatsapp is a real column
});
