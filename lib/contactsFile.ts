// Reads a contacts file in the browser (Excel .xlsx, CSV or text, .vcf) into the lines the contacts box takes: "Name, phone". Nothing is sent
// anywhere. No imports, so the tests run it as it is; the caller passes what counts as a phone number (normalisePhone).

type IsPhone = (v: string) => unknown;
export const CONTACTS_ACCEPT = ".xlsx,.csv,.tsv,.txt,.vcf,text/csv,text/plain,text/vcard,text/x-vcard,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MAX_BYTES = 10 * 1024 * 1024;

/** The file as lines for the box. Throws an Error with words for the person when it cannot be read. */
export async function readContactsFile(bytes: Uint8Array, isPhone: IsPhone): Promise<string[]> {
  if (!bytes.length) throw new Error("This file is empty.");
  if (bytes.length > MAX_BYTES) throw new Error("This file is too large. Use one under 10 MB.");
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error("This Excel file is an old one (.xls) or has a password. Save it as .xlsx or CSV and choose it again.");
  let lines: string[];
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    let sheets: string[][][];
    try { sheets = await readXlsx(bytes); } catch { throw new Error("This file could not be read. Save it as .xlsx or CSV and choose it again."); }
    lines = linesOf(sheets.find((rows) => rows.some((r) => r.some((c) => firstPhone(c, isPhone)))) ?? sheets[0] ?? [], isPhone);
  } else {
    const text = decodeText(bytes);
    if (text.includes("\u0000")) throw new Error("This kind of file cannot be read. Use Excel (.xlsx), CSV or .vcf.");
    lines = /^\s*BEGIN:VCARD/im.test(text) ? pairs(readVcf(text, isPhone)) : linesOf(readCsv(text), isPhone);
  }
  if (!lines.length) throw new Error("No names and phone numbers were found in this file.");
  return lines;
}

/** UTF-8, or UTF-16 when the file says so (Excel's "Unicode text"); older files that are neither are read as Windows text. */
export function decodeText(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return new TextDecoder("windows-1252").decode(b); }
}

/** Rows and cells of a CSV: quoted cells may hold the separator, quotes and line breaks. The separator is the one the first lines use most. */
export function readCsv(text: string): string[][] {
  const head = text.split(/\r\n|\r|\n/).slice(0, 10).join("\n").replace(/"[^"]*"/g, "");
  const sep = [",", "\t", ";"].map((s) => ({ s, n: head.split(s).length })).sort((a, b) => b.n - a.n)[0].s;
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"' && !cell.trim()) { cell = ""; quoted = true; }
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  row.push(cell); rows.push(row);
  return rows;
}

const firstPhone = (v: string, isPhone: IsPhone) => [v, ...v.split(/[,/;\n]|:::/)].map((x) => x.trim()).find((x) => x && !/\p{L}/u.test(x) && isPhone(x)) ?? "";
type Pair = { name: string; phone: string };
const pairs = (xs: Pair[]) => xs.map((x) => ({ name: x.name.replace(/[,;"\s]+/g, " ").trim(), phone: x.phone.replace(/[,;"\s]+/g, " ").trim() })).filter((x) => x.name || x.phone).map((x) => `${x.name}, ${x.phone}`);

const norm = (h: string) => h.toLowerCase().replace(/[_\-–.:*]+/g, " ").replace(/\s+/g, " ").trim();
const isPhoneHead = (h: string) => /phone|mobile|\bmob\b|whats ?app|\bcell\b|^tel\b|contact (no|num)|^contact$|^number$|ഫോൺ|മൊബൈൽ/.test(h) && !/\b(label|type|code|country|emergency)\b/.test(h);
const isFirst = (h: string) => /^(first|given) ?name/.test(h), isMiddle = (h: string) => /^(middle|additional) ?name/.test(h), isLast = (h: string) => /^(last|family|sur) ?name/.test(h);
const isNameHead = (h: string) => /name\b|പേര്/.test(h) && !isFirst(h) && !isMiddle(h) && !isLast(h)
  && !/phonetic|yomi|nick|user ?name|file|cent(re|er)|program|organi[sz]ation|company|father|mother|spouse|guardian|emergency|group|city|district|place|bank|account|refer/.test(h);

/** The name and phone of each row. With a heading row the columns are taken by their headings (a full name, else first and last name; the first
 *  phone column with a usable number). Without one: the column with the most phone numbers, and the one with the most words that are not emails. */
export function linesOf(rows: string[][], isPhone: IsPhone): string[] {
  const cells = rows.map((r) => r.map((c) => c.replace(/^\uFEFF/, "").trim()));
  const at = cells.slice(0, 10).findIndex((r) => { const h = r.map(norm); return h.some(isPhoneHead) && h.some((x) => isNameHead(x) || isFirst(x) || isLast(x)) && !r.some((c) => firstPhone(c, isPhone)); });
  let names: number[], phones: number[];
  const body = cells.slice(at + 1);
  if (at >= 0) {
    const h = cells[at].map(norm), cols = (f: (x: string) => boolean) => h.flatMap((x, i) => (f(x) ? [i] : []));
    const full = cols(isNameHead).find((i) => body.some((r) => r[i]));
    names = full !== undefined ? [full] : [isFirst, isMiddle, isLast].flatMap((f) => cols(f).slice(0, 1));
    phones = cols(isPhoneHead);
  } else {
    const width = body.reduce((m, r) => Math.max(m, r.length), 0);
    const most = (f: (c: string) => boolean, not = -1) => { let best = -1, n = 0; for (let i = 0; i < width; i++) { const k = i === not ? 0 : body.filter((r) => f(r[i] ?? "")).length; if (k > n) { n = k; best = i; } } return best; };
    const p = most((c) => !!firstPhone(c, isPhone));
    if (p < 0) return [];
    const n = most((c) => /\p{L}/u.test(c) && !c.includes("@"), p);
    names = n < 0 ? [] : [n]; phones = [p];
  }
  return pairs(body.map((r) => {
    const got = phones.map((i) => r[i] ?? "").filter(Boolean);
    return { name: names.map((i) => r[i] ?? "").filter(Boolean).join(" "), phone: got.map((c) => firstPhone(c, isPhone)).find(Boolean) ?? got.find((c) => /\d/.test(c)) ?? "" };
  }));
}

/** The people in a .vcf: the shown name (FN, else the parts of N) and the first usable number. */
export function readVcf(text: string, isPhone: IsPhone): Pair[] {
  const lines = text.replace(/=\r?\n/g, "").replace(/\r\n|\r|\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const out: Pair[] = [];
  let fn = "", n = "", tel: string[] = [];
  const plain = (v: string) => v.replace(/\\n/gi, " ").replace(/\\([\\,;:])/g, "$1").trim();
  for (const l of lines) {
    const i = l.indexOf(":"), head = l.slice(0, i).toUpperCase(), key = head.split(";")[0].replace(/^.*\./, "");
    let v = l.slice(i + 1);
    if (head.includes("QUOTED-PRINTABLE")) v = quoted(v);
    if (key === "BEGIN") { fn = ""; n = ""; tel = []; }
    else if (key === "FN") fn = plain(v);
    else if (key === "N") { const p = v.split(/(?<!\\);/).map(plain); n = [p[3], p[1], p[2], p[0], p[4]].filter(Boolean).join(" "); }
    else if (key === "TEL") tel.push(plain(v).replace(/^tel:/i, ""));
    else if (key === "END" && (fn || n || tel.length)) out.push({ name: fn || n, phone: tel.map((t) => firstPhone(t, isPhone)).find(Boolean) ?? tel[0] ?? "" });
  }
  return out;
}
function quoted(v: string): string {
  const b: number[] = [];
  for (let i = 0; i < v.length; i++) { const h = v[i] === "=" ? /^[0-9A-F]{2}/i.exec(v.slice(i + 1)) : null; if (h) { b.push(parseInt(h[0], 16)); i += 2; } else b.push(...new TextEncoder().encode(v[i])); }
  return new TextDecoder().decode(new Uint8Array(b));
}

// ---------- Excel (.xlsx): a zip of XML files, unpacked by the browser itself ----------

async function unzip(b: Uint8Array): Promise<(name: string) => Promise<string>> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), files = new Map<string, { at: number; size: number; method: number }>();
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("not a zip");
  for (let i = 0, p = v.getUint32(e + 16, true); i < v.getUint16(e + 10, true); i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("bad zip");
    const nl = v.getUint16(p + 28, true);
    files.set(new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl)), { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) });
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return async (name) => {
    const f = files.get(name);
    if (!f) return "";
    const from = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), raw = b.slice(from, from + f.size);
    if (f.method === 0) return new TextDecoder().decode(raw);
    return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
  };
}
const attr = (tag: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
const unxml = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (_, x, d, n) => (x ? String.fromCodePoint(parseInt(x, 16)) : d ? String.fromCodePoint(+d) : { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[String(n).toLowerCase()]!));
const texts = (s: string) => Array.from(s.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "").matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g), (m) => unxml(m[1])).join("");

/** Every sheet's cells as text, in the workbook's order, hidden sheets last. A number is written out in full, never as 9.8E+9. */
export async function readXlsx(b: Uint8Array): Promise<string[][][]> {
  const file = await unzip(b), book = await file("xl/workbook.xml"), rels = await file("xl/_rels/workbook.xml.rels");
  const target = new Map(Array.from(rels.matchAll(/<(?:\w+:)?Relationship\b([^>]*)>/g), (m) => [attr(m[1], "Id"), attr(m[1], "Target")]));
  const list = Array.from(book.matchAll(/<(?:\w+:)?sheet\b([^>]*)>/g), (m) => ({ id: attr(m[1], "r:id"), hidden: /hidden/i.test(attr(m[1], "state")) })).sort((x, y) => Number(x.hidden) - Number(y.hidden));
  const shared = Array.from((await file("xl/sharedStrings.xml")).matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g), (m) => texts(m[1] ?? ""));
  const out: string[][][] = [];
  for (const s of list) {
    const t = target.get(s.id) ?? "", xml = await file(t.startsWith("/") ? t.slice(1) : `xl/${t}`);
    out.push(Array.from(xml.matchAll(/<(?:\w+:)?row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g), (r) => {
      const row: string[] = [];
      for (const c of (r[1] ?? "").matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const ref = /^[A-Z]+/.exec(attr(c[1], "r"))?.[0], i = ref ? Array.from(ref).reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0) - 1 : row.length;
        const type = attr(c[1], "t"), body = c[2] ?? "", val = unxml(/<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body)?.[1] ?? "");
        row[i] = type === "s" ? shared[+val] ?? "" : type === "inlineStr" ? texts(body) : (!type || type === "n") && val && Number.isInteger(+val) ? String(+val) : val;
      }
      return Array.from(row, (x) => x ?? "");
    }));
  }
  if (!out.length) throw new Error("no sheets");
  return out;
}
