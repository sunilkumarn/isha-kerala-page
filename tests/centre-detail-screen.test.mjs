// Centre coordinator, phone: an open request is its own screen in place of the list (not a layer over it).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const list = readFileSync(new URL("../app/scheduling/CentreRequests.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../app/scheduling/scheduling.css", import.meta.url), "utf8");
const phoneBlock = css.slice(css.indexOf("/* Phone: an open request is its own screen"));
const block = phoneBlock.slice(0, phoneBlock.indexOf("\n}\n") + 3);

test("the screen is drawn at the page root, outside the list (a size container), only on phones", () => {
  assert.match(list, /import \{ createPortal \} from "react-dom";/);
  assert.match(list, /setPhone\(window\.matchMedia\("\(max-width:719px\)"\)\.matches\)/);
  assert.match(list, /const screen = phone && !!selRow;/);
  assert.match(list, /createPortal\(\s*<div className="ccds" role="dialog" aria-modal="true"/);
  assert.match(list, /document\.querySelector\("\.sch"\) as HTMLElement\)/);
  // in the list, no row turns into the fixed layer on a phone; the detail is not rendered inside the list there
  assert.match(list, /sel=\{!phone && sel1 === r\.id\} open=\{!phone && sel1 === r\.id\}/);
  assert.match(list, /\{!wide && !phone && sel1 === r\.id && <RequestPanel/);
  // the screen's header is the row header: back arrow and the program as the title
  assert.match(list, /<RowCard r=\{selRow\} staff=\{false\} sel open onPick=\{closeScreen\}>/);
  // other roles' shared phone hook is untouched; this page no longer uses it
  assert.doesNotMatch(list, /useDetailScreen/);
});

test("solid page background, fixed under the top bar, own scroll, safe area; list hidden behind; bar and picker above", () => {
  assert.match(block, /@media\(max-width:719px\)\{/);
  assert.match(block, /\.sch\.cco \.ccds\{position:fixed;left:0;right:0;top:var\(--barh,0px\);bottom:0;z-index:20;background:var\(--bg\);overflow-y:auto;[^}]*padding-bottom:env\(safe-area-inset-bottom,0px\)\}/);
  assert.match(block, /\.sch\.cco \.ccds \.rqlist\{container-type:normal/);
  assert.match(block, /\.sch\.cco \.ccds \.rql \.rq\.cmp\.sel\{position:static!important/);
  assert.match(block, /\.sch\.cco\.ccdo>\.w\{visibility:hidden\}/);
  assert.match(block, /\.sch\.cco\.ccdo \.bar\{z-index:30\}/);
  assert.match(block, /\.sch\.cco \.ccds \.rq\.cmp\.sel>\.rq\.pdp\{padding:0 12px 24px!important\}/);
  assert.doesNotMatch(block, /\.ccds\{[^}]*background:(rgba|transparent)/);
  // the page background variable is opaque in both themes
  assert.match(css, /\.sch\{--bg:#F2F5FA;/);
  assert.match(css, /prefers-color-scheme:dark\)\{\.sch\{--bg:#08111F;/);
});

test("its own address: ?open=<id> as a history step; Back and the arrow return; reload keeps it open; page locked and scroll put back", () => {
  assert.match(list, /window\.history\.pushState\(null, "", addr\(id\)\); pushed\.current = true;/);
  assert.match(list, /if \(pushed\.current\) \{ pushed\.current = false; window\.history\.back\(\); return; \}/);
  assert.match(list, /window\.history\.replaceState\(null, "", addr\(""\)\)/);
  // Back (browser or arrow) takes ?open off the address and the screen closes
  assert.match(list, /if \(!phone \|\| openId \|\| !sel1\) return;\s*pushed\.current = false;[^\n]*\n\s*setSel1\(""\);/);
  // a reload with ?open=<id> opens it through the existing ?open lookup
  assert.match(list, /const openId = sp\.get\("open"\);/);
  assert.match(list, /listY\.current = window\.scrollY;/);
  assert.match(list, /window\.scrollTo\(\{ top: 0, behavior: "instant" \}\);/);
  assert.match(list, /root\?\.classList\.add\("ccdo"\); html\.style\.overflow = "hidden"; body\.style\.overflow = "hidden";/);
  assert.match(list, /requestAnimationFrame\(\(\) => window\.scrollTo\(\{ top: y, behavior: "instant" \}\)\)/);
  // the Upcoming/Past choice lives in ?view, which addr() keeps
  assert.match(list, /const u = new URL\(window\.location\.href\);\s*if \(id\) u\.searchParams\.set\("open", id\); else u\.searchParams\.delete\("open"\);/);
});

test("desktop keeps list and detail side by side", () => {
  assert.match(list, /\{wide && all\.length > 0 && \(\s*<div id="dtl"/);
  assert.match(list, /setWide\(window\.innerWidth >= 1024\)/);
});
