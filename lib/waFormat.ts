/**
 * WhatsApp formatting, as WhatsApp reads it. One pure function for the Messages preview, the request card and the editor's checks.
 * The text is the FILLED message (tag values already in), so a value inside a span, or markers inside a value, behave as on WhatsApp.
 *
 * Spans: *bold*, _italic_, ~strike~, `mono` (nothing inside mono is formatted). A line starting with "> " is a quote.
 * A span opens at a marker that follows the start of the line, a space or punctuation/symbol (an emoji, a quote, a bracket) and is
 * followed by a non-space; it closes at the next same marker that follows a non-space and is not followed by a letter or digit.
 * Letters, digits and combining marks of any script (Malayalam vowel signs and virama included) and ZWJ/ZWNJ are word characters.
 * Spans may nest (bold in italic and the other way round), never cross a line break, and never start or end inside a link or a
 * phone number. A marker without a valid partner stays as it is.
 */

export type WaNode = string | { k: "b" | "i" | "s" | "m"; c: WaNode[] };
export type WaLine = { quote: boolean; nodes: WaNode[] };

const KIND: Record<string, "b" | "i" | "s" | "m"> = { "*": "b", _: "i", "~": "s", "`": "m" };
const WORD = /[\p{L}\p{M}\p{N}\u200C\u200D]/u;
const SPACE = /\s/u;
// links (with or without http) and phone numbers: markers inside them are text
const PROTECT = /(?:https?:\/\/|www\.)[^\s]+|[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+\/[^\s]*|\+?\d[\d\s-]{7,}\d/gu;

function protectedRanges(line: string): boolean[] {
  const p: boolean[] = new Array(line.length).fill(false);
  for (const m of line.matchAll(PROTECT)) {
    let end = m.index! + m[0].length;
    while (end > m.index! && "*_~`.,;:!?)\"'’”".includes(line[end - 1])) end--;   // a marker or full stop right after a link is not part of it
    for (let i = m.index!; i < end; i++) p[i] = true;
  }
  return p;
}

const canOpen = (s: string, i: number) => {
  const prev = s[i - 1], next = s[i + 1];
  return next !== undefined && !SPACE.test(next) && (prev === undefined || SPACE.test(prev) || !WORD.test(prev));
};
const canClose = (s: string, j: number, open: number) => {
  const prev = s[j - 1], next = s[j + 1];
  return j > open + 1 && prev !== undefined && !SPACE.test(prev) && (next === undefined || !WORD.test(next));
};

/** Parse s[from, to) into nodes. `used` collects the marker positions that became formatting. */
function parse(s: string, from: number, to: number, prot: boolean[], used: Set<number>): WaNode[] {
  const out: WaNode[] = [];
  let text = "";
  for (let i = from; i < to; i++) {
    const ch = s[i], k = KIND[ch];
    if (k && !prot[i] && canOpen(s, i)) {
      let j = -1;
      for (let x = i + 1; x < to; x++) if (s[x] === ch && !prot[x] && canClose(s, x, i)) { j = x; break; }
      if (j > 0) {
        if (text) { out.push(text); text = ""; }
        used.add(i); used.add(j);
        out.push({ k, c: k === "m" ? [s.slice(i + 1, j)] : parse(s, i + 1, j, prot, used) });
        i = j;
        continue;
      }
    }
    text += ch;
  }
  if (text) out.push(text);
  return out;
}

export function waLine(line: string): WaLine & { used: Set<number>; offset: number } {
  const quote = line.startsWith("> ");
  const s = quote ? line.slice(2) : line;
  const used = new Set<number>();
  return { quote, nodes: parse(s, 0, s.length, protectedRanges(s), used), used, offset: quote ? 2 : 0 };
}

/** The whole message, line by line. */
export const waFormat = (text: string): WaLine[] => (text ?? "").replace(/\r\n/g, "\n").split("\n").map((l) => { const { quote, nodes } = waLine(l); return { quote, nodes }; });

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const TAG = { b: "b", i: "i", s: "s", m: "code" } as const;
const html = (n: WaNode[]): string => n.map((x) => (typeof x === "string" ? esc(x) : `<${TAG[x.k]}>${html(x.c)}</${TAG[x.k]}>`)).join("");
/** The formatted message as HTML (escaped), for tests and anywhere a string is needed. */
export const waHtml = (text: string) => waFormat(text).map((l) => (l.quote ? `<blockquote>${html(l.nodes)}</blockquote>` : html(l.nodes))).join("\n");

/** Markers that WhatsApp will NOT turn into formatting, for the editor's checks line. Tag tokens ({...}) count as text. */
export function markerWarnings(body: string): string[] {
  const out: string[] = [];
  (body ?? "").replace(/\r\n/g, "\n").split("\n").forEach((raw, n) => {
    const line = raw.replace(/\{[a-z_]+(?::[^{}?]*)?\??\}/g, (m) => "x".repeat(m.length));   // a tag is a value, never a marker
    const { used, offset } = waLine(line);
    const s = line.slice(offset), prot = protectedRanges(s);
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (!KIND[ch] || prot[i] || used.has(i)) continue;
      const word = raw.slice(offset + i + 1).trim().split(/\s+/)[0]?.slice(0, 24) ?? "";
      const why = SPACE.test(s[i + 1] ?? " ") && s.indexOf(ch, i + 1) > 0 ? "has a space right after it" : "has no closing partner";
      out.push(`Line ${n + 1}: the ${ch}${word ? ` before “${word}”` : ""} ${why}, so WhatsApp shows it as it is`);
    }
  });
  return out;
}
