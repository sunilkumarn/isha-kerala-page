/**
 * Announcement messages: the tag engine. One pure module, no imports, used by the Messages screen's preview, the server that
 * fills a request's message, the communication page and the tests.
 *
 * A message body is plain text with tag tokens: {type}, {type:param} or, for an optional line, {type?} / {type:param?}.
 * Every tag type lives in TAGS below; a new type is one entry there.
 */

export type Lang = "English" | "Malayalam";
export const LANGS: Lang[] = ["English", "Malayalam"];
export const langOf = (l: string | null | undefined): Lang => (l === "Malayalam" ? "Malayalam" : "English");

/** What a message can say about one request. Built by messageContext from a request row. */
export type MsgCtx = {
  program: string;           // the program, without "(Private institution)"
  language: string;          // the program's language
  start: string | null;      // yyyy-mm-dd
  end: string | null;
  batches: string[];         // start times, "6:00 am"
  timeFrom: string;          // "07:30" (programs without batches)
  timeTo: string;
  centre: string;            // cities.name
  centreMl: string;          // cities.name_ml
  place: string;             // details.place, for the old {centre} tag
  venue: string;             // venue name
  venueMl: string;
  address: string;           // venue address
  addressMl: string;
  pincode: string;
  map: string;
  link: string;              // the request's short link
  contacts: string[];        // the request's stored contact numbers
  fee: string;
  time: string;              // details.time, for the old {time} tag
  online?: boolean;          // an online program: the venue reads "Online", and there is no address, map link or pincode
};

const MONTHS: Record<Lang, string[]> = {
  English: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  Malayalam: ["ജനുവരി", "ഫെബ്രുവരി", "മാർച്ച്", "ഏപ്രിൽ", "മേയ്", "ജൂൺ", "ജൂലൈ", "ഓഗസ്റ്റ്", "സെപ്റ്റംബർ", "ഒക്ടോബർ", "നവംബർ", "ഡിസംബർ"],
};
export const monthName = (m: number, lang: Lang) => MONTHS[lang][m - 1] ?? "";

/** Number words, 1 to 12; larger numbers are written in digits. */
const WORDS: Record<Lang, string[]> = {
  English: ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"],
  Malayalam: ["", "ഒരു", "രണ്ടു", "മൂന്നു", "നാലു", "അഞ്ചു", "ആറു", "ഏഴു", "എട്ടു", "ഒമ്പതു", "പത്തു", "പതിനൊന്നു", "പന്ത്രണ്ടു"],
};
export const numberWord = (n: number, lang: Lang) => WORDS[lang][n] ?? String(n);
export const durationWords = (n: number, lang: Lang) =>
  n < 1 ? "" : lang === "Malayalam" ? `${numberWord(n, lang)} ദിവസം` : `${numberWord(n, lang)} ${n === 1 ? "day" : "days"}`;

const ymd = (d: string) => d.split("-").map(Number) as [number, number, number];
const dayCount = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;
const DASH = " – ";

const WEEKDAYS: Record<Lang, string[]> = {
  English: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  Malayalam: ["ഞായറാഴ്ച", "തിങ്കളാഴ്ച", "ചൊവ്വാഴ്ച", "ബുധനാഴ്ച", "വ്യാഴാഴ്ച", "വെള്ളിയാഴ്ച", "ശനിയാഴ്ച"],
};

/**
 * How the Dates tag reads, in one place: change a phrase's order here and every message follows.
 * {d1} {M1} {y1} = the first day, its month and year; {d2} {M2} {y2} = the last day; {W1} = the weekday (one-day programs only).
 * Always the month and year; a weekday only for a single day, never inside a range.
 */
export const DATE_PHRASES: Record<Lang, { single: string; sameMonth: string; sameYear: string; otherYear: string }> = {
  Malayalam: { single: "{y1} {M1} {d1}, {W1}", sameMonth: "{y1} {M1} {d1} മുതൽ {d2} വരെ", sameYear: "{y1} {M1} {d1} മുതൽ {M2} {d2} വരെ", otherYear: "{y1} {M1} {d1} മുതൽ {y2} {M2} {d2} വരെ" },
  English: { single: "{W1}, {d1} {M1} {y1}", sameMonth: "{d1} to {d2} {M1} {y1}", sameYear: "{d1} {M1} to {d2} {M2} {y1}", otherYear: "{d1} {M1} {y1} to {d2} {M2} {y2}" },
};

/** The program's dates as the Dates tag says them (DATE_PHRASES), the one date format. No end date, or the same day, is a single day. */
export function dateRange(start: string | null, end: string | null, lang: Lang): string {
  if (!start) return "";
  const [y1, m1, d1] = ymd(start);
  const [y2, m2, d2] = ymd(end && end >= start ? end : start);
  const p = DATE_PHRASES[lang];
  const single = y1 === y2 && m1 === m2 && d1 === d2;
  const v: Record<string, string> = {
    d1: String(d1), M1: monthName(m1, lang), y1: String(y1), d2: String(d2), M2: monthName(m2, lang), y2: String(y2),
    W1: WEEKDAYS[lang][new Date(Date.UTC(y1, m1 - 1, d1)).getUTCDay()],
  };
  return (single ? p.single : y1 === y2 && m1 === m2 ? p.sameMonth : y1 === y2 ? p.sameYear : p.otherYear).replace(/\{(\w+)\}/g, (_m, k: string) => v[k]);
}

/** Minutes after midnight from "6:00 am", "6 pm" or "18:00". */
export function clockMinutes(t: string): number | null {
  const m = /^\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\s*$/i.exec(t ?? "");
  if (!m) return null;
  let h = Number(m[1]);
  const mm = Number(m[2] ?? 0);
  if (m[3]) h = (h % 12) + (m[3].toLowerCase() === "pm" ? 12 : 0);
  return h > 23 || mm > 59 ? null : h * 60 + mm;
}
const ML_PERIOD = (h: number) => (h < 12 ? "രാവിലെ" : h < 16 ? "ഉച്ചയ്ക്ക്" : h < 20 ? "വൈകിട്ട്" : "രാത്രി");
const clock = (min: number, lang: Lang) => {
  const h = Math.floor(min / 60) % 24, m = min % 60;
  return `${((h + 11) % 12) + 1}${lang === "Malayalam" ? "." : ":"}${String(m).padStart(2, "0")}`;
};
const ampm = (min: number) => (Math.floor(min / 60) % 24 < 12 ? "am" : "pm");
/** One time slot: രാവിലെ 6.00 – 9.00 / 6:00 – 9:00 am. The end gets its own period word only when it is in the other half of the day. */
export function timeSlot(from: number, to: number | null, lang: Lang): string {
  if (lang === "Malayalam") {
    const p = ML_PERIOD(Math.floor(from / 60));
    if (to == null) return `${p} ${clock(from, lang)}`;
    const same = ampm(from) === ampm(to);
    return `${p} ${clock(from, lang)}${DASH}${same ? "" : `${ML_PERIOD(Math.floor(to / 60))} `}${clock(to, lang)}`;
  }
  if (to == null) return `${clock(from, lang)} ${ampm(from)}`;
  return ampm(from) === ampm(to) ? `${clock(from, lang)}${DASH}${clock(to, lang)} ${ampm(to)}` : `${clock(from, lang)} ${ampm(from)}${DASH}${clock(to, lang)} ${ampm(to)}`;
}
export const OR = " -or- ";
/** Every batch, each the given length, joined by " -or- "; one batch alone has no joiner. Without batches, the program's time. */
export function timeSlots(ctx: Pick<MsgCtx, "batches" | "timeFrom" | "timeTo">, lang: Lang, minutes?: number): string {
  const starts = ctx.batches.map(clockMinutes).filter((x): x is number => x != null);
  if (starts.length) return starts.map((s) => timeSlot(s, minutes ? s + minutes : null, lang)).join(OR);
  const a = clockMinutes(ctx.timeFrom), b = clockMinutes(ctx.timeTo);
  return a == null ? "" : timeSlot(a, b, lang);
}
/** The length of the first slot written in a pasted time text (രാവിലെ 6.00 – 9.00 → 180), to keep the batch length. */
export function slotLength(text: string): number | null {
  const first = text.split(OR)[0] ?? "";
  const m = /(\d{1,2})[.:](\d{2})\s*(am|pm)?\s*–\s*(?:(രാവിലെ|ഉച്ചയ്ക്ക്|വൈകിട്ട്|രാത്രി)\s*)?(\d{1,2})[.:](\d{2})\s*(am|pm)?/i.exec(first);
  if (!m) return null;
  const a = Number(m[1]) * 60 + Number(m[2]), b = Number(m[5]) * 60 + Number(m[6]);
  let len = (b % 720) - (a % 720);
  if (m[4] || (m[3] && m[7] && m[3].toLowerCase() !== m[7].toLowerCase())) len += 720;
  while (len <= 0) len += 720;
  return len;
}

const stripUrl = (u: string) => u.trim().replace(/^https?:\/\//i, "").replace(/\/$/, "");

/** The venue in the message's language: its name and address (the address alone when it already starts with the name). */
function venueLine(c: MsgCtx, lang: Lang): string {
  const n = (lang === "Malayalam" ? c.venueMl : c.venue).trim(), a = (lang === "Malayalam" ? c.addressMl : c.address).trim();
  return !a ? n : !n || a.startsWith(n) ? a : `${n}, ${a}`;
}

export type TagType = {
  label: string;                                   // shown in the menu and on the chip
  render: (ctx: MsgCtx, lang: Lang, param?: string) => string;
  params?: (text: string) => (string | undefined)[]; // the parameter choices to try when a pasted text is recognised
  optional?: boolean;                              // new tags of this type hide their line when empty
  marker?: boolean;                                // shows nothing; changes how its line behaves (Optional line)
};

/** Every tag type. A new type is one entry here. */
export const TAGS: Record<string, TagType> = {
  month: { label: "Batch month", render: (c, l) => (c.start ? monthName(ymd(c.start)[1], l) : "") },
  centre_name: { label: "Centre name", render: (c, l) => (l === "Malayalam" ? c.centreMl : c.centre) },
  dates: { label: "Dates", render: (c, l) => dateRange(c.start, c.end, l) },   // an earlier {dates:range} reads the same
  duration: { label: "Duration in words", render: (c, l) => (c.start ? durationWords(dayCount(c.start, c.end && c.end >= c.start ? c.end : c.start), l) : "") },
  times: { label: "Time slots", render: (c, l, p) => timeSlots(c, l, p ? Number(p) : undefined), params: (t) => { const n = slotLength(t); return n ? [String(n), undefined] : [undefined]; } },
  address: { label: "Venue address", render: (c, l) => venueLine(c, l) },
  link: { label: "Link", render: (c) => (c.link ? stripUrl(c.link) : "") },
  contacts: { label: "Contacts", render: (c) => c.contacts.filter(Boolean).join(", ") },
  map: { label: "Map link", render: (c) => c.map },
  program: { label: "Program", render: (c) => c.program },
  language: { label: "Program language", render: (c) => c.language },
  days: { label: "Number of days", render: (c) => (c.start ? String(dayCount(c.start, c.end && c.end >= c.start ? c.end : c.start)) : "") },
  pincode: { label: "Pincode", render: (c) => c.pincode },
  fee: { label: "Fee", render: (c) => c.fee },
  // Marks its line: the whole line disappears when any other tag on it has no value. It shows nothing itself.
  optional: { label: "Optional line", render: () => "", marker: true },
};
/** The types offered in Insert tag and Make this a tag. The other types stay readable in earlier messages. */
export const TAG_CHOICES = ["month", "centre_name", "dates", "duration", "times", "address", "map", "link", "contacts", "optional"].map((k) => ({ type: k, label: TAGS[k].label }));

/** Placeholder names of the earlier templates, read as today's tags. "" = a placeholder that never had a value: left out. */
export const ALIASES: Record<string, string> = {
  centre: "centre_name", venue: "address", date: "dates", date_range: "dates", daterange: "dates", contact: "contacts", url: "link", time: "times", programs: "", schedule: "",
};

export type Token = { type: string; param?: string; optional: boolean; raw: string; text?: string };
const TOKEN = /\{([a-z_]+)(?::([^{}?]*))?(\?)?\}/g;
export const tokenOf = (type: string, param?: string, optional = false) => `{${type}${param ? `:${param}` : ""}${optional ? "?" : ""}}`;
/** A body with every earlier placeholder name written as today's tag ({url} → {link}, {centre} → {centre_name}, ...). */
export const normalizeBody = (body: string) =>
  (body ?? "").replace(/\{([a-z_]+)((?::[^{}?]*)?)(\??)\}/g, (m, t: string, p: string, o: string) => (t in ALIASES ? (ALIASES[t] ? `{${ALIASES[t]}${p}${o}}` : "") : m));
/** An unrecognised #marker#, kept until a type is chosen; never saved. */
export const unknownToken = (text: string) => `{unknown:${encodeURIComponent(text)}}`;

export type Piece = { t: string } | { tok: Token };
/** One line of a body as text pieces and tags. */
export function pieces(line: string): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const m of line.matchAll(TOKEN)) {
    if (m.index! > at) out.push({ t: line.slice(at, m.index) });
    const tok: Token = { type: m[1], param: m[2] || undefined, optional: !!m[3], raw: m[0] };
    if (tok.type === "unknown") tok.text = decodeURIComponent(m[2] ?? "");
    out.push({ tok });
    at = m.index! + m[0].length;
  }
  if (at < line.length) out.push({ t: line.slice(at) });
  return out;
}

export type Seg = { t: string } | { tag: string; label: string; value: string; missing: boolean; optional: boolean };
export type Filled = { text: string; ready: boolean; missing: string[]; lines: Seg[][] };

/**
 * The message for one request. A line whose optional tag is empty is left out whole. A required tag without a value is never
 * dropped silently: it is listed in `missing` (ready is false) and written as `gap` (the preview shows it as a visible gap).
 */
export function fillMessage(body: string, ctx: MsgCtx, language: string, gap = ""): Filled {
  const lang = langOf(language);
  const missing: string[] = [];
  const lines: Seg[][] = [];
  for (const line of normalizeBody(body).replace(/\r\n/g, "\n").split("\n")) {
    const segs: Seg[] = [];
    const ps = pieces(line);
    const optLine = ps.some((p) => "tok" in p && TAGS[p.tok.type]?.marker);
    let drop = false;
    const lineMissing: string[] = [];
    for (const p of ps) {
      if ("t" in p) { segs.push({ t: p.t }); continue; }
      const def = TAGS[p.tok.type];
      if (def?.marker) continue;
      const value = def ? def.render(ctx, lang, p.tok.param).trim() : "";
      if (!value && def && (p.tok.optional || optLine)) { drop = true; break; }
      const empty = !value && !(ctx.online && (p.tok.type === "map" || p.tok.type === "pincode"));   // nothing is missing there for an online program
      if (empty) lineMissing.push(def ? def.label : p.tok.type === "unknown" ? `Unknown tag: ${p.tok.text}` : `Unknown tag: ${p.tok.type}`);
      segs.push({ tag: p.tok.type, label: def?.label ?? "Unknown tag", value: empty ? gap : value, missing: empty, optional: p.tok.optional || optLine });
    }
    if (!drop) { lines.push(segs); missing.push(...lineMissing); }
  }
  const text = lines.map((l) => l.map((s) => ("t" in s ? s.t : s.value)).join("")).join("\n");
  return { text, ready: missing.length === 0, missing, lines };
}

/** The type and parameter whose value for one of the sample requests is exactly this text (or starts it, when `prefix`). */
function recognise(text: string, samples: MsgCtx[], lang: Lang, prefix: boolean): { tok: string; rest: string; len: number } | null {
  let best: { tok: string; rest: string; len: number } | null = null;
  for (const [type, def] of Object.entries(TAGS)) {
    for (const param of def.params ? def.params(text) : [undefined]) {
      for (const c of samples) {
        const v = def.render(c, lang, param).trim();
        if (!v) continue;
        if (!prefix && v === text.trim()) return { tok: tokenOf(type, param, !!def.optional), rest: "", len: v.length };
        if (prefix && text.startsWith(v) && v.length < text.length && (!best || v.length > best.len)) best = { tok: tokenOf(type, param, !!def.optional), rest: text.slice(v.length), len: v.length };
      }
    }
  }
  return best;
}

const ANY_MONTH = new RegExp(`^(${[...MONTHS.English, ...MONTHS.Malayalam].join("|")})$`, "i");
const HAS_MONTH = new RegExp(`(${[...MONTHS.English, ...MONTHS.Malayalam].join("|")})`, "i");
/** When no sample request has this value: the type its shape says (a month, a date range, numbers, a link, times, days). */
function guess(text: string): string | null {
  const t = text.trim();
  // only when the whole marked text has that shape; anything with other words in it stays an unknown chip
  const slot = "(?:(?:രാവിലെ|ഉച്ചയ്ക്ക്|വൈകിട്ട്|രാത്രി|morning|evening)\\s*)?\\d{1,2}[.:]\\d{2}(?:\\s*[ap]m)?(?:\\s*[–-]\\s*(?:(?:രാവിലെ|ഉച്ചയ്ക്ക്|വൈകിട്ട്|രാത്രി)\\s*)?\\d{1,2}[.:]\\d{2}(?:\\s*[ap]m)?)?";
  const M = `(?:${[...MONTHS.English, ...MONTHS.Malayalam].join("|")})`;
  if (ANY_MONTH.test(t)) return tokenOf("month");
  if (new RegExp(`^${slot}(?:\\s*-or-\\s*${slot})*$`, "i").test(t)) { const n = slotLength(t); return tokenOf("times", n ? String(n) : undefined); }
  if (new RegExp(`^(?:[\\d\\s,–-]|${M}|to|മുതൽ|വരെ)+$`, "i").test(t) && HAS_MONTH.test(t) && /\d/.test(t)) return tokenOf("dates");
  if (/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(t)) return tokenOf("link");
  if (/^[+\d][\d\s,/-]{8,}$/.test(t)) return tokenOf("contacts");
  if (/^\S+\s+(ദിവസം|days?)$/i.test(t)) return tokenOf("duration");
  return null;
}

/** Pasted text: each #text# becomes a tag (the # marks go). The type is the one whose value for a sample request is that text;
 *  a marked text that only starts with a value keeps the rest as plain text (a whole optional line, for example). Unrecognised
 *  marks become unknown tags, to be given a type before saving. */
export function fromMarked(text: string, samples: MsgCtx[], language: string): string {
  const lang = langOf(language);
  return (text ?? "").replace(/\r\n/g, "\n").replace(/#([^#\n]+)#/g, (_m, inner: string) => {
    const exact = recognise(inner, samples, lang, false);
    if (exact) return exact.tok;
    // the whole text's shape (a date range, times, a number) before a value that only starts it (the month of a date)
    const g = guess(inner);
    if (g) return g;
    const pre = recognise(inner, samples, lang, true);
    return pre ? pre.tok + pre.rest : unknownToken(inner);
  });
}

/** What has to be fixed before saving: unknown tags and # marks without a partner. */
export function problems(body: string): string[] {
  const out: string[] = [];
  normalizeBody(body).split("\n").forEach((line, i) => {
    for (const p of pieces(line)) {
      if ("t" in p) { if (p.t.includes("#")) out.push(`Line ${i + 1}: a # mark without its closing #`); continue; }
      if (p.tok.type === "unknown") out.push(`Line ${i + 1}: “${p.tok.text}” is not a tag yet. Tap it to choose its type.`);
      else if (!TAGS[p.tok.type]) out.push(`Line ${i + 1}: unknown tag {${p.tok.type}}`);
    }
  });
  return out;
}
/** The tag types a body uses, in order, once each. */
export const tagsInUse = (body: string) => [...new Set([...normalizeBody(body).matchAll(TOKEN)].map((m) => m[1]).filter((t) => t !== "unknown"))];

/* ---------- requests, variants and resolution ---------- */

type Rel<T> = T | T[] | null | undefined;
const one = <T,>(x: Rel<T>): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
const str = (v: unknown) => (v == null ? "" : String(v).trim());
/** A message's name, "Program · Variant · Language", with a part left out when it repeats the one before it ("Ashram Visit · Malayalam"). */
export const messageName = (...parts: (string | null | undefined)[]) => {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  return parts.map(str).filter(Boolean).filter((x, i, all) => !i || !same(x, all[i - 1])).join(" · ");
};
export const programKey = (n: string | null | undefined) => str(n).replace(/\s*\(Private institution\)\s*$/i, "");

export type MsgRequest = {
  program_name: string; language: string | null; start_date: string | null; end_date: string | null; details: Record<string, unknown> | null; online?: boolean;
  cities?: Rel<{ name: string; name_ml?: string | null }>;
  venues?: Rel<{ name?: string | null; name_ml?: string | null; address?: string | null; address_ml?: string | null; pincode?: string | null; google_maps_url?: string | null }>;
};
export function messageContext(r: MsgRequest): MsgCtx {
  const d = r.details ?? {};
  const c = one(r.cities), v = one(r.venues);
  return {
    program: programKey(r.program_name), language: str(r.language), start: r.start_date, end: r.end_date ?? r.start_date,
    batches: Array.isArray(d.batches) ? (d.batches as unknown[]).map(str).filter(Boolean) : [],
    timeFrom: str(d.timeFrom), timeTo: str(d.timeTo), time: str(d.time),
    centre: str(c?.name), centreMl: str(c?.name_ml), place: str(d.place),
    venue: str(v?.name) || str(d.venueText), venueMl: str(v?.name_ml) || str(d.venueMl),
    address: str(v?.address), addressMl: str(v?.address_ml),
    pincode: str(d.pincode) || str(v?.pincode), map: str(d.map) || str(v?.google_maps_url),
    link: str(d.shortLink) || str(d.regLink), contacts: [str(d.contact1), str(d.contact2)].filter(Boolean), fee: str(d.fee),
    ...(r.online ? { online: true, venue: "Online", venueMl: "Online", address: "", addressMl: "", pincode: "", map: "" } : {}),
  };
}

export type Variant = { id: string; program_name: string | null; days: number | null; language: string | null; label?: string | null };
export type Template = { id?: string; program_name: string | null; label_id: string | null; language: string | null; body: string; active?: boolean | null };

/** The variant (a Plan label of the program, from Settings) that fits a request: same program, the days and language when the label says them. */
export function variantFor(r: Pick<MsgRequest, "program_name" | "language" | "start_date" | "end_date">, variants: Variant[]): Variant | null {
  const prog = programKey(r.program_name);
  const n = r.start_date ? dayCount(r.start_date, r.end_date && r.end_date >= r.start_date ? r.end_date : r.start_date) : 0;
  const fit = variants.filter((v) => programKey(v.program_name) === prog && (!v.days || v.days === n) && (!v.language || v.language === r.language));
  return fit.sort((a, b) => Number(!!b.days) + Number(!!b.language) - Number(!!a.days) - Number(!!a.language))[0] ?? null;
}

/** The message for a request in one language: the variant's own, else the whole program's, else none. */
export function resolveTemplate(r: Pick<MsgRequest, "program_name" | "language" | "start_date" | "end_date">, language: string, templates: Template[], variants: Variant[]): Template | null {
  const prog = programKey(r.program_name);
  const lang = langOf(language);
  const live = templates.filter((t) => t.active !== false && programKey(t.program_name) === prog && langOf(t.language) === lang && str(t.body));
  const v = variantFor(r, variants);
  return (v && live.find((t) => t.label_id === v.id)) || live.find((t) => !t.label_id) || null;
}
/** The languages a request has a message in (English first). */
export const languagesFor = (r: Pick<MsgRequest, "program_name" | "language" | "start_date" | "end_date">, templates: Template[], variants: Variant[]) =>
  LANGS.filter((l) => !!resolveTemplate(r, l, templates, variants));

/** Built-in sample for the preview when a variant has no real request yet. */
export const SAMPLE: MsgCtx = {
  program: "Inner Engineering", language: "Malayalam", start: "2027-01-20", end: "2027-01-26",
  batches: ["6:00 am", "6:00 pm"], timeFrom: "", timeTo: "", time: "",
  centre: "Thrissur", centreMl: "തൃശ്ശൂർ", place: "",
  venue: "Isha Place", venueMl: "ഈശ പ്ലേസ്",
  address: "Isha Place, Thrippakulam Lane, Near Jubilee Mission Hospital, Thrissur",
  addressMl: "ഈശ പ്ലേസ്, തൃപ്പാകുളം ലെയിൻ, ജൂബിലി മിഷൻ ഹോസ്പിറ്റലിന് സമീപം, തൃശ്ശൂർ",
  pincode: "", map: "", link: "https://isha.co/thrissur", contacts: ["9539308711", "9037785456"], fee: "",
};
