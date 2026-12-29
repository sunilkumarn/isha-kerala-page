/**
 * WhatsApp groups and the mandala groups: the rules and texts, with no page and no database, so the tests can run them.
 * The person in charge of a group is its "point of contact".
 */
export const GROUP_TYPES = ["Mandala", "Meditators", "Potential Meditators", "Volunteers"] as const;
export const GROUP_LANGUAGES = ["Malayalam", "English", "Bilingual"] as const;
/** The state in the database, and the word on screen. */
export const GROUP_STATES: [string, string][] = [["active", "Running"], ["merged", "Merged"], ["closed", "Closed"]];
export const stateLabel = (s: string) => GROUP_STATES.find(([k]) => k === s)?.[1] ?? s;
/** Only this type has a kind (Rudraksha Deeksha, Free Yoga and so on, table wa_group_kinds). */
export const KIND_TYPE = "Potential Meditators";
/** Only for a rule that does not say its own (wa_settings mandala_programs): how long the group runs, and the word in its name. */
export const DEFAULT_DAYS = 40;
/** How a new group is named when its rule does not say; NAME_WORDS are filled in ({place}: the temple, else the centre). */
export const DEFAULT_NAME = "{centre} {month} Mandala";
export const NAME_WORDS = ["centre", "place", "month"];
export const MAX_DAYS = 120;
export const DEFAULT_WINDOW = 10;
/** Supporting Ishangas are the ones with one of these capabilities. */
export const SUPPORTER_CAPS = ["IE", "Satsang", "SPS"];

export type WaGroup = {
  id: string; name: string; group_type: string; kind: string | null; district: string | null; centre: string | null; language: string | null;
  members: number; link: string | null; contact_email: string | null; request_id: string | null; started_on: string | null;
  state: string; merge_into: string | null; merged_on: string | null; counted_at: string | null;
  city_id: string | null; welcome_sent_at: string | null;
};
export type MandalaProgram = {
  id: string; program_name: string; centre: string; start_date: string | null; end_date: string | null;
  main_id: string | null; main_name: string | null; supporter_ids: string[] | null; supporter_names: string[] | null;
  offerings?: string[] | null; place?: string | null;   // sql/196
};
/** A centre coordinator: from Team (the email is only the key it is saved by, never shown), or, with no login, from Settings > Centres (no email). */
export type Coordinator = { email: string | null; full_name: string | null; phone: string | null; centre_ids: string[] | null };
export type Ishanga = { id: string; name: string; capabilities: string[] | null; centre?: string | null };

/** What starts a group when it ends (wa_settings mandala_programs): a program, or one of its offerings; how many days its group runs; and
 *  how the group is named (an older rule has only a word for it). keep: the group stays for good, it is never merged into the centre's main group. A plain name in the setting is a whole program with the defaults. */
export type MandalaRule = { program: string; offering?: string; days: number; name: string; keep?: true };
/** A number of days as typed or saved: whole, 1 to MAX_DAYS; null when it is not. */
export const parseDays = (v: unknown) => { const n = parseCount(String(v ?? "")); return n !== null && n >= 1 && n <= MAX_DAYS ? n : null; };
export const readRules = (v: unknown): MandalaRule[] => (Array.isArray(v) ? v : []).flatMap((x): MandalaRule[] => {
  const r = typeof x === "string" ? { program: x } : x;
  if (typeof r?.program !== "string") return [];
  return [{ program: r.program, ...(typeof r.offering === "string" ? { offering: r.offering } : {}), days: parseDays(r.days) ?? DEFAULT_DAYS, name: (typeof r.name === "string" && r.name.trim()) || (typeof r.word === "string" && r.word.trim() ? `{centre} ${r.word.trim()} {month}` : DEFAULT_NAME), ...(r.keep === true ? { keep: true as const } : {}) }];
});
/** The rule for a request: the first of its program's rules that matches. A rule with an offering matches only a request that has that
 *  offering; the program's own rule is for the rest. offerings null: the database did not say (before sql/196), but it only gives
 *  requests that match a rule, so the program's first rule is used. */
export function ruleFor(rules: MandalaRule[], program: string, offerings: string[] | null | undefined): MandalaRule | null {
  const own = rules.filter((r) => r.program === program);
  return own.find((r) => r.offering !== undefined && (!offerings || offerings.includes(r.offering))) ?? own.find((r) => r.offering === undefined) ?? null;
}
/** A rule as it is typed on the settings page. offering "": any. */
export type RuleDraft = { program: string; offering: string; days: string; name: string; keep?: boolean };
export const newRule = (): RuleDraft => ({ program: "", offering: "", days: String(DEFAULT_DAYS), name: DEFAULT_NAME });
export const toDrafts = (v: unknown): RuleDraft[] => readRules(v).map((r) => ({ program: r.program, offering: r.offering ?? "", days: String(r.days), name: r.name, ...(r.keep ? { keep: true } : {}) }));
/** The program and offering of row i are already in a row above it. */
export const isRepeated = (rows: RuleDraft[], i: number) => !!rows[i].program && rows.slice(0, i).some((r) => r.program === rows[i].program && r.offering === rows[i].offering);
/** What is wrong with row i, or null. */
export function ruleProblem(rows: RuleDraft[], i: number): string | null {
  if (!rows[i].program) return "Choose the program.";
  if (isRepeated(rows, i)) return `This ${rows[i].offering ? "program and offering are" : "program is"} already in the list.`;
  return parseDays(rows[i].days) === null ? `The days must be a whole number from 1 to ${MAX_DAYS}.` : null;
}
/** The rows as they are saved; null when a row has a problem. */
export const toSaved = (rows: RuleDraft[]): MandalaRule[] | null => (rows.some((_, i) => ruleProblem(rows, i)) ? null
  : rows.map((r) => ({ program: r.program, ...(r.offering ? { offering: r.offering } : {}), days: parseDays(r.days)!, name: r.name.trim() || DEFAULT_NAME, ...(r.keep ? { keep: true as const } : {}) })));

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

/** A number for the contacts file: an Indian mobile as above, or one from another country with + (or 00) and its country code. Without the +, only a
 *  US or Canada number that cannot be an Indian one: "1 2502642198" is, "1 9876543210" may be a serial number and an Indian mobile. */
export function contactPhone(v: string | null | undefined): string | null {
  const t = String(v ?? "").trim(), plus = /^\(?\s*(\+|00)/.test(t), d = t.replace(/\D/g, "").replace(/^0+/, "");
  if (plus && /^6\d{9}$/.test(d)) return `+${d}`;   // +65 9123 4567 is Singapore, not an Indian number starting with 6
  const indian = normalisePhone(t);
  if (indian) return indian;
  if (plus) return !d.startsWith("91") && /^\d{8,15}$/.test(d) ? `+${d}` : null;
  return /^1[2-5]\d{2}[2-9]\d{6}$/.test(d) ? `+${d}` : null;
}

/** "98765 43210", for reading. */
export const showPhone = (v: string | null | undefined) => { const p = normalisePhone(v); return p ? `${p.slice(3, 8)} ${p.slice(8)}` : String(v ?? "").trim(); };
/** A person of a centre in Settings > Centres: a name and phone, not a login. */
export type CentrePerson = { city_id: string; kind: string; name: string | null; phone: string | null };
/** Who a welcome message can go to. */
export type Recipient = { id: string; role: string; name: string; phone: string | null };
/** Two people or two numbers typed in one box ("Anu / Binu", "98… / 97…"): one entry per number, each with its own name when there are as many names. */
function perNumber<T extends { name: string; phone: string | null }>(x: T): T[] {
  const phones = String(x.phone ?? "").split(/[,/;]/).map((v) => v.trim()).filter((v) => normalisePhone(v)), names = x.name.split(/[,/;&]/).map((v) => v.trim()).filter(Boolean);
  return phones.length < 2 ? [phones.length ? { ...x, phone: phones[0] } : x] : phones.map((phone, i) => ({ ...x, phone, name: names.length === phones.length ? names[i] : x.name }));
}
/** Who a centre's welcome message can go to, in the order they are tried: the communication coordinator for Meditators, the one for Potential
 *  meditators, then the centre coordinator(s). The same person (same phone) is listed once, with every role. */
export function recipientsOf(people: CentrePerson[], coordinators: Coordinator[], cityId: string | null): Recipient[] {
  const of = (kind: string, role: string) => people.filter((x) => x.city_id === cityId && x.kind === kind).map((x) => ({ role, name: x.name?.trim() ?? "", phone: x.phone }));
  const all = [...of("meditators", "Meditators"), ...of("potential_meditators", "Potential meditators"), ...coordinatorsOf(coordinators, cityId).map((c) => ({ role: "Centre coordinator", name: c.full_name?.trim() ?? "", phone: c.phone }))];
  const out: Recipient[] = [];
  for (const x of all.filter((y) => y.name).flatMap(perNumber)) {
    const p = normalisePhone(x.phone), same = p ? out.find((y) => normalisePhone(y.phone) === p) : undefined;
    if (same) { if (!same.role.split(", ").includes(x.role)) same.role += `, ${x.role}`; } else out.push({ ...x, id: String(out.length) });
  }
  return out;
}
/** The one chosen, else the first who can be reached on WhatsApp, else the first. */
export const recipientFor = (list: Recipient[], chosen: string | null) => list.find((x) => x.id === chosen) ?? list.find((x) => normalisePhone(x.phone)) ?? list[0] ?? null;
/** The coordinators of Team, and for each centre that has none there, the name and phone saved in Settings > Centres. */
export const withSavedCoordinators = (team: Coordinator[], saved: CentrePerson[]): Coordinator[] =>
  [...team, ...saved.filter((s) => s.kind === "coordinator" && s.name?.trim() && !coordinatorsOf(team, s.city_id).length).map((s) => ({ email: null, full_name: s.name, phone: s.phone, centre_ids: [s.city_id] }))];
/** A centre's coordinators, the only people who can be a group's point of contact. */
export const coordinatorsOf = (all: Coordinator[], cityId: string | null) => (cityId ? all.filter((c) => (c.centre_ids ?? []).includes(cityId)) : []);
/** The point of contact: the coordinator chosen for the group while they coordinate its centre, otherwise the centre's first one. */
export function contactOf(all: Coordinator[], cityId: string | null, chosen: string | null | undefined): Coordinator | null {
  const list = coordinatorsOf(all, cityId);
  return list.find((c) => c.email?.toLowerCase() === chosen?.toLowerCase()) ?? list[0] ?? null;
}
/** Who may change a group's member count: these roles for every group, a centre coordinator for their own centres' groups. The database decides. */
export const canCountGroup = (me: { roles: string[]; centre_ids: string[] }, g: { city_id: string | null }) =>
  me.roles.some((r) => ["admin", "mandala_scheduling", "communication"].includes(r)) || (me.roles.includes("requester") && !!g.city_id && me.centre_ids.includes(g.city_id));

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
    const phone = cells.filter((c) => !/\p{L}/u.test(c)).map(contactPhone).find(Boolean) ?? null;
    const bad = (why: string) => fix.push({ line: i + 1, text: line, why });
    if (!phone) return bad(name ? "The phone number is not valid. For a number outside India, start with + and the country code" : "The name and a valid phone number are missing");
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

export type WelcomeValues = Record<"contact" | "program" | "centre" | "end" | "group" | "days" | "main" | "supporters", string>;
export const WELCOME_WORDS = ["contact", "program", "centre", "end", "group", "days", "main", "supporters"] as const;
/** Fills the {words} of the welcome message in one pass, so a value that has braces in it is never filled again. An unknown {word} stays. */
export function fillWelcome(template: string, v: WelcomeValues): string {
  return template.replace(/\r\n/g, "\n").replace(/\{(\w+)\}/g, (all, k: string) => (Object.hasOwn(v, k) ? v[k as keyof WelcomeValues] : all));
}
/** "Temple offerings: Rudraksha Diksha" when the request has offerings, otherwise the program's name. */
export const programTitle = (p: MandalaProgram) => [p.program_name, (p.offerings ?? []).join(", ")].filter(Boolean).join(": ");
/** "Kollam · Temple name": the centre, and the place or temple the request names (sql/196), as centreLabel writes it elsewhere. */
export const placeLabel = (p: MandalaProgram) => { const x = p.place?.trim(); return x && x !== p.centre ? `${p.centre} · ${x}` : p.centre; };
/** The welcome message for one program and its group. */
export const welcomeText = (template: string, p: MandalaProgram, g: WaGroup, days: number, contact: Recipient | null) => fillWelcome(template, {
  contact: contact?.name?.trim() || "", program: programTitle(p), centre: p.centre, end: longDate(p.end_date ?? p.start_date), group: g.name, days: String(days),
  main: p.main_name?.trim() || "Not decided yet", supporters: (p.supporter_names ?? []).join(", ") || "Not decided yet",
});
/** The link that opens WhatsApp with the message ready; null when the phone is not usable. */
export function waLink(phone: string | null | undefined, text: string): string | null {
  const p = normalisePhone(phone);
  return p ? `https://wa.me/${p.slice(1)}?text=${encodeURIComponent(text)}` : null;
}

/** "Jan 2027" */
export const monYear = (d: string | null | undefined) => { if (!d) return ""; const [y, m] = parts(d); return `${MON[m - 1]} ${y}`; };
/** A new group's name, from its rule's format: "IE {centre} {month} Mandala" is "IE Kollam Jan 2027 Mandala". The month is the one it ends in. */
export const defaultGroupName = (p: Pick<MandalaProgram, "centre" | "place" | "start_date" | "end_date">, format = DEFAULT_NAME) => {
  const v: Record<string, string> = { centre: p.centre, place: p.place?.trim() || p.centre, month: monYear(p.end_date ?? p.start_date) };
  return format.replace(/\{(\w+)\}/g, (all, k: string) => v[k] ?? all).replace(/\s+/g, " ").trim();
};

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
/** The day of the mandala: the start day (mandalaStart) is day 1. 0 or less: not started. */
export const mandalaDay = (startedOn: string, today: string) => gap(startedOn, today) + 1;
/** How long a program's group runs. */
export const daysOf = (rules: MandalaRule[], p: MandalaProgram) => ruleFor(rules, p.program_name, p.offerings)?.days ?? DEFAULT_DAYS;
/** The same in words. */
export const runsFor = (rules: MandalaRule[], p: MandalaProgram) => (ruleFor(rules, p.program_name, p.offerings)?.keep ? `${daysOf(rules, p)} days, then the group stays` : `Group runs ${daysOf(rules, p)} days`);
/** The last day, for a line of the list: "5 Jan · in 8 days". */
export function endsLine(p: MandalaProgram, today: string): string {
  const e = endOf(p);
  if (!e) return "";
  const n = gap(today, e), [, m, d] = parts(e);
  return `${d} ${MON[m - 1]} · ${n === 0 ? "today" : n === 1 ? "tomorrow" : n > 1 ? `in ${n} days` : n === -1 ? "yesterday" : `${-n} days ago`}`;
}
export type MandalaRow = { program: MandalaProgram; group: WaGroup | null; day: number; days: number; why: string | null };
/** The programs whose mandala is going on, and the ones due to join the centre's main group. Only the requests decide: a program's group is
 *  the one with its request_id, so the imported groups (which have none) never show, and a program without a group still does.
 *  Running: the program has ended and today is within the days of its own rule (ruleFor; counted by mandalaStart). To merge: the same program (same name and same rule, so the same offering) has started again at the centre, or its last day is over
 *  and its group is not merged yet (never for a rule with keep: that group stays, and leaves these lists after its last day); such a program is listed there only. Past its last day with no group: its mandala is over, it is not listed. One whose group is merged or closed is finished and shows in neither. Longest running first. */
export function mandalaRows(programs: MandalaProgram[], groups: WaGroup[], rules: MandalaRule[], today: string): { running: MandalaRow[]; merge: MandalaRow[] } {
  const running: MandalaRow[] = [], merge: MandalaRow[] = [];
  for (const p of programs) {
    const end = endOf(p);
    if (!end || end >= today) continue;
    const group = groups.find((g) => g.request_id === p.id) ?? null;
    if (group && group.state !== "active") continue;
    const rule = ruleFor(rules, p.program_name, p.offerings);
    const next = rule?.keep ? undefined : programs.filter((x) => x.id !== p.id && x.centre === p.centre && x.program_name === p.program_name && ruleFor(rules, x.program_name, x.offerings) === rule && !!x.start_date && x.start_date > end && x.start_date <= today)
      .sort((a, b) => a.start_date!.localeCompare(b.start_date!))[0];
    const day = mandalaDay(mandalaStart(p)!, today), days = daysOf(rules, p);
    if ((!group || rule?.keep) && day > days) continue;
    const why = next ? `Next ${next.program_name} started on ${longDate(next.start_date)}` : day > days ? `Day ${days} is over` : null;
    (why ? merge : running).push({ program: p, group, day, days, why });
  }
  const old = (a: MandalaRow, b: MandalaRow) => endOf(a.program)!.localeCompare(endOf(b.program)!) || a.program.centre.localeCompare(b.program.centre);
  return { running: running.sort(old), merge: merge.sort(old) };
}
export type MandalaTask = "assign" | "create" | "welcome" | "merge" | "running";
/** The numbers on Mandala Home, in the order a group goes through them: it runs, then it is merged. create: the app has no
 *  group for it yet (its name is saved there). welcome: the coordinator is sent the message and the contacts file, creates the WhatsApp group and adds everyone. */
export const MANDALA_TASKS: [MandalaTask, string][] = [["assign", "Assign supporters"], ["create", "Name the group"], ["welcome", "Create group, add members"], ["running", "Running"], ["merge", "To merge"]];
/** line: the row's quiet status. waiting: it waits on someone, so it has the clock. */
export type TaskItem = { program: MandalaProgram; group: WaGroup | null; line: string; waiting: boolean };
/** Every program sorted into the tasks it still needs. assigned: about to end, with its group and supporters saved (listed under the ones to assign).
 *  A program with no group has nothing to merge: it is in Name the group while its days last.
 *  window: how many days ahead a program that ends is shown. Every line says how long the group runs. */
export function mandalaTasks(programs: MandalaProgram[], groups: WaGroup[], rules: MandalaRule[], today: string, window: number): { lists: Record<MandalaTask, TaskItem[]>; assigned: TaskItem[] } {
  const item = (program: MandalaProgram, group: WaGroup | null, line: string, waiting = true): TaskItem => ({ program, group, line, waiting });
  const { running, merge } = mandalaRows(programs, groups, rules, today);
  const soon = endingWithin(programs, today, window).map((p) => ({ p, g: groups.find((x) => x.request_id === p.id) ?? null })).filter(({ g }) => !g || g.state === "active");
  const ends = (p: MandalaProgram) => { const n = gap(today, endOf(p)!); return n === 0 ? "Ends today" : n === 1 ? "Ends tomorrow" : `Ends in ${n} days`; };
  const todo = ({ p, g }: (typeof soon)[number]) => !g || !(p.supporter_ids ?? []).length;
  const dayOf = (r: MandalaRow) => `Day ${r.day} of ${r.days}`, runs = (p: MandalaProgram) => runsFor(rules, p);
  const due = (r: MandalaRow) => (r.day > r.days ? r.why! : `${r.why} · ${dayOf(r)}`);
  const lists = {
    assign: soon.filter(todo).map(({ p, g }) => item(p, g, `${ends(p)} · ${runs(p)}`)),
    create: [...merge, ...running].filter((r) => !r.group).map((r) => item(r.program, null, r.why ? due(r) : dayOf(r))),
    welcome: [...running.map((r) => ({ p: r.program, g: r.group, at: dayOf(r) })), ...soon.map((x) => ({ ...x, at: runs(x.p) }))].filter(({ g }) => !!g && !g.welcome_sent_at).map(({ p, g, at }) => item(p, g, `Not sent yet · ${at}`)),
    merge: merge.filter((r) => r.group).map((r) => item(r.program, r.group, due(r))),
    running: running.map((r) => item(r.program, r.group, r.group ? dayOf(r) : `${dayOf(r)} · Group not named yet`, false)),
  };
  return { lists, assigned: soon.filter((x) => !todo(x)).map(({ p, g }) => item(p, g, `${g!.welcome_sent_at ? "Message sent" : "Message not sent yet"} · ${runs(p)}`, !g!.welcome_sent_at)) };
}
/** The list that opens first: the first task with something in it. Running asks nothing of anyone, so it opens only when nothing else is waiting. */
export const firstTask = (lists: Record<MandalaTask, unknown[]>): MandalaTask => MANDALA_TASKS.find(([k]) => k !== "running" && lists[k].length > 0)?.[0] ?? (lists.running.length ? "running" : "assign");

/** Where it can be merged: the centre's running Meditators groups, the largest first. A centre with none of its own (or whose groups are
 *  saved under another name, "Kollam / Kottarakara") gets its district's. */
export function mergeTargets(g: { centre: string | null; district: string | null }, groups: WaGroup[]): WaGroup[] {
  const all = groups.filter((x) => x.group_type === "Meditators" && x.state === "active").sort((a, b) => b.members - a.members || a.name.localeCompare(b.name));
  const own = all.filter((x) => x.centre === g.centre);
  return own.length ? own : all.filter((x) => !!g.district && x.district === g.district);
}
/** Who can support: Ishangas with IE, Satsang or SPS, never the program's main Ishanga. */
export const supporterChoices = (all: Ishanga[], mainId: string | null) =>
  all.filter((t) => t.id !== mainId && (t.capabilities ?? []).some((c) => SUPPORTER_CAPS.some((x) => x.toLowerCase() === c.toLowerCase())));

/** "Name · Centre"; only the name when the centre is not known. */
export const ishangaLabel = (t: { name: string; centre?: string | null }) => [t.name, t.centre?.trim()].filter(Boolean).join(" · ");
/** The loaded list, narrowed by name or centre as it is typed. */
export const filterIshangas = (list: Ishanga[], q: string) => { const s = q.trim().toLowerCase(); return s ? list.filter((t) => `${t.name} ${t.centre ?? ""}`.toLowerCase().includes(s)) : list; };
/** A program's saved supporters with their centres; one who is not in the list any more keeps the saved name. */
export const supporterLabels = (p: MandalaProgram, all: Ishanga[]) =>
  (p.supporter_ids ?? []).map((id, i) => { const t = all.find((x) => x.id === id); return t ? ishangaLabel(t) : p.supporter_names?.[i] ?? "Ishanga"; });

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
