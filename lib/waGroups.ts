/**
 * WhatsApp groups and the 40-day mandala groups: the rules and texts, with no page and no database, so the tests can run them.
 * The person in charge of a group is its "point of contact".
 */
export const GROUP_TYPES = ["Mandala", "Meditators", "Potential Meditators", "Volunteers"] as const;
export const GROUP_LANGUAGES = ["Malayalam", "English", "Bilingual"] as const;
/** The state in the database, and the word on screen. */
export const GROUP_STATES: [string, string][] = [["active", "Running"], ["merged", "Merged"], ["closed", "Closed"]];
export const stateLabel = (s: string) => GROUP_STATES.find(([k]) => k === s)?.[1] ?? s;
/** Only this type has a kind (Rudraksha Deeksha, Free Yoga and so on, table wa_group_kinds). */
export const KIND_TYPE = "Potential Meditators";
export const MANDALA_DAYS = 40;
export const DEFAULT_WINDOW = 10;
/** Supporting Ishangas are the ones with one of these capabilities. */
export const SUPPORTER_CAPS = ["SPS", "Satsang"];

export type WaGroup = {
  id: string; name: string; group_type: string; kind: string | null; district: string | null; centre: string | null; language: string | null;
  members: number; link: string | null; contact_email: string | null; request_id: string | null; started_on: string | null;
  state: string; merge_into: string | null; merged_on: string | null; counted_at: string | null;
  contact_name: string | null; contact_phone: string | null;
};
/** A group's point of contact as typed: a name and a phone. email: only for a person whose login may update the group's count. */
export type PointOfContact = { name: string; phone: string; email: string };
export type MandalaProgram = {
  id: string; program_name: string; centre: string; start_date: string | null; end_date: string | null;
  main_id: string | null; main_name: string | null; supporter_ids: string[] | null; supporter_names: string[] | null;
};
export type GroupContact = { email: string; full_name: string | null; phone: string | null };
export type Ishanga = { id: string; name: string; capabilities: string[] | null };

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const parts = (d: string) => d.slice(0, 10).split("-").map(Number);
const gap = (a: string, b: string) => { const [y1, m1, d1] = parts(a), [y2, m2, d2] = parts(b); return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000); };
/** Today's date in India. */
export const todayIst = (now = Date.now()) => new Date(now + 19800000).toISOString().slice(0, 10);
/** "5 Jan 2027" */
export const longDate = (d: string | null | undefined) => { if (!d) return ""; const [y, m, day] = parts(d); return `${day} ${MON[m - 1]} ${y}`; };
/** "Jan 27" */
export const monYY = (d: string | null | undefined) => { if (!d) return ""; const [y, m] = parts(d); return `${MON[m - 1]} ${String(y).slice(2)}`; };

/** An Indian mobile number as +91 and 10 digits, however it was typed (spaces, 0, 91, +91, 0091). Null when it is not one. */
export function normalisePhone(v: string | null | undefined): string | null {
  const d = String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
  const ten = d.length === 12 && d.startsWith("91") ? d.slice(2) : d;
  return /^[6-9]\d{9}$/.test(ten) ? `+91${ten}` : null;
}

/** "98765 43210", for reading. */
export const showPhone = (v: string | null | undefined) => { const p = normalisePhone(v); return p ? `${p.slice(3, 8)} ${p.slice(8)}` : String(v ?? "").trim(); };
export const contactOf = (g: WaGroup | null): PointOfContact => ({ name: g?.contact_name ?? "", phone: showPhone(g?.contact_phone), email: g?.contact_email ?? "" });
/** What is wrong with the point of contact, or null. Both can be empty: a group may have no contact yet. */
export function contactProblem(c: PointOfContact): string | null {
  if (c.phone.trim() && !normalisePhone(c.phone)) return "The contact's phone is not a valid mobile number.";
  return c.phone.trim() && !c.name.trim() ? "Enter the contact's name." : null;
}
/** The point of contact as it is saved. */
export const contactColumns = (c: PointOfContact) => ({ contact_name: c.name.trim().replace(/\s+/g, " ") || null, contact_phone: normalisePhone(c.phone), contact_email: c.email || null });

export type ParsedContact = { name: string; phone: string };
export type BadLine = { line: number; text: string; why: string };
/** The pasted list: a name and a phone on each line, with a comma, tab or semicolon between them, in either order. Other columns
 *  (a serial number) and a heading line are left out. A line that cannot be used comes back with the reason. */
export function parseContacts(text: string): { ok: ParsedContact[]; fix: BadLine[] } {
  const ok: ParsedContact[] = [], fix: BadLine[] = [], seen = new Map<string, number>();
  text.split(/\r\n|\r|\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const cells = raw.split(/[,\t;]/).map((c) => c.trim().replace(/^"(.*)"$/, "$1").trim()).filter(Boolean);
    const names = cells.filter((c) => /\p{L}/u.test(c));
    if (!/\d/.test(line) && ok.length + fix.length === 0 && names.some((c) => /^(phone|mobile|number|contact|whatsapp)\b/i.test(c))) return;   // the heading
    const name = names.join(" ").replace(/\s+/g, " ");
    const phone = cells.filter((c) => !/\p{L}/u.test(c)).map(normalisePhone).find(Boolean) ?? null;
    const bad = (why: string) => fix.push({ line: i + 1, text: line, why });
    if (!phone) return bad(name ? "The phone number is not valid" : "The name and a valid phone number are missing");
    if (!name) return bad("The name is missing");
    const first = seen.get(phone);
    if (first) return bad(`The same number is on line ${first}`);
    seen.set(phone, i + 1);
    ok.push({ name, phone });
  });
  return { ok, fix };
}

/** The name a contact is saved under: the prefix in front, so a phone lists the group's people together. */
export const contactName = (prefix: string, name: string) => `${prefix.trim()} ${name}`.replace(/\s+/g, " ").trim();

const esc = (v: string) => v.replace(/\\/g, "\\\\").replace(/\r?\n/g, " ").replace(/([,;])/g, "\\$1");
/** The contacts file (vCard 3.0). The format asks for CRLF line breaks. */
export function buildVcf(contacts: ParsedContact[], prefix: string): string {
  return contacts.flatMap((c) => {
    const n = esc(contactName(prefix, c.name));
    return ["BEGIN:VCARD", "VERSION:3.0", `N:;${n};;;`, `FN:${n}`, `TEL;TYPE=CELL:${c.phone}`, "END:VCARD"];
  }).map((l) => `${l}\r\n`).join("");
}
/** A file name from the group's name: letters (Malayalam too) and digits, the rest as one dash. */
export const vcfName = (group: string) => `${group.replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "contacts"}.vcf`;

export type WelcomeValues = Record<"contact" | "program" | "centre" | "end" | "group" | "main" | "supporters", string>;
export const WELCOME_WORDS = ["contact", "program", "centre", "end", "group", "main", "supporters"] as const;
/** Fills the {words} of the welcome message in one pass, so a value that has braces in it is never filled again. An unknown {word} stays. */
export function fillWelcome(template: string, v: WelcomeValues): string {
  return template.replace(/\r\n/g, "\n").replace(/\{(\w+)\}/g, (all, k: string) => (Object.hasOwn(v, k) ? v[k as keyof WelcomeValues] : all));
}
/** The link that opens WhatsApp with the message ready; null when the phone is not usable. */
export function waLink(phone: string | null | undefined, text: string): string | null {
  const p = normalisePhone(phone);
  return p ? `https://wa.me/${p.slice(1)}?text=${encodeURIComponent(text)}` : null;
}

export const defaultGroupName = (centre: string, end: string | null) => `${centre} mandala ${monYY(end)}`.trim();

const endOf = (p: { start_date: string | null; end_date: string | null }) => p.end_date ?? p.start_date;
/** The day a program's mandala counts from (day 1), saved as the group's started_on: the (last) Sunday within the program's dates. A
 *  program with no Sunday in it counts from its last day. Change the rule here only. */
export function mandalaStart(p: { start_date: string | null; end_date: string | null }): string | null {
  const e = endOf(p);
  if (!e) return null;
  const [y, m, d] = parts(e), back = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const sun = new Date(Date.UTC(y, m - 1, d - back)).toISOString().slice(0, 10);
  return sun >= (p.start_date ?? e) ? sun : e;
}
/** Programs that end today or in the next n days, soonest first. */
export function endingWithin<P extends { start_date: string | null; end_date: string | null }>(programs: P[], today: string, days: number): P[] {
  return programs.filter((p) => { const e = endOf(p); return !!e && gap(today, e) >= 0 && gap(today, e) <= days; })
    .sort((a, b) => endOf(a)!.localeCompare(endOf(b)!));
}
/** The day of the 40: the start day (mandalaStart) is day 1. 0 or less: not started. */
export const mandalaDay = (startedOn: string, today: string) => gap(startedOn, today) + 1;
export type MandalaRow = { program: MandalaProgram; group: WaGroup | null; day: number; why: string | null };
/** The programs whose mandala is going on, and the ones due to join the centre's main group. Only the requests decide: a program's group is
 *  the one with its request_id, so the imported groups (which have none) never show, and a program without a group still does.
 *  Running: the program has ended and today is within its 40 days (counted by mandalaStart). To merge: the centre's next program has started, or day 40 is over
 *  and its group is not merged yet; such a program is listed there only. Past day 40 with no group: its mandala is over, it is not listed. One whose group is merged or closed is finished and shows in neither. Longest running first. */
export function mandalaRows(programs: MandalaProgram[], groups: WaGroup[], today: string): { running: MandalaRow[]; merge: MandalaRow[] } {
  const running: MandalaRow[] = [], merge: MandalaRow[] = [];
  for (const p of programs) {
    const end = endOf(p);
    if (!end || end >= today) continue;
    const group = groups.find((g) => g.request_id === p.id) ?? null;
    if (group && group.state !== "active") continue;
    const next = programs.filter((x) => x.id !== p.id && x.centre === p.centre && !!x.start_date && x.start_date > end && x.start_date <= today)
      .sort((a, b) => a.start_date!.localeCompare(b.start_date!))[0];
    const day = mandalaDay(mandalaStart(p)!, today);
    if (!group && day > MANDALA_DAYS) continue;
    const why = next ? `Next ${next.program_name} started on ${longDate(next.start_date)}` : day > MANDALA_DAYS ? `Day ${MANDALA_DAYS} is over` : null;
    (why ? merge : running).push({ program: p, group, day, why });
  }
  const old = (a: MandalaRow, b: MandalaRow) => endOf(a.program)!.localeCompare(endOf(b.program)!) || a.program.centre.localeCompare(b.program.centre);
  return { running: running.sort(old), merge: merge.sort(old) };
}
/** Where it can be merged: the centre's running Meditators groups, the largest first. A centre with none of its own (or whose groups are
 *  saved under another name, "Kollam / Kottarakara") gets its district's. */
export function mergeTargets(g: { centre: string | null; district: string | null }, groups: WaGroup[]): WaGroup[] {
  const all = groups.filter((x) => x.group_type === "Meditators" && x.state === "active").sort((a, b) => b.members - a.members || a.name.localeCompare(b.name));
  const own = all.filter((x) => x.centre === g.centre);
  return own.length ? own : all.filter((x) => !!g.district && x.district === g.district);
}
/** Who can support: Ishangas with SPS or Satsang, never the program's main Ishanga. */
export const supporterChoices = (all: Ishanga[], mainId: string | null) =>
  all.filter((t) => t.id !== mainId && (t.capabilities ?? []).some((c) => SUPPORTER_CAPS.some((x) => x.toLowerCase() === c.toLowerCase())));

/** A member count as typed: a whole number, or null. */
export const parseCount = (v: string) => (/^\d{1,6}$/.test(v.trim()) ? Number(v.trim()) : null);
/** The typed counts that differ from what is saved. n is null when it is not a whole number. */
export const changedCounts = <G extends { id: string; members: number }>(typed: Record<string, string>, groups: G[]) =>
  groups.filter((g) => typed[g.id] !== undefined && parseCount(typed[g.id]) !== g.members).map((g) => ({ group: g, n: parseCount(typed[g.id]) }));

export type GroupFilter = { q: string; t: string; k: string; c: string; l: string; s: string };
export function filterGroups(groups: WaGroup[], f: GroupFilter): WaGroup[] {
  const q = f.q.trim().toLowerCase();
  return groups.filter((g) => (!q || `${g.name} ${g.centre ?? ""} ${g.district ?? ""}`.toLowerCase().includes(q)) && (!f.t || g.group_type === f.t) && (!f.k || g.kind === f.k)
    && (!f.c || g.centre === f.c) && (!f.l || g.language === f.l) && (f.s === "all" || g.state === f.s));
}
/** Only a web address may become a link on the page. */
export const isWebLink = (v: string | null | undefined) => /^https?:\/\/\S+$/i.test(String(v ?? "").trim());
