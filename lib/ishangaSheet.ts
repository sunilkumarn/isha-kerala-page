/**
 * The Ishanga calendar sheet, read as plain values: pure functions with no imports, so they run the same on the server,
 * in the browser and in the tests (tests/ishanga-calendar.test.mjs).
 *
 * Layout: dates in one column (A), the weekday next to it, then one pair of columns per Ishanga.
 * A header row has the Ishanga's name, merged over the pair (so only the first column of the pair has it);
 * the row under it says Program / Place. Data starts at first_data_row. Dates arrive as serial numbers (SERIAL_NUMBER).
 */

export type Cell = string | number | boolean | null | undefined;
export type Grid = Cell[][];
export type Layout = { tab_name: string; names_row: number | null; subheader_row: number | null; first_data_row: number; date_col: string };
export type SheetCol = { first_col: number; heading: string };   // first_col is 1-based (C = 3)
export type SheetEntry = { teacher_id: string; entry_date: string; program_text: string; place_text: string };
export type PlaceKind = "centre" | "not_a_centre" | "ignore";
export type PlaceMap = Record<string, { kind: PlaceKind; city_id: string | null }>;

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const text = (c: Cell): string => (c === null || c === undefined || typeof c === "boolean" ? "" : String(c)).replace(/\s+/g, " ").trim();
const at = (g: Grid, row1: number, col1: number): Cell => g[row1 - 1]?.[col1 - 1];

/** The sheet id from a full link, or the id itself; empty when it is neither. */
export function sheetIdFrom(link: string): string {
  const s = link.trim();
  const m = /\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/.exec(s);
  return m ? m[1] : /^[a-zA-Z0-9_-]{20,}$/.test(s) ? s : "";
}

/** Column letters to a 1-based number and back: A = 1, Z = 26, AA = 27. */
export function colNumber(letters: string): number {
  const s = letters.trim().toUpperCase();
  if (!/^[A-Z]{1,3}$/.test(s)) return 0;
  return s.split("").reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);
}
export function colLetters(n: number): string {
  let s = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

/** A sheet serial number (days since 30 Dec 1899) to YYYY-MM-DD, or null when the cell is not a date. */
export function serialToIso(c: Cell): string | null {
  if (typeof c !== "number" || !Number.isFinite(c) || c < 20000 || c > 80000) return null;   // 20000 = 1954, 80000 = 2119
  return new Date(Date.UTC(1899, 11, 30) + Math.floor(c) * 86400000).toISOString().slice(0, 10);
}
export const dayMon = (iso: string) => { const p = iso.split("-"); return `${+p[2]} ${MON[+p[1] - 1]}`; };

/** Names and places compared without case, spaces or punctuation: "Ebin baby" = "Ebin Baby", "I.Y.C" = "IYC". */
export const normName = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "");
/** The key a place is saved under in the place map. */
export const placeKey = (s: string) => normName(s);

const isLabel = (c: Cell, word: string) => text(c).toLowerCase() === word;

/** Finds the Program / Place row in the top of the sheet; the names are in the row above it. Rows are 1-based. */
export function detectHeaderRows(g: Grid, maxRows = 30): { names_row: number; subheader_row: number } | null {
  for (let r = 2; r <= Math.min(maxRows, g.length); r++) {
    const row = g[r - 1] ?? [];
    for (let c = 0; c < row.length - 1; c++) if (isLabel(row[c], "program") && isLabel(row[c + 1], "place")) return { names_row: r - 1, subheader_row: r };
  }
  return null;
}

/** The column pairs: every Program / Place pair in the sub-header row, with the name above it (merged cells give it in the first column only). */
export function readColumns(g: Grid, namesRow: number, subRow: number): SheetCol[] {
  const sub = g[subRow - 1] ?? [];
  const out: SheetCol[] = [];
  for (let c = 1; c < sub.length; c++) {
    if (!isLabel(sub[c - 1], "program") || !isLabel(sub[c], "place")) continue;
    const heading = text(at(g, namesRow, c)) || text(at(g, namesRow, c + 1));
    out.push({ first_col: c, heading });
  }
  return out;
}

/** What the mapping was confirmed against: the layout fields and every heading with its column. Saved as readable JSON so a change can be described. */
export function fingerprint(l: Layout, cols: SheetCol[]): string {
  return JSON.stringify({ tab: l.tab_name.trim(), names: l.names_row, sub: l.subheader_row, first: l.first_data_row, date: l.date_col.trim().toUpperCase(), cols: cols.map((c) => [c.first_col, c.heading]) });
}

/** Plain lines saying what differs between two fingerprints; empty when they are the same. */
export function fingerprintChanges(oldFp: string | null | undefined, newFp: string): string[] {
  if (!oldFp) return ["The mapping has not been confirmed yet."];
  if (oldFp === newFp) return [];
  type F = { tab: string; names: number; sub: number; first: number; date: string; cols: [number, string][] };
  let a: F, b: F;
  try { a = JSON.parse(oldFp) as F; b = JSON.parse(newFp) as F; } catch { return ["The sheet layout changed."]; }
  const out: string[] = [];
  if (a.tab !== b.tab) out.push(`Tab: was ${a.tab}, now ${b.tab}`);
  if (a.names !== b.names) out.push(`Names row: was ${a.names}, now ${b.names}`);
  if (a.sub !== b.sub) out.push(`Program/Place row: was ${a.sub}, now ${b.sub}`);
  if (a.first !== b.first) out.push(`First data row: was ${a.first}, now ${b.first}`);
  if (a.date !== b.date) out.push(`Date column: was ${a.date}, now ${b.date}`);
  const am = new Map(a.cols), bm = new Map(b.cols);
  for (const [c, h] of a.cols) {
    if (!bm.has(c)) out.push(`Columns ${colLetters(c)}–${colLetters(c + 1)} (${h || "no name"}) are gone`);
    else if (bm.get(c) !== h) out.push(`Columns ${colLetters(c)}–${colLetters(c + 1)}: was ${h || "no name"}, now ${bm.get(c) || "no name"}`);
  }
  for (const [c, h] of b.cols) if (!am.has(c)) out.push(`New columns ${colLetters(c)}–${colLetters(c + 1)}: ${h || "no name"}`);
  return out.length ? out : ["The sheet layout changed."];
}

/** Every data row: its date and, for each mapped column pair, the program and place text as written (not parsed).
 *  Rows whose date cell holds something that is not a date are skipped and counted; fully empty rows are ignored. */
export function parseEntries(g: Grid, l: Layout, mapped: { first_col: number; teacher_id: string }[], fromIso?: string): { entries: SheetEntry[]; dates: string[]; skipped: number } {
  const dc = colNumber(l.date_col) || 1;
  const byKey = new Map<string, SheetEntry>();
  const dates = new Set<string>();
  let skipped = 0;
  for (let r = Math.max(1, l.first_data_row); r <= g.length; r++) {
    const row = g[r - 1] ?? [];
    const d = serialToIso(row[dc - 1]);
    if (!d) { if (row.some((c) => text(c) !== "")) skipped++; continue; }
    if (fromIso && d < fromIso) continue;
    dates.add(d);
    for (const m of mapped) {
      const program_text = text(row[m.first_col - 1]);
      const place_text = text(row[m.first_col]);
      const k = `${m.teacher_id}|${d}`;
      if (!program_text && !place_text) { byKey.delete(k); continue; }   // blank: no entry (a repeated date row later in the sheet wins)
      byKey.set(k, { teacher_id: m.teacher_id, entry_date: d, program_text, place_text });
    }
  }
  return { entries: Array.from(byKey.values()), dates: Array.from(dates).sort(), skipped };
}

/** Distinct place texts in the data rows of the given column pairs, keyed by placeKey. */
export function distinctPlaces(g: Grid, l: Layout, cols: { first_col: number }[]): { key: string; text: string }[] {
  const dc = colNumber(l.date_col) || 1;
  const m = new Map<string, string>();
  for (let r = Math.max(1, l.first_data_row); r <= g.length; r++) {
    const row = g[r - 1] ?? [];
    if (!serialToIso(row[dc - 1])) continue;
    for (const c of cols) { const t = text(row[c.first_col]); const k = placeKey(t); if (k && !m.has(k)) m.set(k, t); }
  }
  return Array.from(m, ([key, t]) => ({ key, text: t })).sort((a, b) => a.text.localeCompare(b.text));
}

export type Change = { teacher_id: string; entry_date: string; was: { program: string; place: string } | null; now: { program: string; place: string } | null };

/** A stored day with the app's own mark (SQL 202). edited_in_app: a person changed or removed it in the app, so the sheet no longer decides it. */
export type StoredEntry = SheetEntry & { edited_in_app?: boolean | null };
/** A day the app decides and the sheet says something else about: shown in the sync review, never changed. app or sheet null: nothing there. */
export type Kept = { teacher_id: string; entry_date: string; app: { program: string; place: string } | null; sheet: { program: string; place: string } | null };

/** What differs between the stored entries and the sheet, for the dates the sheet has. A cell that became blank is a change (the row is deleted).
 *  Only dates present in `dates` are compared, so a stored date the sheet no longer lists is left alone. A day edited in the app is never an
 *  upsert, a delete or a change: when the sheet says something else it is listed in kept. A stored blank day counts as nothing there. */
export function diffEntries(stored: StoredEntry[], fresh: SheetEntry[], dates: string[], teacherIds: string[]): { upserts: SheetEntry[]; deletes: { teacher_id: string; entry_date: string }[]; changes: Change[]; kept: Kept[] } {
  const inDates = new Set(dates), teachers = new Set(teacherIds);
  const old = new Map(stored.filter((s) => inDates.has(s.entry_date) && teachers.has(s.teacher_id)).map((s) => [`${s.teacher_id}|${s.entry_date}`, s]));
  const now = new Map(fresh.filter((s) => teachers.has(s.teacher_id)).map((s) => [`${s.teacher_id}|${s.entry_date}`, s]));
  const upserts: SheetEntry[] = [], deletes: { teacher_id: string; entry_date: string }[] = [], changes: Change[] = [], kept: Kept[] = [];
  const said = (e: SheetEntry) => (e.program_text.trim() || e.place_text.trim() ? { program: e.program_text, place: e.place_text } : null);
  for (const [k, n] of now) {
    const o = old.get(k);
    if (o && o.program_text === n.program_text && o.place_text === n.place_text) continue;
    if (o?.edited_in_app) { kept.push({ teacher_id: n.teacher_id, entry_date: n.entry_date, app: said(o), sheet: said(n) }); continue; }
    upserts.push(n);
    changes.push({ teacher_id: n.teacher_id, entry_date: n.entry_date, was: o ? said(o) : null, now: { program: n.program_text, place: n.place_text } });
  }
  for (const [k, o] of old) {
    if (now.has(k)) continue;
    if (o.edited_in_app) { if (said(o)) kept.push({ teacher_id: o.teacher_id, entry_date: o.entry_date, app: said(o), sheet: null }); continue; }
    if (!said(o)) continue;   // blank here and in the sheet
    deletes.push({ teacher_id: o.teacher_id, entry_date: o.entry_date });
    changes.push({ teacher_id: o.teacher_id, entry_date: o.entry_date, was: { program: o.program_text, place: o.place_text }, now: null });
  }
  changes.sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.teacher_id.localeCompare(b.teacher_id));
  kept.sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.teacher_id.localeCompare(b.teacher_id));
  return { upserts, deletes, changes, kept };
}

/** "Training at IYC", "Break", "Pandalam", or "blank". */
export const entryText = (e: { program: string; place: string } | null) => (!e ? "blank" : e.program && e.place ? `${e.program} at ${e.place}` : e.program || e.place);

/** One change in a few words: the place when it moved, otherwise the program. */
export function describeChange(c: Pick<Change, "was" | "now">): string {
  const { was, now } = c;
  if (!was) return `was blank, now ${entryText(now)}`;
  if (!now) return `was ${entryText(was)}, now blank`;
  if (was.place && now.place && placeKey(was.place) !== placeKey(now.place)) return `was ${was.place}, now ${now.place}`;
  return `was ${entryText(was)}, now ${entryText(now)}`;
}

// ---------- Suggestions (names, places) ----------

/** Edit distance, small strings only. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = t;
    }
  }
  return prev[b.length];
}

/** The teacher whose name matches the heading, ignoring case and spaces; null when none or more than one. */
export function suggestTeacher(heading: string, teachers: { id: string; name: string }[]): string | null {
  const k = normName(heading);
  if (!k) return null;
  const hit = teachers.filter((t) => normName(t.name) === k);
  return hit.length === 1 ? hit[0].id : null;
}

/** The centre a place text most likely means: exact on the name (without a bracketed part) or slug, else a small spelling difference
 *  (one letter for short names, two for long ones). Null when nothing is close or two centres are equally close. */
export function suggestCentre(place: string, centres: { id: string; name: string; slug?: string | null }[]): string | null {
  const k = placeKey(place);
  if (k.length < 3) return null;
  const keys = centres.map((c) => ({ id: c.id, ks: Array.from(new Set([placeKey(c.name.replace(/\(.*?\)/g, "")), placeKey(c.name), placeKey(c.slug ?? "")].filter(Boolean))) }));
  const exact = keys.filter((c) => c.ks.includes(k));
  if (exact.length) return exact.length === 1 ? exact[0].id : null;
  const limit = k.length >= 8 ? 2 : k.length >= 5 ? 1 : 0;
  if (!limit) return null;
  let best = Infinity, ids: string[] = [];
  for (const c of keys) {
    const d = Math.min(...c.ks.map((x) => editDistance(k, x)));
    if (d < best) { best = d; ids = [c.id]; } else if (d === best) ids.push(c.id);
  }
  return best <= limit && ids.length === 1 ? ids[0] : null;
}

/** The matched places, and every centre by its own name (with or without its bracketed part) or short name: a sheet place written exactly like a
 *  centre is that centre without being matched on the sync screen. What is matched there always wins. A name two centres share is left out. */
export function withCentres(places: PlaceMap, centres: { id: string; name: string; short_name?: string | null }[]): PlaceMap {
  const own = new Map<string, Set<string>>();
  for (const c of centres) for (const n of [c.name, c.name.replace(/\(.*?\)/g, ""), c.short_name ?? ""]) {
    const k = placeKey(n);
    if (k) own.set(k, (own.get(k) ?? new Set<string>()).add(c.id));
  }
  const out: PlaceMap = {};
  for (const [k, ids] of own) if (ids.size === 1) out[k] = { kind: "centre", city_id: [...ids][0] };
  return { ...out, ...places };
}

// ---------- Allotting suggestions ----------

export type SheetState = { kind: "here" | "blank" | "other" | "none"; note?: string };

/** What the sheet says about one Ishanga for the request's dates: at the request's centre on every date ("here"),
 *  blank on every date, or something else (with a short note such as "Busy: Training at IYC on 3 Jan").
 *  "none" when this Ishanga is not mapped to the sheet, so the sheet says nothing about them. */
export function sheetState(dates: string[], entries: { entry_date: string; program_text: string; place_text: string }[], cityId: string, places: PlaceMap, mapped: boolean): SheetState {
  if (!mapped || !dates.length) return { kind: "none" };
  const by = new Map(entries.map((e) => [e.entry_date, e]));
  let here = 0, blank = 0;
  const busy: string[] = [];
  for (const d of dates) {
    const e = by.get(d);
    if (!e || (!e.program_text && !e.place_text)) { blank++; continue; }
    const p = places[placeKey(e.place_text)];
    if (p && p.kind === "centre" && p.city_id === cityId) { here++; continue; }
    busy.push(`${entryText({ program: e.program_text, place: e.place_text })} on ${dayMon(d)}`);
  }
  if (here === dates.length) return { kind: "here" };
  if (blank === dates.length) return { kind: "blank" };
  if (busy.length) return { kind: "other", note: `Busy: ${busy[0]}${busy.length > 1 ? ` (+${busy.length - 1} more day${busy.length > 2 ? "s" : ""})` : ""}` };
  return { kind: "other", note: `At this centre on ${here} of ${dates.length} days, blank on the rest` };
}

export type PickGroup = "here" | "this" | "free" | "differ" | "busy" | "else" | "taken";
/** The order the groups are shown in. */
export const PICK_ORDER: PickGroup[] = ["here", "this", "free", "differ", "busy", "else", "taken"];

/** Puts one Ishanga in a group from the app's own plan, the sheet, and any confirmed request on those dates.
 *  When the app's plan and the sheet disagree, both are shown and neither wins ("differ"). Nothing is chosen for anyone. */
export function pickGroup(app: { kind: "this" | "else" | "none"; note?: string }, sheet: SheetState, takenBy?: string | null): { group: PickGroup; note?: string } {
  if (takenBy) return { group: "taken", note: takenBy };
  if (sheet.kind === "none") return app.kind === "this" ? { group: "this" } : app.kind === "else" ? { group: "else", note: app.note } : { group: "free" };
  if (app.kind === "none") return sheet.kind === "here" ? { group: "here" } : sheet.kind === "blank" ? { group: "free" } : { group: "busy", note: sheet.note };
  if (app.kind === "this") return sheet.kind === "other" ? { group: "differ", note: `Plan: this program · Sheet: ${sheet.note}` } : { group: "this" };
  // The app plans something else.
  if (sheet.kind === "here") return { group: "differ", note: `Plan: ${app.note ?? "another program"} · Sheet: at this centre` };
  return { group: "else", note: sheet.kind === "other" ? `${app.note ?? "A plan"} · Sheet: ${sheet.note?.replace(/^Busy: /, "")}` : app.note };
}

// ---------- The sheet against the app's own plans ----------

/** Labels compared without case or extra spaces. */
export const normLabel = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/** The plan_labels.kind value shown as "Centre asks" on the Plan labels screen (the others are "r" Regional or central and "o" Other). */
export const CENTRE_ASKS = "c";

/** The key a sheet text and a plan label are matched by: lower case, every space removed, full-width and curly brackets as ( and ). */
export const sheetKey = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, "").replace(/[{\uFF5B]/g, "(").replace(/[}\uFF5D]/g, ")");

/** What the sheet matching needs of a plan label: its name, and its kind to choose between labels of the same name. */
export type SheetLabel = { name: string; kind?: string | null };

/** The plan label a sheet entry is, or null when it matches none. The one matching used everywhere a sheet entry meets a label.
 *  1) A label named "<program> (<place>)", with the place as written in the sheet (for example "Satsang" + "Online" is "Satsang (Online)").
 *  2) Otherwise a label named "<program>".
 *  Both sides are compared by sheetKey: no case, no spaces at all, full-width or curly brackets read as ( ). So "Satsang(Online)",
 *  "satsang ( online )" and "SATSANG (ONLINE)" are all "Satsang" + "Online", and "Free Intro/Eng" is "Free Intro / Eng".
 *  When several labels match, one that is not Centre asks wins, then the first by name. */
export function matchSheetLabel<L extends SheetLabel>(program: string, place: string, labels: L[]): L | null {
  const prog = sheetKey(program ?? ""), pl = sheetKey(place ?? "");
  if (!prog) return null;
  const pick = (k: string): L | null => {
    const m = labels.filter((l) => sheetKey(l.name) === k);
    if (!m.length) return null;
    const sorted = [...m].sort((a, b) => a.name.localeCompare(b.name));
    return sorted.find((l) => l.kind !== CENTRE_ASKS) ?? sorted[0];
  };
  return (pl ? pick(`${prog}(${pl})`) : null) ?? pick(prog);
}

export type DayMark = { kind: "differs" | "missing"; label: boolean; place: boolean };

/** One Ishanga on one day that has an app plan or an assigned request, against the sheet. Null when they agree (nothing is marked).
 *  - Blank in the sheet: "missing" when the date is inside the range the sync covers, otherwise nothing.
 *  - Label: the sheet's program text must be the app item's expected label. A text that matches no plan label differs.
 *    When the expected label is not known (null), only the place is compared.
 *  - Place: only when the sheet has a place and the app item a centre. "Not a centre", or another centre, differs. "Ignore" is skipped. A place not
 *    matched to a centre yet differs too, unless it is written like one of appPlaces (the app item's own centre and place names). */
export function compareDay(o: {
  sheet: { program_text: string; place_text: string } | null | undefined;
  covered: boolean;
  expectedLabel: string | null;
  appCityId: string | null;
  labels: SheetLabel[];
  places: PlaceMap;
  appPlaces?: (string | null | undefined)[];
}): DayMark | null {
  const s = o.sheet;
  if (!s || (!s.program_text.trim() && !s.place_text.trim())) return o.covered ? { kind: "missing", label: false, place: false } : null;
  let label = false, place = false;
  if (o.expectedLabel !== null) {
    const m = matchSheetLabel(s.program_text, s.place_text, o.labels);
    label = !m || normLabel(m.name) !== normLabel(o.expectedLabel);
  }
  const pk = placeKey(s.place_text), p = pk ? o.places[pk] : undefined;
  if (pk && !p && o.appCityId) place = !(o.appPlaces ?? []).some((x) => placeKey(x ?? "") === pk);
  if (p && o.appCityId && p.kind !== "ignore") place = p.kind === "not_a_centre" || (p.kind === "centre" && !!p.city_id && p.city_id !== o.appCityId);
  return label || place ? { kind: "differs", label, place } : null;
}

// ---------- How a sheet entry is drawn on the calendar ----------

/** The calendar's own default label colour, used for a sheet text that matches no plan label. */
export const NEUTRAL_CHIP = "#E6E6E6";

export type SheetChip = { label: string; place: string; colour: string; matched: boolean; kind?: string | null; program?: string | null };

/** A centre as the app names it: the optional short name (cities.short_name), else its full name. */
export type CityName = { name: string; short_name?: string | null };

/** How a sheet place is shown everywhere (calendar, details, messages): mapped to a centre, the centre's short name if set, else its name;
 *  "Not a centre", ignored or not mapped yet, the sheet's own text. */
export function placeText(raw: string, places: PlaceMap, cities: Record<string, CityName>): string {
  const t = raw.trim();
  if (!t) return "";
  const pm = places[placeKey(t)];
  const c = pm && pm.kind === "centre" && pm.city_id ? cities[pm.city_id] : undefined;
  return c ? (c.short_name ?? "").trim() || c.name : t;
}

/** A sheet entry as a plan chip. Line 1: the matched plan label's own name, or the raw sheet text (neutral grey) when it matches none.
 *  Line 2: the place, by placeText. Null for a blank entry. */
export function sheetChip(e: { program_text: string; place_text: string } | null | undefined, labels: { name: string; colour: string; kind?: string | null; program?: string | null }[], places: PlaceMap, cities: Record<string, CityName>): SheetChip | null {
  if (!e) return null;
  const prog = e.program_text.trim(), rawPlace = e.place_text.trim();
  if (!prog && !rawPlace) return null;
  const lab = prog ? matchSheetLabel(prog, rawPlace, labels) : null;
  const place = placeText(rawPlace, places, cities);
  if (!prog) return { label: place, place: "", colour: NEUTRAL_CHIP, matched: false };
  return lab ? { label: lab.name, place, colour: lab.colour, matched: true, kind: lab.kind ?? null, program: lab.program ?? "" } : { label: prog, place, colour: NEUTRAL_CHIP, matched: false };
}

/** What one cell shows. "app": only the app chip (it agrees with the sheet, or the sheet says nothing there).
 *  "sheet": only the sheet chip. "both": the two chips with Sheet / App tags, marked as differing. "missing": the app chip, marked "Not in the sheet". */
export function cellView(hasApp: boolean, mark: DayMark | null | undefined, hasSheet: boolean): "none" | "app" | "sheet" | "both" | "missing" {
  if (hasApp) return !mark ? "app" : mark.kind === "differs" && hasSheet ? "both" : "missing";
  return hasSheet ? "sheet" : "none";
}

// ---------- Words for the sync's messages and the details strip ----------

export type ShowCtx = { labels: SheetLabel[]; places: PlaceMap; cities: Record<string, CityName> };

/** An entry in words: the plan label's own name (or the sheet text) "at" the place by placeText. Empty for a blank entry. */
export function entryWords(e: { program: string; place: string } | null | undefined, ctx: ShowCtx): string {
  if (!e) return "";
  const p = e.program.trim();
  const label = p ? matchSheetLabel(p, e.place, ctx.labels)?.name ?? p : "";
  const place = placeText(e.place, ctx.places, ctx.cities);
  return label && place ? `${label} at ${place}` : label || place;
}

/** One change in words: "was not planned in the app" when there was no entry before, "now not planned in the sheet" when it became blank. */
export function changeWords(c: Pick<Change, "was" | "now">, ctx: ShowCtx): string {
  const was = entryWords(c.was, ctx), now = entryWords(c.now, ctx);
  return `${was ? `was ${was}` : "was not planned in the app"}, ${now ? `now ${now}` : "now not planned in the sheet"}`;
}

/** " (Mavelikara is a different centre)" only when the new place is mapped to a real centre other than the request's. Nothing for "Not a centre". */
export function centreRemark(now: { place: string } | null | undefined, requestCityId: string, ctx: ShowCtx): string {
  const t = now?.place.trim() ?? "";
  const pm = t ? ctx.places[placeKey(t)] : undefined;
  if (!pm || pm.kind !== "centre" || !pm.city_id || pm.city_id === requestCityId) return "";
  return ` (${placeText(t, ctx.places, ctx.cities)} is a different centre)`;
}

/** Dates as runs of consecutive days: "6–12 Jan", "30 Dec–5 Jan", "3 Jan", separate runs joined by commas. */
export function dateRuns(dates: string[]): string {
  const ds = Array.from(new Set(dates)).sort();
  const ms = (d: string) => { const [y, m, x] = d.split("-").map(Number); return Date.UTC(y, m - 1, x); };
  const runs: [string, string][] = [];
  for (const d of ds) {
    const last = runs[runs.length - 1];
    if (last && ms(d) - ms(last[1]) === 86400000) last[1] = d; else runs.push([d, d]);
  }
  return runs.map(([a, b]) => dayRange(a, b)).join(", ");
}

/** One run of days: "14 Jan", "2–5 Jan", or across months "30 Dec–2 Jan". */
export function dayRange(a: string, b: string): string {
  if (a === b) return dayMon(a);
  const [, ma] = a.split("-"), [, mb] = b.split("-");
  return ma === mb && a.slice(0, 4) === b.slice(0, 4) ? `${+a.slice(8)}–${dayMon(b)}` : `${dayMon(a)}–${dayMon(b)}`;
}

export type ChangeRun<T> = { from: string; to: string; range: string; item: T };
export type ChangeGroup<T> = { teacher_id: string; who: string; runs: ChangeRun<T>[] };

/** The sync review's rows: changes grouped by Ishanga (by name), and inside each, one row per run of consecutive days with the same change
 *  (same key). Groups by name, runs by date. A gap, or a different change, starts a new run. */
export function changeGroups<T extends { teacher_id: string; who: string; date: string }>(items: T[], key: (x: T) => string): ChangeGroup<T>[] {
  const byT = new Map<string, T[]>();
  for (const x of items) byT.set(x.teacher_id, [...(byT.get(x.teacher_id) ?? []), x]);
  const ms = (d: string) => { const [y, m, x] = d.split("-").map(Number); return Date.UTC(y, m - 1, x); };
  const out: ChangeGroup<T>[] = [];
  byT.forEach((xs, tid) => {
    const sorted = [...xs].sort((a, b) => a.date.localeCompare(b.date));
    const runs: (ChangeRun<T> & { k: string })[] = [];
    for (const x of sorted) {
      const k = key(x), last = runs[runs.length - 1];
      if (last && last.k === k && ms(x.date) - ms(last.to) === 86400000) last.to = x.date;
      else runs.push({ from: x.date, to: x.date, range: "", item: x, k });
    }
    out.push({ teacher_id: tid, who: sorted[0].who, runs: runs.map(({ from, to, item }) => ({ from, to, item, range: dayRange(from, to) })) });
  });
  return out.sort((a, b) => a.who.localeCompare(b.who) || a.teacher_id.localeCompare(b.teacher_id));
}

/** Whether an item with this plan label expects a centre's request: the label's Kind is Centre asks, it has a program in
 *  "Matches requests for" (program_name), and that program is not scheduled in the app. Any other kind, or no program, never expects one.
 *  The one rule behind the ○ mark, the dashed "planned, not confirmed" outline, the "No request yet" note and the dashboard's Planned count. */
export function expectsRequest(label: { kind?: string | null; program?: string | null } | null | undefined, inApp: (program: string) => boolean): boolean {
  const prog = (label?.program ?? "").trim();
  return !!label && label.kind === CENTRE_ASKS && !!prog && !inApp(prog);
}

export type ReqSpan = { teacher_id: string | null; status: string; start_date: string | null; end_date: string | null };
/** The "No request yet" mark on a chip: its plan label expects a request (expectsRequest), the Ishanga is on the calendar,
 *  the date is today or later, and no active request has this Ishanga on this date. */
export function noRequestMark(a: { label: { kind?: string | null; program?: string | null } | null | undefined; teacherId: string; date: string; today: string; requests: ReqSpan[]; active: readonly string[]; inApp: (program: string) => boolean; onCalendar: boolean }): boolean {
  if (!expectsRequest(a.label, a.inApp) || !a.onCalendar || a.date < a.today) return false;
  return !a.requests.some((r) => r.teacher_id === a.teacherId && a.active.includes(r.status) && !!r.start_date && r.start_date <= a.date && (r.end_date ?? r.start_date) >= a.date);
}

// ---------- The Ishanga Calendar's days, shared by the calendar page and the dashboard's "Planned, no request yet" count ----------

/** How many days the calendar shows from today: the dashboard counts the same window, so its numbers match the calendar. */
export const CAL_DAYS = 71;

export type CalLabel = { id: string; name: string; colour: string; kind: string; program: string };
export type CalPlan = { id: string; teacher_id: string; label_id: string | null; start_date: string; end_date: string | null; place: string | null; status: "Planned" | "Confirmed" };
export type CalReq = { id: string; program_name: string; status: string; start_date: string | null; end_date: string | null; language: string | null; teacher_id: string | null; city_id?: string | null; place?: string | null; cities: { name: string } | null };
export type CalEntry<P extends CalPlan, R extends CalReq> = { key: string; plan?: P; req?: R; label: string; place: string; colour: string; status: "Planned" | "Confirmed"; noRequest: boolean; start: string; end: string };

const calBase = (n: string) => n.replace(/\s*\(Private institution\)\s*$/i, "");
const calEnd = (s: string, e: string | null) => e ?? s;
const addDays = (d: string, n: number) => { const [y, m, x] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, x + n)).toISOString().slice(0, 10); };

/** One entry per Ishanga per day ("<teacher_id>|<date>"), today to last: assigned requests, and plans not fulfilled by a request of their program.
 *  reqLabel is the calendar's labelForRequest (passed in, so this file needs no imports). spans: the extra Ishangas on a request (extraSpans), each
 *  shown with the request on the days they cover. */
export function calendarCells<P extends CalPlan, R extends CalReq, L extends CalLabel>(o: { plans: P[]; reqs: R[]; labels: L[]; reqLabel: (r: R) => L | null; today: string; last: string; inApp?: (program: string) => boolean; spans?: Map<string, Span[]> }): Map<string, CalEntry<P, R>> {
  const map = new Map<string, CalEntry<P, R>>();
  const byId = new Map(o.labels.map((l) => [l.id, l]));
  const pEnd = (p: P) => calEnd(p.start_date, p.end_date);
  const fulfilled = (p: P, lab?: L) => !!lab?.program && o.reqs.some((r) => calBase(r.program_name) === lab.program && !!r.start_date
    && ((r.teacher_id === p.teacher_id && r.start_date <= pEnd(p) && calEnd(r.start_date, r.end_date) >= p.start_date)
      || !!o.spans?.get(r.id)?.some((x) => x.teacher_id === p.teacher_id && x.start <= pEnd(p) && x.end >= p.start_date)));
  const put = (tid: string, from: string, to: string, e: CalEntry<P, R>) => { for (let d = from < o.today ? o.today : from; d <= (to > o.last ? o.last : to); d = addDays(d, 1)) map.set(`${tid}|${d}`, e); };
  const soon = addDays(o.today, 30);
  for (const p of o.plans) {
    const lab = p.label_id ? byId.get(p.label_id) : undefined;
    if (fulfilled(p, lab)) continue;
    const end = calEnd(p.start_date, p.end_date);
    put(p.teacher_id, p.start_date, end, { key: `p${p.id}`, plan: p, label: lab?.name ?? "Planned", place: p.place ?? "", colour: lab?.colour ?? "#E6E6E6", status: p.status, noRequest: expectsRequest(lab, o.inApp ?? (() => false)) && end >= o.today && p.start_date <= soon, start: p.start_date, end });
  }
  for (const r of o.reqs) {
    if (!r.start_date || !r.teacher_id) continue;
    const lab = o.reqLabel(r);
    const end = calEnd(r.start_date, r.end_date);
    put(r.teacher_id, r.start_date, end, { key: `r${r.id}`, req: r, label: lab?.name ?? calBase(r.program_name), place: [r.cities?.name, r.place?.trim()].filter(Boolean).join(" · "), colour: lab?.colour ?? "#E6E6E6", status: "Confirmed", noRequest: false, start: r.start_date, end });
  }
  // Extra Ishangas: the same request entry, on the days each covers.
  for (const r of o.reqs) {
    const sp = o.spans?.get(r.id);
    if (!sp?.length || !r.start_date) continue;
    const lab = o.reqLabel(r);
    for (const x of sp) put(x.teacher_id, x.start, x.end, { key: `r${r.id}`, req: r, label: lab?.name ?? calBase(r.program_name), place: [r.cities?.name, r.place?.trim()].filter(Boolean).join(" · "), colour: lab?.colour ?? "#E6E6E6", status: "Confirmed", noRequest: false, start: x.start, end: x.end });
  }
  return map;
}

/** Every Ishanga-day with an app item compared with the synced sheet (the calendar's ≠ marks). Nothing before the first sync.
 *  cleared (clearedDays): days a sync took away from a request, marked when blank even after the sheet's last filled day. */
export function calendarMarks<P extends CalPlan, R extends CalReq, L extends CalLabel>(o: { cells: Map<string, CalEntry<P, R>>; labels: L[]; reqLabel: (r: R) => L | null; synced: boolean; syncDay: string; coveredTo: string; sheet: Map<string, { program_text: string; place_text: string }>; cityIds: Map<string, string>; places: PlaceMap; cleared?: Set<string>;
  /** Days edited in the app (SQL 202). One the app left blank is not "Not in the sheet": a person took the sheet's program off there. */
  edited?: Set<string> }): Map<string, DayMark> {
  const m = new Map<string, DayMark>();
  if (!o.synced) return m;
  const byId = new Map(o.labels.map((l) => [l.id, l]));
  o.cells.forEach((x, k) => {
    const d = k.slice(k.indexOf("|") + 1);
    const expected = x.plan ? (x.plan.label_id ? byId.get(x.plan.label_id)?.name ?? null : null) : x.req ? o.reqLabel(x.req)?.name ?? null : null;
    const city = x.req ? x.req.city_id ?? null : x.plan?.place ? o.cityIds.get(x.plan.place.trim().toLowerCase()) ?? null : null;
    const mk = compareDay({ sheet: o.sheet.get(k), covered: (d >= o.syncDay && !!o.coveredTo && d <= o.coveredTo) || (!!x.req && !!o.cleared?.has(`${x.req.id}|${k}`)), expectedLabel: expected, appCityId: city, labels: o.labels, places: o.places, appPlaces: x.req ? [x.req.cities?.name, x.req.place] : [x.plan?.place] });
    if (mk && !(mk.kind === "missing" && o.edited?.has(k))) m.set(k, mk);
  });
  return m;
}

export type Circle = { src: "sheet" | "app"; label: string; place: string; program: string };

/** The ○ "No request yet" chips exactly as the calendar shows them, by "<teacher_id>|<date>":
 *  - a sheet chip on a day with no app item, whose matched plan label expects a request;
 *  - an app plan (not a request, not confirmed: a confirmed plan shows ●) on a day with no ≠ mark, whose label expects a request;
 *  and in both cases noRequestMark holds (expectsRequest, on the calendar, today or later, no active request that day).
 *  An app plan and a sheet entry on the same day are one chip (the app's), so they are counted once. */
export function openCircles<P extends CalPlan, R extends CalReq, L extends CalLabel>(o: {
  cells: Map<string, CalEntry<P, R>>; marks: Map<string, DayMark>; sheetChips: Map<string, SheetChip>; labels: L[];
  onCal: (teacherId: string) => boolean; requests: ReqSpan[]; active: readonly string[]; inApp: (program: string) => boolean; today: string;
  cityIds: Map<string, string>; cities: Record<string, CityName>;
  /** Days inside a plan or sheet run that an active request stands for (requestMatches): no ○ there, assigned or not. */
  matched?: Map<string, unknown>;
}): Map<string, Circle> {
  const out = new Map<string, Circle>();
  const byId = new Map(o.labels.map((l) => [l.id, l]));
  const has = (label: { kind?: string | null; program?: string | null } | undefined, k: string) => {
    const i = k.indexOf("|"), tid = k.slice(0, i);
    return noRequestMark({ label, teacherId: tid, date: k.slice(i + 1), today: o.today, requests: o.requests, active: o.active, inApp: o.inApp, onCalendar: o.onCal(tid) });
  };
  o.sheetChips.forEach((c, k) => {
    if (o.cells.has(k) || !c.matched || o.matched?.has(k)) return;
    // The label the chip matched (matchSheetLabel), so two labels of the same name cannot be mixed up.
    if (has(c, k)) out.set(k, { src: "sheet", label: c.label, place: c.place, program: (c.program ?? "").trim() });
  });
  o.cells.forEach((x, k) => {
    if (x.req || !x.plan || x.status === "Confirmed" || o.marks.has(k) || o.matched?.has(k)) return;
    const lab = x.plan.label_id ? byId.get(x.plan.label_id) : undefined;
    if (!has(lab, k)) return;
    const program = lab!.program;
    const cid = x.place ? o.cityIds.get(x.place.trim().toLowerCase()) : undefined, c = cid ? o.cities[cid] : undefined;
    out.set(k, { src: "app", label: x.label, place: c ? (c.short_name ?? "").trim() || c.name : x.place, program });
  });
  return out;
}

export type PlannedItem = { teacher_id: string; program: string; label: string; place: string; src: "sheet" | "app"; start: string; end: string };

/** The ○ days grouped into planned items: one run of consecutive days for the same Ishanga, source, label and place. A multi-day plan is one item. */
export function plannedItems(circles: Map<string, Circle>): PlannedItem[] {
  const keys = Array.from(circles.keys()).sort();
  const items: PlannedItem[] = [];
  let cur: PlannedItem | null = null;
  for (const k of keys) {
    const i = k.indexOf("|"), tid = k.slice(0, i), d = k.slice(i + 1), c = circles.get(k)!;
    if (cur && cur.teacher_id === tid && cur.src === c.src && cur.label === c.label && cur.place === c.place && addDays(cur.end, 1) === d) cur.end = d;
    else { cur = { teacher_id: tid, program: c.program, label: c.label, place: c.place, src: c.src, start: d, end: d }; items.push(cur); }
  }
  return items.sort((a, b) => a.start.localeCompare(b.start) || a.teacher_id.localeCompare(b.teacher_id));
}

// ---------- Plans a request stands for: an app plan or a run of sheet days, matched by programme, centre and dates ----------

/** What the matching needs of a plan label: its name, the request programme it stands for ("Matches requests for"), and the days and language it fits. */
export type FitLabel = { name: string; program: string; progDays?: number | null; language?: string | null; kind?: string | null };
export type FitReq = { id: string; program_name: string; start_date: string | null; end_date: string | null; language: string | null; city_id?: string | null; teacher_id: string | null };

/** A plan as the request matching sees it: an app plan (teacher_plans) or a run of consecutive sheet days with the same label and place.
 *  cityId is the plan's centre: for an app plan its place matched to a centre's name, for a sheet run the place mapping (centre only).
 *  anyCentre: an app plan with no place, which fits any centre (as the request panel has always treated it). */
export type PlanRun<L extends FitLabel = FitLabel> = { src: "app" | "sheet"; teacher_id: string; start: string; end: string; label: L; cityId: string | null; anyCentre: boolean; place: string };

const reqBase = (n: string) => n.replace(/\s*\(Private institution\)\s*$/i, "");
const dayCount = (a: string, b: string) => { const ms = (s: string) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((ms(b) - ms(a)) / 86400000) + 1; };

/** Whether a plan label stands for a request: it is the request's own label (labelForRequest, passed in as reqLabel), or a label of the same
 *  programme whose days and language fit (when the label sets them). A label with no programme never does. */
export function labelStandsFor(l: FitLabel | null | undefined, r: FitReq, reqLabel: FitLabel | null): boolean {
  if (!l || !r.start_date || !l.program.trim() || l.program !== reqBase(r.program_name)) return false;
  if (reqLabel && reqLabel.name === l.name) return true;
  return (!l.language || l.language === r.language) && (!l.progDays || l.progDays === dayCount(r.start_date, r.end_date ?? r.start_date));
}

/** App plans as plan runs. cityOf gives the centre id for a plan's place text (null when it is no centre's name). */
export function appRuns<L extends FitLabel & { id: string }>(plans: { teacher_id: string; label_id?: string | null; start_date: string; end_date: string | null; place?: string | null }[], labels: L[], cityOf: (place: string) => string | null): PlanRun<L>[] {
  const byId = new Map(labels.map((l) => [l.id, l]));
  const out: PlanRun<L>[] = [];
  for (const p of plans) {
    const lab = p.label_id ? byId.get(p.label_id) : undefined;
    if (!lab) continue;
    const place = (p.place ?? "").trim();
    out.push({ src: "app", teacher_id: p.teacher_id, start: p.start_date, end: p.end_date ?? p.start_date, label: lab, cityId: place ? cityOf(place) : null, anyCentre: !place, place });
  }
  return out;
}

/** Sheet entries as plan runs: consecutive days of one Ishanga with the same matched label (matchSheetLabel) and the same place.
 *  An entry whose text matches no label is not a plan. The centre comes only from a place mapped as a centre. */
export function sheetRuns<L extends FitLabel>(entries: { teacher_id: string; entry_date: string; program_text: string; place_text: string }[], labels: L[], places: PlaceMap): PlanRun<L>[] {
  const sorted = [...entries].sort((a, b) => a.teacher_id.localeCompare(b.teacher_id) || a.entry_date.localeCompare(b.entry_date));
  const out: PlanRun<L>[] = [];
  let cur: PlanRun<L> | null = null, curKey = "";
  for (const e of sorted) {
    const lab = e.program_text.trim() ? matchSheetLabel(e.program_text, e.place_text, labels) : null;
    if (!lab) { cur = null; continue; }
    const pk = placeKey(e.place_text), pm = places[pk];
    if (cur && cur.teacher_id === e.teacher_id && cur.label === lab && curKey === pk && addDays(cur.end, 1) === e.entry_date) { cur.end = e.entry_date; continue; }
    cur = { src: "sheet", teacher_id: e.teacher_id, start: e.entry_date, end: e.entry_date, label: lab, cityId: pm && pm.kind === "centre" ? pm.city_id : null, anyCentre: false, place: e.place_text.trim() };
    curKey = pk;
    out.push(cur);
  }
  return out;
}

/** Whether a request stands for a plan run: same programme (labelStandsFor), same centre, overlapping dates. Assigned or not. */
export function runFitsRequest(run: PlanRun, r: FitReq, reqLabel: FitLabel | null): boolean {
  if (!r.start_date) return false;
  const centre = run.anyCentre || (!!run.cityId && run.cityId === r.city_id);
  return centre && run.start <= (r.end_date ?? r.start_date) && run.end >= r.start_date && labelStandsFor(run.label, r, reqLabel);
}

/** req: the one request whose mark the chip shows (assigned here first, then unassigned, then assigned elsewhere).
 *  all: every active request that stands for this day (the card opens these), in no particular order: see cardRequests. */
export type RunMatch<R> = { req: R; other: string | null; all: R[]; here?: boolean };

/** App plans and sheet entries as plan runs, the one way the calendar, the dashboard and the request panel build them. */
export function planRuns<L extends FitLabel & { id: string }>(o: {
  plans: { teacher_id: string; label_id?: string | null; start_date: string; end_date: string | null; place?: string | null }[];
  sheet: Map<string, { program_text: string; place_text: string }>; labels: L[]; places: PlaceMap; cityIds: Map<string, string>;
}): PlanRun<L>[] {
  const entries = Array.from(o.sheet, ([k, e]) => ({ teacher_id: k.slice(0, k.indexOf("|")), entry_date: k.slice(k.indexOf("|") + 1), ...e }));
  return [...appRuns(o.plans, o.labels, (p) => o.cityIds.get(p.toLowerCase()) ?? null), ...sheetRuns(entries, o.labels, o.places)];
}

/** For the calendar and the dashboard (one function, so their numbers agree): every Ishanga-day ("<teacher_id>|<date>") inside an app plan or a
 *  sheet run that an active request stands for. other is the Ishanga the request is assigned to when that is someone else (the chip shows ≠);
 *  null when it is unassigned or assigned to this Ishanga. A request assigned to this Ishanga wins over one that is not. */
export function requestMatches<R extends FitReq, L extends FitLabel & { id: string }>(o: {
  plans: { teacher_id: string; label_id?: string | null; start_date: string; end_date: string | null; place?: string | null }[];
  sheet: Map<string, { program_text: string; place_text: string }>; labels: L[]; places: PlaceMap; cityIds: Map<string, string>;
  reqs: R[]; reqLabel: (r: R) => FitLabel | null; from: string; to: string;
  /** Only requests in these statuses count (ACTIVE_STATUSES): a cancelled, postponed or archived request never stands for a plan. */
  active: readonly string[];
  /** The extra Ishangas on each request (request_ishangas), besides the main one in teacher_id. Each counts as assigned (●) on their own plan. */
  extras?: Map<string, string[]>;
}): Map<string, RunMatch<R>> {
  const runs = planRuns(o);
  const rl = new Map(o.reqs.map((r) => [r.id, o.reqLabel(r)]));
  const out = new Map<string, RunMatch<R>>();
  const on = (r: R, tid: string) => r.teacher_id === tid || !!o.extras?.get(r.id)?.includes(tid);
  const rank = (m: RunMatch<R>, tid: string) => (on(m.req, tid) ? 0 : !m.req.teacher_id ? 1 : 2);
  for (const run of runs) {
    const fits = o.reqs.filter((r) => o.active.includes((r as { status?: string }).status ?? "") && runFitsRequest(run, r, rl.get(r.id) ?? null));
    if (!fits.length) continue;
    const best = fits.map((r) => ({ req: r, here: on(r, run.teacher_id), other: r.teacher_id && !on(r, run.teacher_id) ? r.teacher_id : null, all: fits })).sort((a, b) => rank(a, run.teacher_id) - rank(b, run.teacher_id))[0];
    for (let d = run.start < o.from ? o.from : run.start; d <= (run.end > o.to ? o.to : run.end); d = addDays(d, 1)) {
      const k = `${run.teacher_id}|${d}`, had = out.get(k);
      if (!had) { out.set(k, best); continue; }
      // An app plan and a sheet run on the same day: one list of requests, the better mark.
      const all = had.all.concat(fits.filter((r) => !had.all.includes(r)));
      out.set(k, { ...(rank(best, run.teacher_id) < rank(had, run.teacher_id) ? best : had), all });
    }
  }
  return out;
}

/** The requests a card opens when tapped (a plan or sheet chip that requestMatches matched): every active request that stands for that day,
 *  newest request first (created_at), so desktop and phone list them in the same order. None when nothing matched. */
export function cardRequests<R extends { id: string; created_at?: string | null }>(m: { all: R[] } | null | undefined): R[] {
  if (!m) return [];
  return [...m.all].sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? "") || a.id.localeCompare(b.id));
}

/** The request panel's "Planned for this" list: the plan runs a request stands for, one per Ishanga (an app plan and a sheet run that agree count once,
 *  the app plan first). */
export function plannedFor<L extends FitLabel>(runs: PlanRun<L>[], r: FitReq, reqLabel: FitLabel | null): PlanRun<L>[] {
  const out = new Map<string, PlanRun<L>>();
  for (const run of [...runs].sort((a, b) => (a.src === b.src ? a.start.localeCompare(b.start) : a.src === "app" ? -1 : 1))) {
    if (!out.has(run.teacher_id) && runFitsRequest(run, r, reqLabel)) out.set(run.teacher_id, run);
  }
  return Array.from(out.values());
}

/** The mark on a plan or sheet chip that an arrived request stands for (requestMatches): ◐ the request has arrived but nobody is assigned,
 *  ● it is assigned to this Ishanga, ≠ it is assigned to someone else. Null when no request stands for it (then the ○ rules apply). */
export function matchMark(m: { req: { teacher_id: string | null }; other: string | null; here?: boolean } | null | undefined, teacherId: string): "half" | "full" | "neq" | null {
  if (!m) return null;
  if (m.other) return "neq";
  return m.here || m.req.teacher_id === teacherId ? "full" : "half";
}

// ---------- Several Ishangas on one request: the main one (requests.teacher_id) and extra ones (request_ishangas) ----------

/** Every day of a request, start to end (at most 61 days, as the request panel lists them). None without a start. */
export function requestDays(start: string | null, end: string | null): string[] {
  if (!start) return [];
  const n = Math.min(60, Math.max(0, dayCount(start, end ?? start) - 1));
  return Array.from({ length: n + 1 }, (_, i) => addDays(start, i));
}

/** The days of a request one Ishanga covers. partial: their plans for it (app plans and sheet runs this request stands for) leave out some
 *  of its days. An Ishanga with no such plan is taken as there for every day, with no note. */
export type Cover = { teacher_id: string; days: string[]; partial: boolean };
export function coverOf(teacherId: string, runs: PlanRun[], r: FitReq, reqLabel: FitLabel | null): Cover {
  const all = requestDays(r.start_date, r.end_date);
  const fits = runs.filter((x) => x.teacher_id === teacherId && runFitsRequest(x, r, reqLabel));
  if (!fits.length) return { teacher_id: teacherId, days: all, partial: false };
  const days = all.filter((d) => fits.some((x) => x.start <= d && d <= x.end));
  return { teacher_id: teacherId, days, partial: days.length < all.length };
}

/** Which of the other requests' Ishangas (busyOnRequests rows) are really taken on this request's days. An Ishanga is on a request for the days their
 *  plans for it cover, so someone there for 16–18 Feb of a 16–22 Feb program can take another from the 22nd. The main Ishanga of a request, and
 *  anyone with no plan for it, is on it every day. isMain: whether an Ishanga would be the main one here. */
export function takenOn<B extends FitReq & { teacher_id: string }>(rows: B[], r: FitReq, runs: PlanRun[], reqLabel: (r: FitReq) => FitLabel | null, mainOf: (requestId: string) => string | null, isMain: (teacherId: string) => boolean): B[] {
  return rows.filter((b) => {
    const there = mainOf(b.id) === b.teacher_id ? requestDays(b.start_date, b.end_date) : coverOf(b.teacher_id, runs, b, reqLabel(b)).days;
    const here = new Set(isMain(b.teacher_id) ? requestDays(r.start_date, r.end_date) : coverOf(b.teacher_id, runs, r, reqLabel(r)).days);
    return there.some((d) => here.has(d));
  });
}

/** Who is there for the whole program. full: the Ishangas with no partial note, in list order. gaps: the request's days nobody covers. */
export type Coverage = { crew: Cover[]; full: string[]; gaps: string[]; days: string[] };
export function coverage(ids: string[], runs: PlanRun[], r: FitReq, reqLabel: FitLabel | null): Coverage {
  const days = requestDays(r.start_date, r.end_date);
  const crew = ids.map((id) => coverOf(id, runs, r, reqLabel));
  const full = crew.filter((c) => !c.partial).map((c) => c.teacher_id);
  const gaps = days.filter((d) => !crew.some((c) => c.days.includes(d)));
  return { crew, full, gaps, days };
}

/** The main Ishanga, kept in requests.teacher_id: the first one there for the whole program, else the first in the list. Empty for none. */
export function mainIshanga(c: Pick<Coverage, "crew" | "full">): string {
  return c.full[0] ?? c.crew[0]?.teacher_id ?? "";
}

/** Nobody on the request is there for the whole program (there is at least one Ishanga). */
export function noFullCover(c: Pick<Coverage, "crew" | "full">): boolean {
  return c.crew.length > 0 && !c.full.length;
}

/** The Confirm button's words: "Confirm anyway" when nobody is there for the whole program. Never disabled for it. */
export function confirmWord(c: Pick<Coverage, "crew" | "full"> | null): "Confirm" | "Confirm anyway" {
  return c && noFullCover(c) ? "Confirm anyway" : "Confirm";
}

/** The muted note under an Ishanga who is planned for only part of the request: "<Name> is planned for 6–8 Jan only." */
export function partialNote(name: string, c: Cover): string {
  return c.partial && c.days.length ? `${name} is planned for ${dateRuns(c.days)} only.` : "";
}

/** Add an Ishanga to the list once: someone already on it is not added again. */
export function addIshanga(list: string[], id: string): string[] {
  return !id || list.includes(id) ? list : [...list, id];
}

/** The Ishangas to preselect from the plans a request stands for (plannedFor: one per Ishanga), in that order, only those ok says can be chosen. */
export function preselectCrew(planned: { teacher_id: string }[], ok: (teacherId: string) => boolean): string[] {
  return planned.reduce<string[]>((a, x) => (ok(x.teacher_id) ? addIshanga(a, x.teacher_id) : a), []);
}

/** The changed days on which the earlier sheet entry stood for this request (saved with the sync's notice as changes.days). */
export function plannedBefore<L extends FitLabel>(changes: Pick<Change, "teacher_id" | "entry_date" | "was">[], r: FitReq, reqLabel: FitLabel | null, labels: L[], places: PlaceMap): string[] {
  return changes.filter((x) => x.was && sheetRuns([{ teacher_id: x.teacher_id, entry_date: x.entry_date, program_text: x.was.program, place_text: x.was.place }], labels, places).some((run) => runFitsRequest(run, r, reqLabel))).map((x) => x.entry_date);
}

/** The days a sync took away from an Ishanga on a request, "<request_id>|<teacher_id>|<date>", from the sync's notices ("Ishanga calendar changed").
 *  Blank in the sheet, such a day shows ≠; a day that was never planned stays unmarked. For an extra Ishanga only notices since they were added count. */
export type SyncNotice = { request_id: string; at: string; changes: { teacher_id?: string; days?: string[] } | null };
export function clearedDays(notices: SyncNotice[] | null | undefined, extraRows: { request_id: string; teacher_id: string; added_at?: string | null }[] | null | undefined): Set<string> {
  const added = new Map((extraRows ?? []).map((x) => [`${x.request_id}|${x.teacher_id}`, x.added_at ?? ""]));
  const out = new Set<string>();
  for (const n of notices ?? []) {
    const t = n.changes?.teacher_id, since = added.get(`${n.request_id}|${t}`);
    if (!t || !Array.isArray(n.changes?.days) || (since && Date.parse(n.at) < Date.parse(since))) continue;
    for (const d of n.changes.days) out.add(`${n.request_id}|${t}|${d}`);
  }
  return out;
}

/** For the calendar: each extra Ishanga on a request over the days they cover (consecutive runs), so their chip shows the request and they count as busy.
 *  With sheet given, also the request's days on which the synced sheet has them on something else (compareDay: another program or centre), so a sheet
 *  that changes after they were assigned shows ≠ on the calendar, as for the main Ishanga. A blank day is added only when a sync took it away
 *  (cleared: clearedDays), else they may be there for part of the program only. Nor is a day with another app plan or another request of theirs, which keeps its own chip.
 *  The main Ishanga keeps the request's own dates, as before. Keyed by request id. */
export type Span = { teacher_id: string; start: string; end: string };
export function extraSpans<R extends FitReq & { place?: string | null; cities?: { name: string } | null }>(reqs: R[], extras: Map<string, string[]>, runs: PlanRun[], reqLabel: (r: R) => FitLabel | null,
  against?: { sheet: Map<string, { program_text: string; place_text: string }>; labels: SheetLabel[]; places: PlaceMap; cleared?: Set<string> }): Map<string, Span[]> {
  const out = new Map<string, Span[]>();
  const on = (r: R, id: string, d: string) => !!r.start_date && r.start_date <= d && d <= (r.end_date ?? r.start_date)
    && (r.teacher_id === id || (!!extras.get(r.id)?.includes(id) && coverOf(id, runs, r, reqLabel(r)).days.includes(d)));
  for (const r of reqs) {
    const ids = (extras.get(r.id) ?? []).filter((t) => t !== r.teacher_id);
    if (!ids.length || !r.start_date) continue;
    const lab = reqLabel(r), spans: Span[] = [];
    for (const id of ids) {
      const cover = new Set(coverOf(id, runs, r, lab).days);
      const elsewhere = (d: string) => !!against
        && !!compareDay({ sheet: against.sheet.get(`${id}|${d}`), covered: !!against.cleared?.has(`${r.id}|${id}|${d}`), expectedLabel: lab?.name ?? null, appCityId: r.city_id ?? null, labels: against.labels, places: against.places, appPlaces: [r.cities?.name, r.place] })
        && !runs.some((x) => x.src === "app" && x.teacher_id === id && x.start <= d && d <= x.end)
        && !reqs.some((x) => x.id !== r.id && on(x, id, d));
      for (const d of requestDays(r.start_date, r.end_date)) {
        if (!cover.has(d) && !elsewhere(d)) continue;
        const last = spans[spans.length - 1];
        if (last && last.teacher_id === id && addDays(last.end, 1) === d) last.end = d; else spans.push({ teacher_id: id, start: d, end: d });
      }
    }
    out.set(r.id, spans);
  }
  return out;
}

/** The extra Ishangas per request from request_ishangas rows, never the main one. Empty when the table could not be read. */
export function extrasByRequest(rows: { request_id: string; teacher_id: string }[] | null | undefined, main: Map<string, string | null>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const x of rows ?? []) {
    if (!main.has(x.request_id) || main.get(x.request_id) === x.teacher_id) continue;
    out.set(x.request_id, addIshanga(out.get(x.request_id) ?? [], x.teacher_id));
  }
  return out;
}

// ---------- Planning in the app from a sheet card ----------

/** The plan editor prefilled from a sheet card: the matched plan label (the chips' own matching; "" when none matches), the run of consecutive days
 *  of this Ishanga with the same label (or the same text when no label matches) and the same place, and the place as a centre's name when the
 *  sheet place is mapped to a centre ("" otherwise, for the scheduler to set). Null when there is no sheet entry that day. */
export type SheetPrefill = { label: string; start: string; end: string; place: string };
export function sheetPrefill<L extends { name: string; program: string; kind?: string | null }>(o: {
  teacherId: string; date: string; sheet: Map<string, { program_text: string; place_text: string }>; labels: L[]; places: PlaceMap;
  cityName: (cityId: string) => string | null;
}): SheetPrefill | null {
  const at = (d: string) => o.sheet.get(`${o.teacherId}|${d}`);
  const e = at(o.date);
  if (!e || !(e.program_text.trim() || e.place_text.trim())) return null;
  const sig = (x: { program_text: string; place_text: string }) => {
    const lab = x.program_text.trim() ? matchSheetLabel(x.program_text, x.place_text, o.labels) : null;
    return `${lab ? `l:${lab.name}` : `t:${sheetKey(x.program_text)}`}|${placeKey(x.place_text)}`;
  };
  const me = sig(e);
  const same = (d: string) => { const x = at(d); return !!x && sig(x) === me; };
  let start = o.date, end = o.date;
  for (let i = 0; i < 60 && same(addDays(start, -1)); i++) start = addDays(start, -1);
  for (let i = 0; i < 60 && same(addDays(end, 1)); i++) end = addDays(end, 1);
  const lab = e.program_text.trim() ? matchSheetLabel(e.program_text, e.place_text, o.labels) : null;
  const pm = o.places[placeKey(e.place_text)];
  const place = pm && pm.kind === "centre" && pm.city_id ? o.cityName(pm.city_id) ?? "" : "";
  return { label: lab?.name ?? "", start, end, place };
}

/** What a new or changed app plan overlaps: the app's own items (app plans and assigned requests) on those days, one per item, leaving out
 *  the one being edited. The synced sheet is never an overlap: sheet cards sit beside app plans and never block planning. */
export function planOverlaps<P extends CalPlan, R extends CalReq>(cells: Map<string, CalEntry<P, R>>, teacherId: string, a: string, b: string, except?: string): CalEntry<P, R>[] {
  const o = new Map<string, CalEntry<P, R>>();
  for (let d = a; d <= b; d = addDays(d, 1)) { const e = cells.get(`${teacherId}|${d}`); if (e && e.key !== except) o.set(e.key, e); }
  return Array.from(o.values());
}

// ---------- Chip states: every chip is filled in its programme colour; one icon in the top-right corner shows the state ----------

/** A chip is a three-column grid: [left: the pencil] [middle: the name and place] [right: the ≠ then the state icon]. The side columns' width
 *  comes from what the chip shows: right 0px none, 20px one icon, 38px the ≠ and a state icon; left 16px with the pencil. Both columns get
 *  the larger, so the text stays centred. Real columns: the text can never run under an icon. The chip's class is `cw<n>`; sheets.css sets
 *  --chip-left and --chip-right for each value in CHIP_COLS. */
export const CHIP_COLS = [0, 16, 20, 38] as const;
export function chipCols(o: { pen: boolean; neq: boolean; state: boolean }): (typeof CHIP_COLS)[number] {
  const right = o.neq && o.state ? 38 : o.neq || o.state ? 20 : 0;
  return Math.max(right, o.pen ? 16 : 0) as (typeof CHIP_COLS)[number];
}

export type ChipState = "cf" | "rr" | "nq";
/** The state icon of a chip on the Ishanga Calendar, or null for none:
 *  - nq dashed ring "No request yet": exactly the openCircles days of this chip's source (what the dashboard counts as Planned);
 *  - rr clock "Request received, not confirmed": a request stands for this day (requestMatches) but is unassigned or assigned to another Ishanga;
 *  - cf solid disc with a tick "Confirmed": an assigned request, a match assigned to this Ishanga, or a Confirmed plan whose label expects a request;
 *  - null: the chip expects no request (expectsRequest false, e.g. Satsang (Online)), a sheet text that matches no label, or a request-program
 *    chip outside the ○ rules (in the past, not on the calendar, a day the app marks ≠). */
export function chipState(o: { src: "sheet" | "app"; req?: boolean; confirmed?: boolean; expects?: boolean; mark: "half" | "full" | "neq" | null; circle?: "sheet" | "app" | null }): ChipState | null {
  if (o.req || o.mark === "full" || (o.confirmed && (o.expects || !!o.mark))) return "cf";
  if (o.mark) return "rr";
  if (o.circle === o.src) return "nq";
  return null;
}

/** The text (and icon) colour of a chip on its programme colour: the page's dark ink when it reads at 4.5:1 or better, else white, else black
 *  (one of the two always reaches 4.5:1). Light and dark mode alike, since chips keep their programme fill in both. */
export const CHIP_INK = "#14233B";
export function chipInk(colour: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(colour.trim());
  if (!m) return CHIP_INK;
  const rgb = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) as [number, number, number];
  const ink: [number, number, number] = [0x14, 0x23, 0x3b], white: [number, number, number] = [255, 255, 255], black: [number, number, number] = [0, 0, 0];
  if (contrastRatio(rgb, ink) >= 4.5) return CHIP_INK;
  if (contrastRatio(rgb, white) >= 4.5) return "#FFFFFF";
  return contrastRatio(rgb, black) >= contrastRatio(rgb, white) ? "#000000" : "#FFFFFF";
}

const lum = (c: [number, number, number]) => {
  const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Contrast ratio between two colours (WCAG). */
export function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// ---------- The calendar's state filter (Filter button): which chips stay ----------

export type ChipFilter = "unassigned" | "norequest" | "received" | "confirmed" | "differs" | "apponly";
/** In the order the overlay lists them; the keys are what ?show= holds. */
export const CHIP_FILTERS: { k: ChipFilter; label: string }[] = [
  { k: "unassigned", label: "No one assigned" },
  { k: "norequest", label: "No request yet" },
  { k: "received", label: "Request received" },
  { k: "confirmed", label: "Confirmed" },
  { k: "differs", label: "Differs from the sheet" },
  { k: "apponly", label: "App only" },
];
/** ?show=norequest,differs as filters: unknown words dropped, no repeats, in the overlay's order. Empty or missing: none (show everything). */
export function parseShow(v: string | null | undefined): ChipFilter[] {
  const want = new Set((v ?? "").split(",").map((x) => x.trim().toLowerCase()));
  return CHIP_FILTERS.map((f) => f.k).filter((k) => want.has(k));
}
/** The filters one cell answers to: its chip's state icon (chipState), ≠ (any calendarMarks mark), and the pencil (app only). */
export function cellFilterKeys(o: { state: ChipState | null; differs: boolean; appOnly: boolean }): ChipFilter[] {
  const out: ChipFilter[] = [];
  if (o.state === "nq") out.push("norequest");
  if (o.state === "rr") out.push("received");
  if (o.state === "cf") out.push("confirmed");
  if (o.differs) out.push("differs");
  if (o.appOnly) out.push("apponly");
  return out;
}
/** Several filters selected: a cell stays when it matches ANY of them. None selected: every cell stays. */
export function matchesAny(keys: ChipFilter[], selected: ChipFilter[]): boolean {
  return !selected.length || keys.some((k) => selected.includes(k));
}
export type FilterCell = { teacher_id: string; date: string; label: string; place: string; keys: ChipFilter[] };
/** The live count beside each filter, for the cells in view (the programme chip's Ishangas, the visible days). Counted as items, as the dashboard
 *  counts Planned: a run of consecutive days of one Ishanga with the same label and place is one. "No request yet" is plannedItems over the
 *  openCircles days in view, the dashboard's own helpers, so with All and the whole window it is the dashboard's Planned number.
 *  "No one assigned" has no cell: the calendar counts those programs itself (unassignedBlocks). */
export function filterCounts(cells: FilterCell[], circles: Map<string, Circle>): Record<ChipFilter, number> {
  const inView = new Set(cells.map((c) => `${c.teacher_id}|${c.date}`));
  const out = { unassigned: 0, norequest: 0, received: 0, confirmed: 0, differs: 0, apponly: 0 } as Record<ChipFilter, number>;
  out.norequest = plannedItems(new Map(Array.from(circles).filter(([k]) => inView.has(k)))).length;
  for (const k of ["received", "confirmed", "differs", "apponly"] as const) {
    const xs = cells.filter((c) => c.keys.includes(k)).sort((a, b) => a.teacher_id.localeCompare(b.teacher_id) || a.date.localeCompare(b.date));
    let prev: FilterCell | null = null;
    for (const c of xs) {
      if (!(prev && prev.teacher_id === c.teacher_id && prev.label === c.label && prev.place === c.place && addDays(prev.date, 1) === c.date)) out[k]++;
      prev = c;
    }
  }
  return out;
}

// ---------- Sync history (SQL 175, ishanga_sync_history): one row per applied Sync now ----------

export type HistoryKind = "added" | "changed" | "removed";
/** One run of days for one Ishanga with the same change. label/place: the entry now (for removed: what was there); from_*: what it was. */
export type HistoryItem = { ishanga_id: string; ishanga_name: string; kind: HistoryKind; label: string; place: string; from_label: string; from_place: string; date_from: string; date_to: string };
export type HistorySummary = { ishangas_changed: number; added: number; changed: number; removed: number; requests_affected: number; requests?: { title: string; teacher: string }[]; truncated?: boolean };
/** At most this many items per run are stored; summary.truncated says there were more. */
export const HISTORY_CAP = 500;

/** A sync's day changes as history items: grouped by Ishanga into runs of consecutive days with the same change, in the sync review's words
 *  (the plan label's own name, the place by placeText). Capped at HISTORY_CAP. */
export function historyChanges(changes: Change[], nameOf: (teacherId: string) => string, ctx: ShowCtx, cap = HISTORY_CAP): { items: HistoryItem[]; truncated: boolean } {
  const show = (e: { program: string; place: string } | null) => {
    if (!e) return { label: "", place: "" };
    const p = e.program.trim();
    return { label: p ? matchSheetLabel(p, e.place, ctx.labels)?.name ?? p : "", place: placeText(e.place, ctx.places, ctx.cities) };
  };
  const days = changes.map((c) => {
    const was = show(c.was), now = show(c.now);
    const kind: HistoryKind = !c.was ? "added" : !c.now ? "removed" : "changed";
    const cur = kind === "removed" ? was : now;
    return { ishanga_id: c.teacher_id, ishanga_name: nameOf(c.teacher_id), kind, label: cur.label, place: cur.place, from_label: kind === "changed" ? was.label : "", from_place: kind === "changed" ? was.place : "", date: c.entry_date };
  }).sort((a, b) => a.ishanga_name.localeCompare(b.ishanga_name) || a.ishanga_id.localeCompare(b.ishanga_id) || a.date.localeCompare(b.date));
  const items: HistoryItem[] = [];
  const same = (a: HistoryItem, b: (typeof days)[number]) => a.ishanga_id === b.ishanga_id && a.kind === b.kind && a.label === b.label && a.place === b.place && a.from_label === b.from_label && a.from_place === b.from_place;
  for (const d of days) {
    const last = items[items.length - 1];
    if (last && same(last, d) && addDays(last.date_to, 1) === d.date) { last.date_to = d.date; continue; }
    const { date, ...rest } = d;
    items.push({ ...rest, date_from: date, date_to: date });
  }
  return { items: items.slice(0, cap), truncated: items.length > cap };
}

/** The summary saved with a run: Ishangas with any changed day, and runs added, changed and removed. */
export function historySummary(changes: Change[], items: HistoryItem[], truncated: boolean, requests: { title: string; teacher: string }[]): HistorySummary {
  const s: HistorySummary = { ishangas_changed: new Set(changes.map((c) => c.teacher_id)).size, added: 0, changed: 0, removed: 0, requests_affected: requests.length, requests };
  for (const x of items) s[x.kind]++;
  if (truncated) s.truncated = true;
  return s;
}

const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
/** A card's one line: "3 Ishangas changed · 7 plans added · 2 removed", or "No changes". */
export function historyLine(s: Partial<HistorySummary> | null | undefined): string {
  const a = s?.added ?? 0, c = s?.changed ?? 0, r = s?.removed ?? 0;
  if (!a && !c && !r) return "No changes";
  const parts = [many(s?.ishangas_changed ?? 0, "Ishanga") + " changed"];
  if (a) parts.push(`${many(a, "plan")} added`);
  if (c) parts.push(`${a ? c : many(c, "plan")} changed`);
  if (r) parts.push(`${a || c ? r : many(r, "plan")} removed`);
  return parts.join(" · ");
}

/** One item in words: "Added: IEP/Mal 7 days, Wayanad, 12–18 Jan", "Changed: place Kannur to Wayanad, 12–18 Jan", "Removed: Break, 3 Jan". */
export function historyWords(x: HistoryItem): string {
  const range = dayRange(x.date_from, x.date_to);
  const what = (l: string, p: string) => [l, p].filter(Boolean).join(", ") || "blank";
  if (x.kind === "added") return `Added: ${what(x.label, x.place)}, ${range}`;
  if (x.kind === "removed") return `Removed: ${what(x.label, x.place)}, ${range}`;
  if (x.label === x.from_label) return `Changed: place ${x.from_place || "not set"} to ${x.place || "not set"}${x.label ? ` (${x.label})` : ""}, ${range}`;
  if (x.place === x.from_place) return `Changed: ${x.from_label || "blank"} to ${x.label || "blank"}${x.place ? `, ${x.place}` : ""}, ${range}`;
  return `Changed: ${what(x.from_label, x.from_place)} to ${what(x.label, x.place)}, ${range}`;
}

/** A History date range, day first with a spaced en dash: "14 Jan", "6 – 8 Jan", "27 Jan – 2 Feb", across years "30 Dec 2026 – 2 Jan 2027". */
export function historyRange(a: string, b: string): string {
  if (a === b) return dayMon(a);
  if (a.slice(0, 4) !== b.slice(0, 4)) return `${dayMon(a)} ${a.slice(0, 4)} – ${dayMon(b)} ${b.slice(0, 4)}`;
  return a.slice(5, 7) === b.slice(5, 7) ? `${+a.slice(8)} – ${dayMon(b)}` : `${dayMon(a)} – ${dayMon(b)}`;
}

/** One History change line in parts: what (the label, or "from → to"), detail (shown muted: the place, or "Place: Kannur → Wayanad"), range. */
export function historyRow(x: HistoryItem): { kind: HistoryKind; what: string; detail: string; range: string } {
  const range = historyRange(x.date_from, x.date_to);
  const lab = (l: string) => l || "Blank";
  if (x.kind !== "changed") return { kind: x.kind, what: lab(x.label), detail: x.place, range };
  if (x.label === x.from_label) return { kind: x.kind, what: lab(x.label), detail: `Place: ${x.from_place || "not set"} → ${x.place || "not set"}`, range };
  if (x.place === x.from_place) return { kind: x.kind, what: `${lab(x.from_label)} → ${lab(x.label)}`, detail: x.place, range };
  return { kind: x.kind, what: `${[lab(x.from_label), x.from_place].filter(Boolean).join(" · ")} → ${lab(x.label)}`, detail: x.place, range };
}

/** A run's time in the History row: "4:31 pm", "12:05 am" (lower-case, no leading zero on the hour), from local hours and minutes. */
export function clockTime(h: number, m: number): string {
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** The day heading over a day's list of runs: "Today", "Yesterday", or "20 Dec" (with the year when it is not this year's). Local dates. */
export function historyDay(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === addDays(today, -1)) return "Yesterday";
  return day.slice(0, 4) === today.slice(0, 4) ? dayMon(day) : `${dayMon(day)} ${day.slice(0, 4)}`;
}

/** Whether a read or write failed because ishanga_sync_history is not there yet (SQL 175 not run): then History says "Not available yet". */
export function historyMissing(err: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!err) return false;
  return err.code === "42P01" || err.code === "PGRST205" || /ishanga_sync_history/i.test(err.message ?? "") && /does not exist|could not find|schema cache/i.test(err.message ?? "");
}

// ---------- Sync now from the calendar: who may, where to come back to, how old the data is ----------

/** Who may run Sync now: the scheduling role or admin. The sync API (canSync) and the calendar's header button use this one check. */
export function canSyncRoles(roles: Iterable<string> | null | undefined): boolean {
  const r = new Set(roles ?? []);
  return r.has("scheduling") || r.has("admin");
}

export const CALENDAR_PATH = "/scheduling/ishangas";
/** The "Back to calendar" target from ?back=: only a path on this site under /scheduling (no scheme, no //host, no backslashes, no
 *  control characters). Anything else, or nothing, is the plain calendar. */
export function safeBack(v: string | null | undefined): string {
  const p = (v ?? "").trim();
  if (!p.startsWith("/scheduling") || p.startsWith("//") || /[\\\s\u0000-\u001f]/.test(p) || /^\/scheduling[^/?#]/.test(p)) return CALENDAR_PATH;
  return p;
}

/** The calendar header's sync line: "Sheet synced <time>"; "Last synced N days ago" (stale, the warning colour) when the last sync is more than
 *  2 days old; "Not synced yet" (also stale) when none has run. */
export const SYNC_STALE_DAYS = 2;
export function syncStatus(lastAt: string | null | undefined, nowMs: number, fmt: (at: string) => string): { text: string; stale: boolean } {
  if (!lastAt) return { text: "Not synced yet", stale: true };
  const age = Math.floor((nowMs - new Date(lastAt).getTime()) / 864e5);
  return age > SYNC_STALE_DAYS ? { text: `Last synced ${age} days ago`, stale: true } : { text: `Sheet synced ${fmt(lastAt)}`, stale: false };
}

/** The sync screen's address: whether it was opened with ?run=1 (start the check by itself), the back path, and the query without run=1
 *  (written back with history.replaceState right after starting, so a refresh does not start another sync). */
export function takeRunFlag(search: string): { run: boolean; back: string | null; search: string } {
  const sp = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const run = sp.get("run") === "1";
  sp.delete("run");
  const rest = sp.toString();
  return { run, back: sp.get("back"), search: rest ? `?${rest}` : "" };
}

/** One sync at a time: start() is true only when none is running; finish() allows the next one. */
export function runGuard(): { start: () => boolean; finish: () => void; running: () => boolean } {
  let on = false;
  return { start: () => (on ? false : (on = true)), finish: () => { on = false; }, running: () => on };
}

// ---------- Drag to plan: press on a day of one Ishanga, move up or down the same column, release to plan the run ----------

/** Where a press may start a drag-to-plan: a cell with no app plan (empty, a sheet chip, or a chip hidden by the Filter), or the free area
 *  under the chips of a cell with an app plan; only for someone who can plan for this Ishanga. A press on an app chip opens it instead. */
export function dragStarts(o: { canPlan: boolean; hasApp: boolean; onChip: boolean }): boolean {
  return o.canPlan && (!o.hasApp || !o.onChip);
}

/** The run being dragged: from the pressed day a toward the day under the pointer z, in the grid's order (days), up or down. Chips of any
 *  kind never stop it; a day that may not be planned (ok false: past, no permission) ends it at the last allowed day, with no error.
 *  null when a itself may not be planned or is not in the grid. */
export function dragSpan(days: string[], a: string, z: string, ok: (d: string) => boolean): { a: string; b: string } | null {
  const i = days.indexOf(a), j = days.indexOf(z);
  if (i < 0 || !ok(a)) return null;
  if (j < 0 || j === i) return { a, b: a };
  const step = j > i ? 1 : -1;
  let k = i;
  while (k !== j && ok(days[k + step])) k += step;
  const e = days[k];
  return e < a ? { a: e, b: a } : { a, b: e };
}

/** The Ishangas a drag covers sideways along a row: every column from the pressed one (c0) to the one under the pointer (cz), left or right,
 *  in the grid's order (ids), keeping only those the person may plan for (ok); columns they may not plan are skipped, never a stop.
 *  [] when c0 itself may not be planned. */
export function dragColumns(ids: string[], c0: string, cz: string, ok: (id: string) => boolean): string[] {
  const i = ids.indexOf(c0);
  if (i < 0 || !ok(c0)) return [];
  const j = ids.indexOf(cz) < 0 ? i : ids.indexOf(cz);
  return ids.slice(Math.min(i, j), Math.max(i, j) + 1).filter(ok);
}

/** What a release finishes a drag with: the run from the pressed day a to the day z under the release (read from that cell's date at the
 *  release, so nothing uses positions taken before a scroll), or null. null when released outside the grid or on no day (cancel), and for a
 *  press and release on the same day with no move in between: that is a plain click, which the cell's own click plans. A release on another
 *  day counts even with no move events in between. */
export function dragRelease(o: { days: string[]; a: string; z: string | null; inGrid: boolean; moved: boolean; ok: (d: string) => boolean }): { a: string; b: string } | null {
  if (!o.inGrid || !o.z) return null;
  if (!o.moved && o.z === o.a) return null;
  return dragSpan(o.days, o.a, o.z, o.ok);
}

/** Auto-scroll while dragging near the grid's visible top (under the sticky header) or bottom edge: pixels per frame, negative = up,
 *  0 in the middle; faster the closer to (or further past) the edge, up to max. The zone (24px) is under half a row, so the last visible
 *  row can be chosen without scrolling; the page also waits until the pointer has stayed in the zone for a moment. */
export function edgeScroll(y: number, top: number, bottom: number, zone = 24, max = 18): number {
  if (y < top + zone) return -Math.min(max, Math.ceil(((top + zone - y) / zone) * max * 0.5));
  if (y > bottom - zone) return Math.min(max, Math.ceil(((y - (bottom - zone)) / zone) * max * 0.5));
  return 0;
}

// ---------- Travel days: the sheet often plans a program longer than its request, because the Ishanga travels ----------

/** Travel days allowed on each side when a plan label does not say (plan_labels.travel_days, SQL 202). */
export const TRAVEL_DAYS = 1;
type Range = { start: string; end: string };
const span = (a: string, b: string) => { const out: string[] = []; for (let d = a; d <= b && out.length < 400; d = addDays(d, 1)) out.push(d); return out; };

/** The matching rule: the request's dates are inside the run, and the run goes past them by at most n days on each side. Then the days before and
 *  after the request are travel days (none when the dates are the same). Null: the run is too long, or does not cover the request. */
export function travelDays(run: Range, r: Pick<FitReq, "start_date" | "end_date">, n: number): { before: string[]; after: string[] } | null {
  if (!r.start_date) return null;
  const end = r.end_date ?? r.start_date;
  if (run.start > r.start_date || run.end < end) return null;
  const before = span(run.start, addDays(r.start_date, -1)), after = span(addDays(end, 1), run.end);
  return before.length > n || after.length > n ? null : { before, after };
}

/** A run is this request's program: the same programme and centre (runFitsRequest), and its dates by the travel rule. */
export function matchesRequest(run: PlanRun, r: FitReq, reqLabel: FitLabel | null, n: number): boolean {
  return runFitsRequest(run, r, reqLabel) && travelDays(run, r, n) !== null;
}

export type TravelDay = { side: "before" | "after"; label: string; place: string };
type TravelLabel = FitLabel & { travelDays?: number | null };
const allowed = (l: TravelLabel) => l.travelDays ?? TRAVEL_DAYS;

/** Every travel day, "<teacher_id>|<date>", for the runs of Ishangas on a request (main or extra), or of a request nobody is on yet. A day that is
 *  another request's own day for the same run is not a travel day. Information only: nothing here makes anyone busy. */
export function travelMap<R extends FitReq, L extends TravelLabel>(o: { runs: PlanRun<L>[]; reqs: R[]; reqLabel: (r: R) => FitLabel | null; extras?: Map<string, string[]> }): Map<string, TravelDay> {
  const out = new Map<string, TravelDay>();
  for (const run of o.runs) {
    const fits = o.reqs.filter((r) => (!r.teacher_id || r.teacher_id === run.teacher_id || !!o.extras?.get(r.id)?.includes(run.teacher_id)) && runFitsRequest(run, r, o.reqLabel(r)));
    for (const r of fits) {
      const t = travelDays(run, r, allowed(run.label));
      if (!t) continue;
      const own = (d: string) => fits.some((x) => x.start_date! <= d && d <= (x.end_date ?? x.start_date!));
      for (const [side, days] of [["before", t.before], ["after", t.after]] as const) for (const d of days) if (!own(d)) out.set(`${run.teacher_id}|${d}`, { side, label: run.label.name, place: run.place });
    }
  }
  return out;
}

// ---------- Programs: one block per program, from the requests, the app's plans, the sheet's days and the volunteers (SQL 202) ----------

export type BlockLabel = CalLabel & { progDays: number; language: string; travelDays?: number | null; allowVolunteers?: boolean | null; /** Shown on the Program calendar (SQL 204). */ isProgram?: boolean | null };
export type DayRow = { teacher_id: string; entry_date: string; program_text: string; place_text: string; edited_in_app?: boolean | null; edited_by?: string | null; edited_at?: string | null; program_id?: string | null; organisation?: string | null };
export type PlanRow = CalPlan & { program_id?: string | null; organisation?: string | null };
export type ProgramRow = { id: string; label_id: string | null; title: string; start_date: string; end_date: string; place: string; organisation: string; status: "Planned" | "Confirmed"; request_id: string | null; /** Planned before anyone is chosen (SQL 203). */ unassigned?: boolean | null };
export type BlockMember = { teacher_id: string; src: "sheet" | "app" | "request"; planId?: string; days: string[]; edited: boolean };
export type Block = {
  key: string; src: "request" | "sheet" | "app";
  programId: string | null;
  /** The request it comes from; for a plan or sheet program, the requests that stand for it (newest first). */
  requestId: string | null; standsFor: string[];
  labelId: string | null; label: string; program: string; colour: string;
  /** place: a centre's full name, or the sheet's own text (what the edit sheet's list holds). shown: as the calendar writes it. */
  place: string; shown: string; organisation: string;
  start: string; end: string; travel: { before: string[]; after: string[] };
  status: "Planned" | "Confirmed"; members: BlockMember[]; volunteers: string[]; edited: boolean; editedBy: string | null;
};
export type BlockCtx<L extends BlockLabel> = { labels: L[]; places: PlaceMap; cities: Record<string, CityName>; cityIds: Map<string, string> };

/** What is saved for a volunteer, from the list under People or straight from a program: a name, and a 10-digit phone or none. */
export function volunteerBody(name: string, phone: string): { error: string } | { name: string; phone: string | null } {
  const n = name.replace(/\s+/g, " ").trim(), p = phone.replace(/\D/g, "").slice(-10);
  if (!n) return { error: "Enter a name." };
  if (p && p.length < 10) return { error: "The phone number needs 10 digits." };
  return { name: n, phone: p || null };
}
/** Whether a label shows the Volunteers field (Settings, Plan labels: "Allow volunteers other than ishangas"). */
export const showsVolunteers = (l: { allowVolunteers?: boolean | null } | null | undefined): boolean => !!l?.allowVolunteers;

/** A place as the blocks compare it: "c:<city id>" for a centre (mapped, or by its own name), else its text; "" for none. */
const placeId = (t: string, c: { places: PlaceMap; cityIds: Map<string, string> }) => {
  const k = placeKey(t), m = k ? c.places[k] : undefined;
  if (!k) return "";
  const id = m?.kind === "centre" && m.city_id ? m.city_id : !m || m.kind === "centre" ? c.cityIds.get(t.trim().toLowerCase()) : undefined;
  return id ? `c:${id}` : `t:${k}`;
};

/** The programs, one block each. A request's block holds the Ishangas on it, and takes in their plans and sheet days when these are its own dates
 *  plus travel days. Other plans and sheet days join the program they were saved with (while they still agree with it); the rest are one program when
 *  they have the same label, the same place and at least one day together. Without a place they are never joined. */
export function buildBlocks<R extends CalReq & { created_at?: string | null }, L extends BlockLabel>(o: BlockCtx<L> & {
  plans: PlanRow[]; rows: DayRow[]; reqs: R[]; reqLabel: (r: R) => L | null; active: readonly string[]; extras?: Map<string, string[]>;
  programs?: ProgramRow[]; volunteers?: { program_id: string; volunteer_id: string }[];
}): Block[] {
  type Piece = { src: "sheet" | "app"; planId?: string; teacher_id: string; start: string; end: string; label: L | null; title: string; place: string; pid: string; org: string; program: string | null; status: "Planned" | "Confirmed"; edited: boolean; by: string | null; used?: boolean };
  const byId = new Map(o.labels.map((l) => [l.id, l]));
  const full = (id: string, t: string) => (id.startsWith("c:") ? o.cities[id.slice(2)]?.name ?? t.trim() : t.trim());
  const shown = (id: string, t: string) => { const c = id.startsWith("c:") ? o.cities[id.slice(2)] : undefined; return c ? (c.short_name ?? "").trim() || c.name : t.trim(); };
  const kind = (x: { label: L | null; title: string }) => (x.label ? `l:${x.label.id}` : `t:${sheetKey(x.title)}`);

  const pieces: Piece[] = o.plans.map((p) => ({ src: "app", planId: p.id, teacher_id: p.teacher_id, start: p.start_date, end: p.end_date ?? p.start_date, label: (p.label_id && byId.get(p.label_id)) || null, title: "Planned",
    place: p.place ?? "", pid: placeId(p.place ?? "", o), org: p.organisation ?? "", program: p.program_id ?? null, status: p.status, edited: false, by: null }));
  let cur: Piece | null = null;
  for (const e of [...o.rows].sort((a, b) => a.teacher_id.localeCompare(b.teacher_id) || a.entry_date.localeCompare(b.entry_date))) {
    const prog = e.program_text.trim(), place = e.place_text.trim();
    if (!prog && !place) { cur = null; continue; }
    const label = prog ? matchSheetLabel(prog, place, o.labels) : null, pid = placeId(place, o);
    if (cur && cur.teacher_id === e.teacher_id && addDays(cur.end, 1) === e.entry_date && cur.pid === pid && kind(cur) === kind({ label, title: prog })) {
      cur.end = e.entry_date; cur.org ||= e.organisation ?? ""; cur.program ??= e.program_id ?? null;
      if (e.edited_in_app) { cur.edited = true; cur.by = e.edited_by ?? cur.by; }
      continue;
    }
    cur = { src: "sheet", teacher_id: e.teacher_id, start: e.entry_date, end: e.entry_date, label, title: prog, place, pid, org: e.organisation ?? "", program: e.program_id ?? null, status: "Planned", edited: !!e.edited_in_app, by: e.edited_in_app ? e.edited_by ?? null : null };
    pieces.push(cur);
  }
  const runOf = (p: Piece): PlanRun<L> | null => (p.label ? { src: p.src, teacher_id: p.teacher_id, start: p.start, end: p.end, label: p.label, cityId: p.pid.startsWith("c:") ? p.pid.slice(2) : null, anyCentre: p.src === "app" && !p.pid, place: p.place } : null);

  const programs = new Map((o.programs ?? []).map((p) => [p.id, p])), byReq = new Map((o.programs ?? []).filter((p) => p.request_id).map((p) => [p.request_id!, p]));
  const vols = new Map<string, string[]>();
  for (const v of o.volunteers ?? []) vols.set(v.program_id, [...(vols.get(v.program_id) ?? []), v.volunteer_id]);
  const reqs = o.reqs.filter((r) => !!r.start_date && o.active.includes(r.status));
  const out: Block[] = [];
  const uniq = (xs: string[]) => Array.from(new Set(xs)).sort();
  const allRuns = pieces.map(runOf).filter((x): x is PlanRun<L> => !!x);

  for (const r of reqs) {
    const people = [...(r.teacher_id ? [r.teacher_id] : []), ...(o.extras?.get(r.id) ?? [])];
    const rec = byReq.get(r.id);
    if (!people.length && !(rec && (vols.get(rec.id) ?? []).length)) continue;
    const lab = o.reqLabel(r), end = r.end_date ?? r.start_date!;
    const before: string[] = [], after: string[] = [];
    const members = people.map((tid): BlockMember => {
      const days = tid === r.teacher_id ? requestDays(r.start_date, end) : coverOf(tid, allRuns, r, lab).days, extra: string[] = [];
      for (const p of pieces) {
        const run = p.teacher_id === tid ? runOf(p) : null;
        if (!run || !runFitsRequest(run, r, lab)) continue;
        const t = travelDays(run, r, allowed(run.label));
        if (t) { before.push(...t.before); after.push(...t.after); extra.push(...t.before, ...t.after); }
        if (t || (run.start >= r.start_date! && run.end <= end)) p.used = true;
      }
      return { teacher_id: tid, src: "request", days: uniq([...days, ...extra]), edited: false };
    });
    const cid = r.city_id ? `c:${r.city_id}` : "", at = r.place?.trim() ?? "";
    out.push({ key: `r${r.id}`, src: "request", programId: rec?.id ?? null, requestId: r.id, standsFor: [r.id], labelId: lab?.id ?? null, label: lab?.name ?? calBase(r.program_name), program: calBase(r.program_name), colour: lab?.colour ?? NEUTRAL_CHIP,
      place: r.cities?.name ?? "", shown: [shown(cid, r.cities?.name ?? ""), at].filter(Boolean).join(" · "), organisation: rec?.organisation ?? "", start: r.start_date!, end, travel: { before: uniq(before), after: uniq(after) },
      status: r.status === "Submitted" ? "Planned" : "Confirmed", members, volunteers: rec ? vols.get(rec.id) ?? [] : [], edited: false, editedBy: null });
  }

  type Group = { program: string | null; xs: Piece[] };
  const groups: Group[] = [];
  const agrees = (p: Piece, g: ProgramRow) => (p.label ? p.label.id === g.label_id : !g.label_id && sheetKey(p.title) === sheetKey(g.title)) && p.pid === placeId(g.place, o);
  const together = (a: Piece, b: Piece) => !!a.pid && a.pid === b.pid && kind(a) === kind(b) && a.start <= b.end && b.start <= a.end;
  const left = pieces.filter((p) => !p.used), loose: Piece[] = [];
  for (const p of left) {
    const g = p.program ? programs.get(p.program) : undefined;
    if (!g || g.request_id || !agrees(p, g)) { loose.push(p); continue; }
    const had = groups.find((x) => x.program === g.id);
    if (had) had.xs.push(p); else groups.push({ program: g.id, xs: [p] });
  }
  for (const p of loose) {
    const hit = groups.filter((g) => g.xs.some((x) => together(x, p)));
    const into = hit.find((g) => g.program) ?? hit[0];
    if (!into) { groups.push({ program: null, xs: [p] }); continue; }
    into.xs.push(p);
    for (const g of hit) if (g !== into && !g.program) { into.xs.push(...g.xs); groups.splice(groups.indexOf(g), 1); }
  }
  for (const p of o.programs ?? []) if (!p.request_id && (p.unassigned || (vols.get(p.id) ?? []).length) && !groups.some((g) => g.program === p.id)) groups.push({ program: p.id, xs: [] });

  // Days the app left blank, by the program they were taken from: that program was edited too.
  const cut = new Map(o.rows.filter((e) => e.edited_in_app && e.program_id && !e.program_text.trim() && !e.place_text.trim()).map((e) => [e.program_id!, e.edited_by ?? null]));
  for (const g of groups) {
    const rec = g.program ? programs.get(g.program) : undefined, x = g.xs[0], v = rec ? vols.get(rec.id) ?? [] : [];
    const label = x ? x.label : (rec?.label_id && byId.get(rec.label_id)) || null, title = x ? x.title : rec!.title, pt = x ? x.place : rec!.place, pid = x ? x.pid : placeId(rec!.place, o);
    const ends = [...g.xs.map((p) => ({ start: p.start, end: p.end })), ...(rec && (v.length || !g.xs.length) ? [{ start: rec.start_date, end: rec.end_date }] : [])];
    const start = ends.map((e) => e.start).sort()[0], end = ends.map((e) => e.end).sort().reverse()[0];
    const fits = reqs.filter((r) => g.xs.some((p) => { const run = runOf(p); return !!run && runFitsRequest(run, r, o.reqLabel(r)); })).sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? "") || a.id.localeCompare(b.id));
    // A request nobody is on yet: the run's days around it are travel days too.
    const t = label && start ? fits.filter((r) => !r.teacher_id).map((r) => travelDays({ start, end }, r, allowed(label))).find((d) => !!d) : null;
    out.push({ key: g.program ? `p${g.program}` : `${x.src[0]}${x.planId ?? `${x.teacher_id}|${x.start}`}`, src: g.xs.some((p) => p.src === "sheet") ? "sheet" : "app", programId: g.program, requestId: null, standsFor: fits.map((r) => r.id),
      labelId: label?.id ?? null, label: label?.name ?? (title || "Planned"), program: label?.program || label?.name || title, colour: label?.colour ?? NEUTRAL_CHIP, place: full(pid, pt), shown: shown(pid, pt),
      organisation: rec?.organisation || g.xs.find((p) => p.org)?.org || "", start, end, travel: t ?? { before: [], after: [] }, status: g.xs.find((p) => p.src === "app")?.status ?? rec?.status ?? "Planned",
      members: g.xs.map((p) => ({ teacher_id: p.teacher_id, src: p.src, planId: p.planId, days: span(p.start, p.end), edited: p.edited })), volunteers: v, 
      // A sheet program someone changed in the app: its days, who is on it, its organisation or its volunteers.
      edited: g.xs.some((p) => p.edited) || (g.xs.some((p) => p.src === "sheet") && !!rec && (g.xs.some((p) => p.src === "app") || cut.has(rec.id) || !!rec.organisation || v.length > 0)),
      editedBy: g.xs.find((p) => p.by)?.by ?? (rec ? cut.get(rec.id) ?? null : null) });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.label.localeCompare(b.label) || a.shown.localeCompare(b.shown) || a.key.localeCompare(b.key));
}

/** Whether a block belongs on the Program calendar: a centre's request always does; anything else when its label is marked as a program.
 *  A sheet entry that matches no label is not one. flagged false: the mark is not there yet (before SQL 204), so everything is shown. */
export const isProgramBlock = (b: Pick<Block, "src" | "labelId">, labels: Map<string, BlockLabel>, flagged: boolean): boolean => !flagged || b.src === "request" || (!!b.labelId && !!labels.get(b.labelId)?.isProgram);

/** The first and last day a block is drawn on: its dates and its travel days. */
export const blockSpan = (b: Pick<Block, "start" | "end" | "travel">): Range => ({ start: b.travel.before[0] && b.travel.before[0] < b.start ? b.travel.before[0] : b.start, end: [...b.travel.after, b.end].sort().reverse()[0] });
export const isTravelDay = (b: Pick<Block, "travel">, d: string) => b.travel.before.includes(d) || b.travel.after.includes(d);
/** The Ishangas on a block, each once. */
export const blockPeople = (b: Pick<Block, "members">): string[] => Array.from(new Set(b.members.map((m) => m.teacher_id)));

/** Programs with nobody on them, neither an Ishanga nor a volunteer, on at least one of these dates. */
export const isUnassigned = (b: Pick<Block, "members" | "volunteers">): boolean => !b.members.length && !b.volunteers.length;
export const unassignedBlocks = (blocks: Block[], from: string, to: string): Block[] => blocks.filter((b) => isUnassigned(b) && b.start <= to && b.end >= from);

/** The filters each program of the Program calendar answers to, by block key. The Ishanga calendar's own rules (calendarCells, calendarMarks,
 *  requestMatches, openCircles, chipState), read for the Ishangas on the program on its days between today and last, so the two calendars agree
 *  on everyone who is on both.
 *  plans, sheet and reqs: the ones in these dates, as the Ishanga calendar holds them. */
export function blockFilterKeys<P extends CalPlan, R extends CalReq, L extends BlockLabel>(o: {
  blocks: Block[]; plans: P[]; reqs: R[]; labels: L[]; reqLabel: (r: R) => L | null; sheet: Map<string, { program_text: string; place_text: string }>;
  synced: boolean; syncDay: string; coveredTo: string; places: PlaceMap; cities: Record<string, CityName>; cityIds: Map<string, string>;
  extraRows: { request_id: string; teacher_id: string }[] | null; cleared: Set<string>; edited: Set<string>;
  inApp: (program: string) => boolean; onCal: (teacherId: string) => boolean; active: readonly string[]; today: string; last: string;
}): Map<string, ChipFilter[]> {
  const { plans, reqs, labels, reqLabel, places, cityIds, cities, today, last, active, inApp, cleared, edited, synced, syncDay, coveredTo } = o;
  const sheet: typeof o.sheet = synced ? o.sheet : new Map();
  const extras = extrasByRequest(o.extraRows, new Map(reqs.map((r) => [r.id, r.teacher_id])));
  const spans = extraSpans(reqs, extras, planRuns({ plans, sheet, labels, places, cityIds }), reqLabel, { sheet, labels, places, cleared });
  const cells = calendarCells({ plans, reqs, labels, reqLabel, today, last, inApp, spans });
  const marks = calendarMarks({ cells, labels, reqLabel, synced, syncDay, coveredTo, sheet, cityIds, places, cleared, edited });
  // Someone who is not on the Ishanga calendar (satsang Ishangas) has no days in the sheet to differ from; their plans still expect a request.
  Array.from(marks.keys()).forEach((k) => { if (!o.onCal(k.slice(0, k.indexOf("|")))) marks.delete(k); });
  const chips = new Map<string, SheetChip>();
  sheet.forEach((e, k) => { const c = sheetChip(e, labels, places, cities); if (c) chips.set(k, c); });
  const matched = requestMatches({ plans, sheet, labels, places, cityIds, reqs, reqLabel, from: today, to: last, active, extras });
  const circles = openCircles({ cells, marks, sheetChips: chips, labels, onCal: () => true, requests: reqs, active, inApp, today, cityIds, cities, matched });
  const inSheet = new Set(Array.from(chips.keys(), (k) => k.slice(0, k.indexOf("|"))));
  const byId = new Map(labels.map((l) => [l.id, l]));
  const out = new Map<string, ChipFilter[]>();
  for (const b of o.blocks) {
    const keys = new Set<ChipFilter>(), lab = b.labelId ? byId.get(b.labelId) : undefined;
    if (isUnassigned(b)) keys.add("unassigned");
    if (b.src === "request") keys.add(b.status === "Confirmed" && b.members.length ? "confirmed" : "received");
    // Nobody is on it: a request can still have come for it (same program, centre and dates).
    else if (!b.members.length && lab) {
      const run: PlanRun<L> = { src: "app", teacher_id: "", start: b.start, end: b.end, label: lab, cityId: cityIds.get(b.place.trim().toLowerCase()) ?? null, anyCentre: !b.place.trim(), place: b.place };
      if (b.end >= today && expectsRequest(lab, inApp)) keys.add(reqs.some((r) => active.includes(r.status) && runFitsRequest(run, r, reqLabel(r))) ? "received" : "norequest");
    }
    for (const m of b.members) for (const d of m.days) {
      if (d < today || d > last || isTravelDay(b, d)) continue;
      const k = `${m.teacher_id}|${d}`, x = cells.get(k), mk = marks.get(k);
      const own = !!x && (m.src === "request" ? x.req?.id === b.requestId : m.src === "app" && x.plan?.id === m.planId);
      let state: ChipState | null = null;
      if (own && m.src === "app") state = chipState({ src: "app", confirmed: x!.status === "Confirmed", expects: expectsRequest(lab, inApp), mark: matchMark(matched.get(k), m.teacher_id), circle: circles.get(k)?.src });
      // A sheet day with a plan or request of its own in the app: that one has the state, as on the Ishanga calendar.
      else if (m.src === "sheet" && !x) state = chipState({ src: "sheet", expects: expectsRequest(lab, inApp), mark: matchMark(matched.get(k), m.teacher_id), circle: circles.get(k)?.src });
      const differs = !!mk && (own || (m.src === "sheet" && mk.kind === "differs"));
      cellFilterKeys({ state, differs, appOnly: own && mk?.kind === "missing" && inSheet.has(m.teacher_id) }).forEach((f) => keys.add(f));
    }
    out.set(b.key, CHIP_FILTERS.map((f) => f.k).filter((f) => keys.has(f)));
  }
  return out;
}

/** "5 Jan", "4 to 6 Jan", "30 Dec to 2 Jan". */
export function rangeWords(a: string, b: string): string {
  return a === b ? dayMon(a) : a.slice(0, 7) === b.slice(0, 7) ? `${+a.slice(8)} to ${dayMon(b)}` : `${dayMon(a)} to ${dayMon(b)}`;
}

/** The quiet notes under a person in a picker: what they are on, or travelling for, on these dates. Never a reason they cannot be chosen.
 *  who: an Ishanga's or a volunteer's id. except: the block being edited. */
export function personNotes(blocks: Block[], who: { teacher?: string; volunteer?: string }, a: string, b: string, except?: string | null): string[] {
  const out: string[] = [];
  for (const x of blocks) {
    if (x.key === except) continue;
    const days = who.teacher ? x.members.filter((m) => m.teacher_id === who.teacher).flatMap((m) => m.days) : who.volunteer && x.volunteers.includes(who.volunteer) ? span(x.start, x.end) : [];
    const hit = Array.from(new Set(days)).filter((d) => d >= a && d <= b).sort();
    if (!hit.length) continue;
    const what = [x.program || x.label, x.shown].filter(Boolean).join(", ");
    const say = (w: string, ds: string[]) => { if (ds.length) out.push(`${w} ${what} (${rangeWords(ds[0], ds[ds.length - 1])}). Check with them before assigning.`); };
    say("On", hit.filter((d) => !isTravelDay(x, d)));
    say("Travelling before", hit.filter((d) => x.travel.before.includes(d)));
    say("Travelling after", hit.filter((d) => x.travel.after.includes(d)));
  }
  return out;
}

// ---------- What saving the edit sheet writes (calendar_save and calendar_remove, SQL 202) ----------

export type ProgramForm = { labelId: string | null; label: string; title: string; place: string; organisation: string; start: string; end: string; status: "Planned" | "Confirmed"; people: string[]; volunteers: string[] | null };
export type DayRef = { teacher_id: string; entry_date: string };
export type SavePayload = {
  program_id: string | null; request_id: string | null; label_id: string | null; title: string; start: string; end: string; place: string; organisation: string; status: string; volunteers: string[] | null; /** No one is on it yet: it stays on the calendar by itself. */ unassigned: boolean;
  place_map: { place_key: string; place_text: string; city_id: string } | null;
  entries: (DayRef & { program_text: string; place_text: string; edited: boolean })[]; blanks: DayRef[];
  plans: { id: string | null; teacher_id: string; start: string; end: string }[]; drop_plans: string[];
};

/** A person's days when the program moves from old to now: someone there the whole time stays so; someone there for part keeps their part, moving with
 *  the end they shared and cut to the new dates. Someone whose part falls outside gets the whole of the new dates. */
export function movedDays(days: string[], old: Range, now: Range): Range {
  const a = days[0], b = days[days.length - 1];
  if (old.start === now.start && old.end === now.end) return { start: a, end: b };
  const start = a <= old.start ? now.start : a < now.start ? now.start : a, end = b >= old.end ? now.end : b > now.end ? now.end : b;
  return start <= end ? { start, end } : now;
}

/** Everything one save writes. A sheet program stays in the sheet's days (marked as edited where they change), an app plan stays a plan, and an Ishanga
 *  added to either gets an app plan. replaces: other programs of the sheet the new dates would write over, for the person to agree to. */
export function savePayload<L extends BlockLabel>(o: { block: Block | null; form: ProgramForm; rows: Map<string, DayRow>; ctx: BlockCtx<L> }): { payload: SavePayload; replaces: (DayRef & { was: string })[] } {
  const { block: b, form: f, ctx } = o;
  const p: SavePayload = { program_id: b?.programId ?? null, request_id: b?.requestId ?? null, label_id: f.labelId, title: f.labelId ? "" : f.title.trim(), start: f.start, end: f.end, place: f.place.trim(), organisation: f.organisation.trim(), status: f.status, volunteers: f.volunteers, unassigned: b?.src !== "request" && !f.people.length && !(f.volunteers ?? b?.volunteers ?? []).length, place_map: null, entries: [], blanks: [], plans: [], drop_plans: [] };
  const replaces: (DayRef & { was: string })[] = [];
  if (b?.src === "request") return { payload: { ...p, label_id: b.labelId, title: b.labelId ? "" : b.label, start: b.start, end: b.end, place: b.place, status: b.status }, replaces };
  const sameProg = !!b && (b.labelId ? b.labelId === f.labelId : !f.labelId && f.title.trim() === b.label), samePlace = !!b && placeKey(b.place) === placeKey(f.place);
  const inSheet = !!b?.members.some((m) => m.src === "sheet" && f.people.includes(m.teacher_id));
  let placeText = f.place.trim();
  if (inSheet && !samePlace && placeText) {
    // The sheet's days hold a place as text: the centre's own name when it means that centre, else a text already matched to it.
    const city = ctx.cityIds.get(placeText.toLowerCase()), k = placeKey(placeText), m = ctx.places[k];
    if (city && !(m?.kind === "centre" && m.city_id === city)) {
      const known = Object.entries(ctx.places).find(([, x]) => x.kind === "centre" && x.city_id === city)?.[0];
      if (known) placeText = known; else if (!m) p.place_map = { place_key: k, place_text: placeText, city_id: city };
    }
  }
  const old = b ? { start: b.start, end: b.end } : null, now = { start: f.start, end: f.end };
  for (const m of b?.members ?? []) {
    const stays = f.people.includes(m.teacher_id);
    if (m.src === "app") { if (stays) { const r = movedDays(m.days, old!, now); p.plans.push({ id: m.planId!, teacher_id: m.teacher_id, ...r }); } else p.drop_plans.push(m.planId!); continue; }
    const r = stays ? movedDays(m.days, old!, now) : null, keep = new Set(r ? span(r.start, r.end) : []);
    for (const d of m.days) if (!keep.has(d)) p.blanks.push({ teacher_id: m.teacher_id, entry_date: d });
    keep.forEach((d) => {
      const had = o.rows.get(`${m.teacher_id}|${d}`), mine = m.days.includes(d);
      const like = mine ? had : o.rows.get(`${m.teacher_id}|${m.days[0]}`);
      const e = { teacher_id: m.teacher_id, entry_date: d, program_text: sameProg && like ? like.program_text : f.labelId ? f.label : f.title.trim(), place_text: samePlace && like ? like.place_text : placeText };
      const was = had && !mine ? [had.program_text.trim(), had.place_text.trim()].filter(Boolean).join(", ") : "";
      if (was) replaces.push({ teacher_id: m.teacher_id, entry_date: d, was });
      p.entries.push({ ...e, edited: !mine || !had || had.program_text !== e.program_text || had.place_text !== e.place_text });
    });
  }
  const had = new Set((b?.members ?? []).map((m) => m.teacher_id));
  for (const t of f.people) if (!had.has(t)) p.plans.push({ id: null, teacher_id: t, ...now });
  return { payload: p, replaces };
}

/** Removing a whole program: its sheet days left blank and marked, its plans deleted. */
export function removePayload(b: Block): { program_id: string | null; blanks: DayRef[]; drop_plans: string[] } {
  return { program_id: b.programId, blanks: b.members.filter((m) => m.src === "sheet").flatMap((m) => m.days.map((d) => ({ teacher_id: m.teacher_id, entry_date: d }))), drop_plans: b.members.flatMap((m) => (m.planId ? [m.planId] : [])) };
}

// ---------- The history of one program's days (SQL 202, ishanga_calendar_history) ----------

export type DayHistory = { at: string | Date; teacher_id: string | null; volunteer_id: string | null; entry_date: string; kind: HistoryKind | "follow"; source: "sheet" | "app"; by_name: string; old_program: string; new_program: string; old_place: string; new_place: string; old_organisation: string; new_organisation: string };
export type HistoryGroup = Omit<DayHistory, "at" | "teacher_id" | "volunteer_id" | "entry_date"> & { at: number; from: string; to: string; people: string[] };

/** Newest first. The same change by the same person at the same moment is one line: consecutive days together, and everyone it was made for together. */
export function groupHistory(rows: DayHistory[]): HistoryGroup[] {
  const sig = (x: DayHistory) => JSON.stringify([+new Date(x.at), x.kind, x.source, x.by_name, x.old_program, x.new_program, x.old_place, x.new_place, x.old_organisation, x.new_organisation]);
  const who = (x: DayHistory) => x.teacher_id ?? x.volunteer_id ?? "";
  const runs: { k: string; g: HistoryGroup }[] = [];
  let last: { s: string; w: string; g: HistoryGroup } | null = null;
  for (const x of [...rows].sort((a, b) => sig(a).localeCompare(sig(b)) || who(a).localeCompare(who(b)) || a.entry_date.localeCompare(b.entry_date))) {
    const s = sig(x), w = who(x);
    if (last && last.s === s && last.w === w && addDays(last.g.to, 1) === x.entry_date) { last.g.to = x.entry_date; continue; }
    const { teacher_id: _t, volunteer_id: _v, entry_date: d, at: t, ...rest } = x;
    void _t; void _v;
    const g: HistoryGroup = { ...rest, at: +new Date(t), from: d, to: d, people: w ? [w] : [] };
    last = { s, w, g };
    runs.push({ k: s, g });
  }
  const out = new Map<string, HistoryGroup>();
  for (const { k, g } of runs) { const id = `${k}|${g.from}|${g.to}`, had = out.get(id); if (had) had.people.push(...g.people); else out.set(id, g); }
  return Array.from(out.values()).sort((a, b) => b.at - a.at || a.from.localeCompare(b.from));
}

/** One history line: "4 to 6 Jan added", and what it was or became. */
export function historyWordsOf(g: HistoryGroup): { head: string; detail: string } {
  const what = (p: string, pl: string, o: string) => [p, pl, o].filter(Boolean).join(", ");
  const head = `${rangeWords(g.from, g.to)} ${g.kind === "follow" ? "set to follow the sheet again" : g.kind}`;
  if (g.kind === "added") return { head, detail: what(g.new_program, g.new_place, g.new_organisation) };
  if (g.kind === "removed") return { head, detail: what(g.old_program, g.old_place, g.old_organisation) };
  if (g.kind === "follow") return { head, detail: "" };
  const parts = ([["", g.old_program, g.new_program], ["Place: ", g.old_place, g.new_place], ["Organisation: ", g.old_organisation, g.new_organisation]] as const).filter(([, a, b]) => a !== b).map(([l, a, b]) => `${l}${a || "not set"} → ${b || "not set"}`);
  return { head, detail: parts.join(" · ") };
}
