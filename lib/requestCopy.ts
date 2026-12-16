/**
 * "Copy details": turns one request into plain text for a WhatsApp message.
 * Pure client-side formatting, no server calls. Lines with no value are left out.
 * Internal fields (hall rent, expected registrations, who raised it) are never copied.
 */

/** Set to false to use plain labels ("Date:", "Time:") instead of emoji. */
export const COPY_EMOJI = true;

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const parts = (s: string) => { const [y, m, d] = s.split("-").map(Number); return { y, m, d }; };

/** Sun, 4 Jan 2027 */
export function copyDate(s?: string | null): string {
  if (!s) return "";
  const { y, m, d } = parts(s);
  if (!y) return s;
  return `${DAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${d} ${MON[m - 1]} ${y}`;
}

/** 12 to 16 Jan 2027, 30 Jan to 2 Feb 2027, or a single dated day */
export function copyRange(a?: string | null, b?: string | null): string {
  if (!a) return "";
  if (!b || b === a) return copyDate(a);
  const p = parts(a), q = parts(b);
  if (p.y === q.y && p.m === q.m) return `${p.d} to ${q.d} ${MON[q.m - 1]} ${q.y}`;
  if (p.y === q.y) return `${p.d} ${MON[p.m - 1]} to ${q.d} ${MON[q.m - 1]} ${q.y}`;
  return `${p.d} ${MON[p.m - 1]} ${p.y} to ${q.d} ${MON[q.m - 1]} ${q.y}`;
}

/** 7:30 AM */
export function copyTime(x?: string | null): string {
  if (!x) return "";
  const [h, m] = x.split(":").map(Number);
  if (Number.isNaN(h)) return x;
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

const text = (v: unknown): string => (v == null ? "" : String(v).trim());
const url = (u: string) => { const t = u.trim(); return t && !/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? `https://${t}` : t; };
const inr = (v: unknown) => { const n = Number(text(v).replace(/,/g, "")); return Number.isNaN(n) ? text(v) : `₹${n.toLocaleString("en-IN")}`; };

export type CopyInput = {
  title: string;                 // program name as shown on the card
  centre: string;                // centre label
  status: string;                // request status
  reason?: string;               // cancel or postpone reason
  start?: string | null;
  end?: string | null;
  language?: string | null;
  ishanga?: string;              // Ishanga or Hatha teacher name
  teacherRole?: string;          // "Ishanga" | "Hatha teacher"
  visit: boolean;
  hatha: boolean;
  venueName: string;
  venueAddr: string;
  pincode: string;
  map: string;
  mlName: string;
  mlAddr: string;
  institutionSame: boolean;
  details: Record<string, unknown>;
};

export function buildCopyText(i: CopyInput): string {
  const d = i.details;
  const E = (e: string, plain: string) => (COPY_EMOJI ? `${e} ` : `${plain}: `);
  const out: string[] = [];
  const add = (...l: string[]) => { for (const x of l) if (x && x.trim()) out.push(x); };
  const gap = () => { if (out.length && out[out.length - 1] !== "") out.push(""); };

  if (i.status === "Cancelled") add(`${COPY_EMOJI ? "⚠️ " : ""}CANCELLED${i.reason ? `: ${i.reason}` : ""}`);
  if (i.status === "Postponed") add(`${COPY_EMOJI ? "⚠️ " : ""}POSTPONED${i.reason ? `: ${i.reason}` : ""}`);
  add(`*${i.title}${i.centre ? ` · ${i.centre}` : ""}*`);

  // When
  const practices = d.practices && typeof d.practices === "object" ? (d.practices as Record<string, { start?: string; end?: string; from?: string; to?: string }>) : null;
  if (i.hatha && practices && Object.keys(practices).length) {
    for (const [n, p] of Object.entries(practices)) {
      add(`• ${[n, p.start ? copyRange(p.start, p.end) : "", p.from && p.to ? `${copyTime(p.from)} to ${copyTime(p.to)}` : ""].filter(Boolean).join(" · ")}`);
    }
  } else if (i.visit) {
    add(`${E("📅", "Date")}${copyDate(i.start)}`);
    if (text(d.departTime)) add(`${COPY_EMOJI ? "🚌 " : ""}Departs ${copyTime(text(d.departTime))}`);
    const back = [text(d.arriveDate) && text(d.arriveDate) !== text(d.departDate) ? copyDate(text(d.arriveDate)) : "", copyTime(text(d.arriveTime))].filter(Boolean).join(", ");
    if (back) add(`${COPY_EMOJI ? "🏁 " : ""}Back ${back}`);
  } else {
    const days = i.start && i.end && i.end !== i.start ? Math.round((Date.parse(i.end) - Date.parse(i.start)) / 864e5) + 1 : 0;
    add(`${E("📅", "Date")}${copyRange(i.start, i.end) || "To be decided"}${days > 1 ? ` (${days} days)` : ""}`);
    const tf = text(d.timeFrom), tt = text(d.timeTo);
    if (tf && tt) add(`${E("⏰", "Time")}${copyTime(tf)} to ${copyTime(tt)}`);
    else if (tf) add(`${E("⏰", "Time")}From ${copyTime(tf)}`);
  }
  if (Array.isArray(d.batches) && d.batches.length) {
    const nm = (b: string) => { const m = /^(\d{1,2})(?::\d{2})?\s*(am|pm)/i.exec(b.trim()); if (!m) return ""; const h = (Number(m[1]) % 12) + (m[2].toLowerCase() === "pm" ? 12 : 0); return h < 10 ? "Morning" : h < 12 ? "Late morning" : h < 17 ? "Afternoon" : "Evening"; };
    add(`${E("⏰", "Batches")}${(d.batches as string[]).map((b) => `${nm(b) ? `${nm(b)} ` : ""}${b.replace(/\s+/g, "")}`).join(" · ")}`);
  }
  if (d.closingMorning === true || d.closingMorning === "Yes") add(`Last day${i.end ? ` (${copyDate(i.end)})` : ""}: morning batch only`);
  if (text(d.feeAmt) && !i.visit) add(`${E("💰", "Fee")}${inr(d.feeAmt)} per person`);

  // Where
  const inst = d.institution && typeof d.institution === "object" ? (d.institution as Record<string, string>) : null;
  const temple = d.temple && typeof d.temple === "object" ? (d.temple as Record<string, unknown>) : null;
  const place = (en: string, addr: string, pin: string, map: string, mlN: string, mlA: string) => {
    gap();
    const line = [en ? `*${en}*` : "", pin].filter(Boolean).join(" · ");
    if (line) add(`${E("📍", "Venue")}${line}`);
    if (addr) add(addr);
    if (map) add(`Map: ${url(map)}`);
    if (mlN || mlA) { gap(); add(`${E("📍", "Venue")}${mlN ? `*${mlN}*` : ""}`); add(mlA); }
  };
  if (i.visit && text(d.boarding)) {
    gap();
    add(`${COPY_EMOJI ? "🚌 " : ""}Boarding: *${text(d.boarding)}*`);
    if (text(d.boardingMl)) add(`${COPY_EMOJI ? "🚌 " : ""}*${text(d.boardingMl)}*`);
    if (text(d.map)) add(`Map: ${url(text(d.map))}`);
  } else if (inst) {
    gap();
    add(`${E("🏫", "Institution")}*${text(inst.in)}*${inst.ip ? ` · ${inst.ip}` : ""}`);
    add(text(inst.ia));
    if (text(inst.inml)) add(`${E("🏫", "Institution")}*${text(inst.inml)}*`);
    add(text(inst.iaml));
    if (i.institutionSame) { if (text(inst.im)) add(`Map: ${url(text(inst.im))}`); }
    else place(i.venueName, i.venueAddr, i.pincode, i.map, i.mlName, i.mlAddr);
  } else if (temple) {
    gap();
    add(`${E("📍", "Venue")}${[text(temple.tn), text(temple.ta), text(temple.tp)].filter(Boolean).join(" · ")}`);
    if (text(temple.tm)) add(`Map: ${url(text(temple.tm))}`);
  } else if (i.venueName || i.pincode || i.map) {
    place(i.venueName, i.venueAddr, i.pincode, i.map, i.mlName, i.mlAddr);
  }

  // Who and how
  gap();
  if (i.language) add(`${E("🗣", "Language")}${i.language}`);
  if (i.ishanga) add(`${E("👤", i.teacherRole || "Ishanga")}${i.ishanga}`);
  if (text(d.regLink)) add(`${E("✍️", "Register")}${url(text(d.regLink))}`);
  const phones = [text(d.contact1), text(d.contact2)].filter(Boolean);
  if (phones.length) add(`${E("📞", "Inquiry")}${phones.join(", ")}`);

  while (out.length && out[out.length - 1] === "") out.pop();
  return out.join("\n");
}
