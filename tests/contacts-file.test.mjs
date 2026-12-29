// The contacts file on Mandala Home (lib/contactsFile.ts): Excel, CSV and .vcf read in the browser into the lines of the contacts box.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { linesOf, readContactsFile } from "../lib/contactsFile.ts";
import { buildVcf, contactPhone, parseContacts } from "../lib/waGroups.ts";

const enc = (s) => new TextEncoder().encode(s);
const read = (x) => readContactsFile(typeof x === "string" ? enc(x) : x, contactPhone);
/** A small .xlsx, packed as Excel does (deflate). */
function xlsx(files) {
  const parts = [], dir = []; let at = 0;
  for (const [name, xml] of Object.entries(files)) {
    const n = Buffer.from(name), raw = Buffer.from(xml), z = deflateRawSync(raw), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, z); dir.push(c, n); at += 30 + n.length + z.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(dir.length / 2, 10); e.writeUInt32LE(d.length, 12); e.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, d, e]));
}
const book = (sheets, shared = []) => xlsx({
  "xl/workbook.xml": `<workbook><sheets>${sheets.map((s, i) => `<sheet name="S${i}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ""} r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<Relationships>${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`,
  "xl/sharedStrings.xml": `<sst>${shared.map((t) => `<si><t>${t}</t></si>`).join("")}</sst>`,
  ...Object.fromEntries(sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, `<worksheet><cols><col min="1" max="2"/></cols><sheetData>${s.xml}</sheetData></worksheet>`])),
});

test("CSV: columns by their headings, other columns left out, quoted names with a comma, several numbers in one cell", async () => {
  assert.deepEqual(await read('\uFEFFSl No,Participant Name,Email,Centre Name,Mobile Number,City\r\n1,"Devi, R",d@x.in,Kollam,98765 43210,Kollam\r\n2,Anu,a@x.in,Kochi,9876543211 / 9876543212,Kochi\r\n\r\n'), ["Devi R, 98765 43210", "Anu, 9876543211"]);
});
test("Google Contacts CSV: first, middle and last name, the first usable phone, labels are not phones", async () => {
  const h = "First Name,Middle Name,Last Name,Phonetic First Name,Nickname,Organization Name,E-mail 1 - Value,Phone 1 - Label,Phone 1 - Value,Phone 2 - Label,Phone 2 - Value";
  assert.deepEqual(await read(`${h}\nAnu,,Nair,,An,Isha,a@x.in,Work,0471 2345678,Mobile,+91 98765 43210 ::: 9876543219\nBinu,K,Jr,,,,,Mobile,9876543211,,\n`), ["Anu Nair, +91 98765 43210", "Binu K Jr, 9876543211"]);
});
test("no heading, tabs or semicolons, UTF-16, Malayalam", async () => {
  assert.deepEqual(await read("1;Anu;a@x.in;9876543210\n2;Binu;b@x.in;9876543211"), ["Anu, 9876543210", "Binu, 9876543211"]);
  const u = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("പേര്\tഫോൺ\nഅനു\t9876543210", "utf16le")]);
  assert.deepEqual(await read(new Uint8Array(u)), ["അനു, 9876543210"]);
});
test("a row with no usable number stays, so it is listed under to fix; a cut-off Excel number is never guessed", async () => {
  const text = (await read("Name,Phone\nAnu,9876543210\nBinu,12345\nChitra,\nDevi,9.19877E+11")).join("\n"), r = parseContacts(text);
  assert.deepEqual(r.ok, [{ name: "Anu", phone: "+919876543210" }]);
  assert.deepEqual(r.fix.map((x) => x.line), [2, 3, 4]);
});
test(".vcf: folded lines, N without FN, several numbers, quoted-printable; the app's own file comes back the same", async () => {
  assert.deepEqual(await read("BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Anu \r\n Nair\r\nitem1.TEL;TYPE=WORK:0471 2345678\r\nTEL;TYPE=CELL:+91 98765-43210\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:2.1\r\nN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:;=E0=B4=85=E0=B4=A8=E0=B5=81;;;\r\nTEL;CELL:9876543211\r\nEND:VCARD\r\n"), ["Anu Nair, +91 98765-43210", "അനു, 9876543211"]);
  assert.deepEqual(await read(buildVcf([{ name: "Binu; K, Jr", phone: "+919876543211" }], "Kollam")), ["Kollam Binu K Jr, +919876543211"]);
});
test("Excel: shared, inline and number cells, gaps, a title above the headings, the sheet that has the numbers", async () => {
  const xml = '<row r="1"><c r="A1" t="inlineStr"><is><t>List &amp; more</t></is></c></row><row r="2"><c r="A2" s="1"/><c r="B2" t="s"><v>0</v></c><c r="D2" t="s"><v>1</v></c></row><row r="3"><c r="B3" t="s"><v>2</v></c><c r="D3"><v>9.876543210E9</v></c></row><row r="4"/><row r="5"><c r="B5" t="inlineStr"><is><r><t>Bi</t></r><r><t xml:space="preserve">nu </t></r></is></c><c r="D5"><v>919876543211</v></c></row>';
  const shared = ["Name", "WhatsApp No", "Anu &#38; Co"];
  assert.deepEqual(await read(book([{ xml: '<row r="1"><c r="A1" t="inlineStr"><is><t>Notes</t></is></c></row>' }, { xml }], shared)), ["Anu & Co, 9876543210", "Binu, 919876543211"]);
});
test("files that cannot be used say why", async () => {
  await assert.rejects(read(""), /empty/);
  await assert.rejects(read(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])), /Save it as \.xlsx or CSV/);
  await assert.rejects(read(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0])), /could not be read/);
  await assert.rejects(read(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0, 1])), /cannot be read/);
  await assert.rejects(read("Hello\nthere"), /No names and phone numbers/);
  assert.deepEqual(linesOf([], contactPhone), []);
});
test("the page: an option beside the box, read on the device, with Undo", () => {
  const m = readFileSync(new URL("../app/scheduling/mandala/Message.tsx", import.meta.url), "utf8");
  for (const x of ["Upload a contacts file</button>", 'type="file"', "readContactsFile(", ">Undo</button>", "The file stays on this device."]) assert.ok(m.includes(x), x);
  assert.doesNotMatch(m + readFileSync(new URL("../lib/contactsFile.ts", import.meta.url), "utf8"), /supabase|fetch\(/);
});
test("numbers from other countries: with + and the country code, or a plain US or Canada one; a mistyped Indian number is not taken as foreign", async () => {
  const ok = { "1 2502642198": "+12502642198", "+1 (650) 253-0000": "+16502530000", "+971 50 123 4567": "+971501234567", "00447911123456": "+447911123456", "+65 9123 4567": "+6591234567", "+91 98765 43210": "+919876543210", "098765 43210": "+919876543210", "6591234567": "+916591234567" };
  for (const [v, want] of Object.entries(ok)) assert.equal(contactPhone(v), want, v);
  for (const v of ["1 9876543210", "98765432100", "987654321", "+91 98765 4321", "971501234567", "12345", "+1234", ""]) assert.equal(contactPhone(v), null, v);
  assert.deepEqual(await read("Name,Phone\nMannju,1 2502642198"), ["Mannju, 1 2502642198"]);
  assert.deepEqual(parseContacts("Mannju Nnish, 1 2502642198").ok, [{ name: "Mannju Nnish", phone: "+12502642198" }]);
  assert.match(parseContacts("Anu, 971501234567").fix[0].why, /start with \+ and the country code/);
});
