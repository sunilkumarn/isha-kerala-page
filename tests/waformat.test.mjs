// WhatsApp formatting (lib/waFormat): the one formatter of the Messages preview and the request card.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { markerWarnings, waHtml } from "../lib/waFormat.ts";
import { SAMPLE, fillMessage } from "../lib/messageTags.ts";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const SENTENCE = "സദ്ഗുരു രൂപകൽപ്പന ചെയ്ത ഇന്നർ എഞ്ചിനീയറിംഗ് പ്രോഗ്രാം ഇതാ നിങ്ങളുടെ അടുത്ത്.";
// the reported line: an italic paragraph with a bold span in the middle (quotes right inside it) and a tag after it
const REPRO = `_${SENTENCE} *' 7 ദിന ഇന്നർ എഞ്ചിനീയറിംഗ് ' പ്രോഗ്രാം* ഉടൻ {centre_name} നടക്കുന്നു 🙏 ._`;

test("the reported line: bold inside italic renders, with the tag value filled first", () => {
  const filled = fillMessage(REPRO, SAMPLE, "Malayalam").text;
  assert.equal(waHtml(filled), `<i>${SENTENCE} <b>' 7 ദിന ഇന്നർ എഞ്ചിനീയറിംഗ് ' പ്രോഗ്രാം</b> ഉടൻ തൃശ്ശൂർ നടക്കുന്നു 🙏 .</i>`);
  assert.deepEqual(markerWarnings(REPRO), []);
});

test("nesting both ways, several spans on a line, strike and mono", () => {
  assert.equal(waHtml("_a *b* c_"), "<i>a <b>b</b> c</i>");
  assert.equal(waHtml("*a _b_ c*"), "<b>a <i>b</i> c</b>");
  assert.equal(waHtml("*one* and _two_ and ~three~ and `four *x*`"), "<b>one</b> and <i>two</i> and <s>three</s> and <code>four *x*</code>");
});

test("Malayalam and emoji next to markers; curly and straight quotes inside", () => {
  assert.equal(waHtml("🌿*ഇന്നർ എഞ്ചിനീയറിംഗ്*🌿"), "🌿<b>ഇന്നർ എഞ്ചിനീയറിംഗ്</b>🌿");    // bold right after an emoji
  assert.equal(waHtml("*ബാച്ച്* തുടങ്ങി"), "<b>ബാച്ച്</b> തുടങ്ങി");                         // ends on a virama
  assert.equal(waHtml("*പ്രോഗ്രാം*"), "<b>പ്രോഗ്രാം</b>");                                   // ends on a vowel sign (anusvara)
  assert.equal(waHtml("ഇന്നർ*എഞ്ചിനീയറിംഗ്*"), "ഇന്നർ*എഞ്ചിനീയറിംഗ്*");                      // a Malayalam letter before the marker: no span
  assert.equal(waHtml("*‘ഏഴ് ദിവസം’*"), "<b>‘ഏഴ് ദിവസം’</b>");
  assert.equal(waHtml("*\"7 days\"*"), "<b>&quot;7 days&quot;</b>".replace(/&quot;/g, '"'));
});

test("what stays literal: spaces inside, an unmatched marker, markers in links and phone numbers", () => {
  assert.equal(waHtml("* not bold *"), "* not bold *");
  assert.equal(waHtml("a * b"), "a * b");
  assert.equal(waHtml("*open but never closed"), "*open but never closed");
  assert.equal(waHtml("https://maps.app.goo.gl/a_b_c and isha.co/kochi_ie_7"), "https://maps.app.goo.gl/a_b_c and isha.co/kochi_ie_7");
  assert.equal(waHtml("*isha.co/thrissur*"), "<b>isha.co/thrissur</b>");                            // a span around a link still works
  assert.equal(waHtml("Call 95393_08711"), "Call 95393_08711");
  assert.equal(waHtml("snake_case_word"), "snake_case_word");
});

test("a span with a tag inside, spans never cross lines, a quote line with bold", () => {
  assert.equal(waHtml(fillMessage("*{centre_name} ബാച്ച്*", SAMPLE, "Malayalam").text), "<b>തൃശ്ശൂർ ബാച്ച്</b>");
  assert.equal(waHtml("*one\ntwo*"), "*one\ntwo*");
  assert.equal(waHtml("> *ഏഴ്* ചുവടുകൾ"), "<blockquote><b>ഏഴ്</b> ചുവടുകൾ</blockquote>");
  assert.equal(waHtml("<script>"), "&lt;script&gt;");                                             // escaped only when drawn
});

test("the checks line names markers WhatsApp will not format; tags never count as markers", () => {
  assert.deepEqual(markerWarnings("{centre_name} *bold* {map}"), []);
  assert.match(markerWarnings("Line one\n*bold without end")[0], /^Line 2: the \* before “bold” has no closing partner/);
  assert.match(markerWarnings("* spaced *")[0], /has a space right after it/);
  assert.deepEqual(markerWarnings("https://x.co/a_b"), []);
});

test("one code path: the preview and the request card draw with WaText (lib/waFormat); Copy copies the plain text", () => {
  const wa = src("app/scheduling/settings/templates/WaPreview.tsx"), card = src("app/scheduling/AnnouncementCard.tsx"), wt = src("app/scheduling/WaText.tsx");
  assert.match(wa, /<WaText text=\{text\} gaps=\{gaps\} \/>/);
  assert.match(card, /<WaText text=\{got\.text\} \/>/);
  assert.match(card, /navigator\.clipboard\.writeText\(t\)/);
  assert.match(wt, /import \{ waFormat, type WaNode \} from "@\/lib\/waFormat";/);
  assert.doesNotMatch(wa + card, /matchAll\(\/\\\*/);   // no second formatter
  assert.match(src("app/scheduling/settings/templates/page.tsx"), /markerWarnings\(body\)/);
});
