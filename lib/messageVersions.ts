/**
 * Message versions: which text a request's card shows, and the approve / unapprove / make active / attach rules.
 * Pure (no imports at run time), used by the server that fills a card, the Messages screen and the tests.
 * The database functions in sql/177_message_versions.sql apply the same rules to the stored rows.
 */
import type { MsgRequest, Variant } from "./messageTags";

export type Versioning = "rolling" | "monthly";
export type MsgTemplate = { id: string; program_name: string; label_id: string | null; language: string | null; versioning: Versioning; active_version: string | null; active?: boolean | null };
export type MsgVersion = {
  id: string; template_id: string; version: number; period: string | null; body: string; status: "draft" | "approved";
  approved_by_name?: string | null; approved_at?: string | null; created_at?: string | null; updated_at?: string | null;
};
export type CardRequest = MsgRequest & { status: string; message_version_id?: string | null; message_detached?: boolean | null };
export type Store = { templates: MsgTemplate[]; versions: MsgVersion[] };

const LANGS = ["English", "Malayalam"];
const lang = (l: string | null | undefined) => (l === "Malayalam" ? "Malayalam" : "English");
const key = (n: string | null | undefined) => String(n ?? "").trim().replace(/\s*\(Private institution\)\s*$/i, "");
const days = (a: string | null, b: string | null) => (a ? Math.round((Date.parse(b && b >= a ? b : a) - Date.parse(a)) / 864e5) + 1 : 0);
export const periodOf = (start: string | null | undefined) => (start ? start.slice(0, 7) : null);
export const WEB_UPDATED = "Web updated";

/** The variant of a request in one language: the Plan label that fits its days and language, its message first, else the whole program's
 *  (sql/177 message_variant_for). */
export function variantOf(r: Pick<MsgRequest, "program_name" | "language" | "start_date" | "end_date">, language: string, templates: MsgTemplate[], variants: Variant[]): MsgTemplate | null {
  const prog = key(r.program_name), n = days(r.start_date, r.end_date);
  const label = variants
    .filter((v) => key(v.program_name) === prog && (!v.days || v.days === n) && (!v.language || v.language === r.language))
    .sort((a, b) => Number(!!b.days) + Number(!!b.language) - Number(!!a.days) - Number(!!a.language))[0] ?? null;
  const live = templates.filter((t) => t.active !== false && key(t.program_name) === prog && lang(t.language) === lang(language));
  return (label && live.find((t) => t.label_id === label.id)) || live.find((t) => !t.label_id) || null;
}

/** Why a card shows nothing (for the communication coordinator and admin; a centre coordinator just sees no block). */
export type Why = "not-web-updated" | "not-approved" | "no-active" | "not-attached" | "detached" | "no-month";
export const WHY_TEXT: Record<Why, string> = {
  "not-web-updated": "Not shown yet: the message appears once the request is Web updated.",
  "not-approved": "Not shown: this version is not approved.",
  "no-active": "Not shown: the message has no active version.",
  "not-attached": "Not shown: no version was attached when this request was Web updated. Use Change version.",
  detached: "Not shown: detached from the message.",
  "no-month": "Not shown: there is no approved message for this month.",
};
export type Card = { template: MsgTemplate; version: MsgVersion | null; why: Why | null; languages: string[]; language: string };

/** What a request's card shows. null = the program has no message at all (no block). Only an approved version ever shows,
 *  only once the request is Web updated. Rolling: the version attached to the request. Monthly: the approved message of the
 *  program's month and year in the language. */
export function cardFor(r: CardRequest, asked: string | null, store: Store, variants: Variant[]): Card | null {
  const has = LANGS.map((l) => [l, variantOf(r, l, store.templates, variants)] as const).filter(([, t]) => !!t) as [string, MsgTemplate][];
  if (!has.length) return null;
  const pref = (l: string[]) => l.find((x) => x === asked) ?? l.find((x) => x === lang(r.language)) ?? l[0];
  const byId = (id: string | null | undefined) => store.versions.find((v) => v.id === id) ?? null;
  const first = has.find(([l]) => l === pref(has.map(([x]) => x)))![1];

  if (first.versioning === "rolling") {
    const v = byId(r.message_version_id);
    const t = (v && store.templates.find((x) => x.id === v.template_id)) || first;
    const base = { template: t, languages: [lang(t.language)], language: lang(t.language) };
    if (r.status !== WEB_UPDATED) return { ...base, version: null, why: "not-web-updated" };
    if (r.message_detached) return { ...base, version: null, why: "detached" };
    if (!v) return { ...base, version: null, why: t.active_version ? "not-attached" : "no-active" };
    if (v.status !== "approved") return { ...base, version: v, why: "not-approved" };
    return { ...base, version: v, why: null };
  }
  const period = periodOf(r.start_date);
  const ok = has.map(([l, t]) => [l, t, store.versions.find((v) => v.template_id === t.id && v.period === period && v.status === "approved") ?? null] as const)
    .filter(([, , v]) => !!v);
  const languages = ok.map(([l]) => l);
  const l = pref(languages.length ? languages : has.map(([x]) => x));
  const row = ok.find(([x]) => x === l);
  const t = row ? row[1] : has.find(([x]) => x === l)![1];
  if (r.status !== WEB_UPDATED) return { template: t, version: row?.[2] ?? null, why: "not-web-updated", languages, language: l };
  return { template: t, version: row?.[2] ?? null, why: row ? null : "no-month", languages, language: l };
}

/* ---------- the rules the database functions apply ---------- */

const swap = (s: Store, t: MsgTemplate | null, vs: MsgVersion[] = s.versions): Store => ({ templates: t ? s.templates.map((x) => (x.id === t.id ? t : x)) : s.templates, versions: vs });
const tplOf = (s: Store, v: MsgVersion) => s.templates.find((t) => t.id === v.template_id)!;

/** Approve a draft. Rolling: it becomes the active version when asked, or when the variant has none. */
export function approve(s: Store, id: string, makeActive: boolean, body?: string): Store {
  const v = s.versions.find((x) => x.id === id);
  if (!v || v.status !== "draft") throw new Error("Only a draft can be approved.");
  const t = tplOf(s, v);
  const vs = s.versions.map((x) => (x.id === id ? { ...x, body: body ?? x.body, status: "approved" as const } : x));
  return swap(s, t.versioning === "rolling" && (makeActive || !t.active_version) ? { ...t, active_version: id } : null, vs);
}

/** Back to draft. When it was active, the newest other approved version becomes active, or none. Returns the active version's number. */
export function unapprove(s: Store, id: string): { store: Store; active: number | null } {
  const v = s.versions.find((x) => x.id === id);
  if (!v || v.status !== "approved") throw new Error("That version is not approved.");
  const t = tplOf(s, v);
  const vs = s.versions.map((x) => (x.id === id ? { ...x, status: "draft" as const } : x));
  let nt = t;
  if (t.active_version === id) {
    const next = vs.filter((x) => x.template_id === t.id && x.status === "approved").sort((a, b) => b.version - a.version)[0] ?? null;
    nt = { ...t, active_version: next?.id ?? null };
  }
  const act = vs.find((x) => x.id === nt.active_version);
  return { store: swap(s, nt, vs), active: act ? act.version : null };
}

/** Any approved version of a rolling message can be made active, also an older one. */
export function makeActive(s: Store, id: string): Store {
  const v = s.versions.find((x) => x.id === id);
  if (!v || v.status !== "approved" || tplOf(s, v).versioning !== "rolling") throw new Error("Only an approved version of a rolling message can be made active.");
  return swap(s, { ...tplOf(s, v), active_version: id });
}

/** The version a request gets as it becomes Web updated (rolling: the variant's active approved version; monthly: none). */
export function attachOnWebUpdated(r: CardRequest, before: string | null, s: Store, variants: Variant[]): string | null {
  if (r.status !== WEB_UPDATED || before === WEB_UPDATED || r.message_version_id || r.message_detached) return r.message_version_id ?? null;
  const t = variantOf(r, lang(r.language), s.templates, variants);
  if (!t || t.versioning !== "rolling" || !t.active_version) return null;
  const v = s.versions.find((x) => x.id === t.active_version);
  return v && v.status === "approved" ? v.id : null;
}

/** The next month after the newest one a monthly message has ("2027-02" → "2027-03"); this month when it has none. */
export function nextPeriod(periods: (string | null)[], today = new Date().toISOString().slice(0, 7)): string {
  const last = periods.filter((p): p is string => !!p).sort().pop();
  if (!last) return today;
  const [y, m] = last.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

/* ---------- the Communication lists ---------- */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Why a request's message is not ready yet, in plain words for the communication coordinator. */
export function notReadyText(why: Why, r: Pick<MsgRequest, "start_date">): string {
  if (why === "no-month") return r.start_date ? `No approved message for ${MONTHS[Number(r.start_date.slice(5, 7)) - 1]}` : "No approved message for this month";
  return ({ "not-web-updated": "Waiting for the web update", "not-approved": "The attached version is not approved", "no-active": "No active version",
    "not-attached": "No version attached", detached: "Detached from the message" } as Record<string, string>)[why];
}
export type CommItem = { list: "ready" | "wait" | "past"; why: string | null; version: MsgVersion | null; language: string };
/** Where a request sits on the Communication page, by its MESSAGE only (the creative never holds it back):
 *  ready = Web updated, an approved message applies and every detail is filled; wait = not yet, with the reason; past = the event ended.
 *  null = the program has no message. A ready message stays ready until the event ends (nothing marks it sent). */
export function commItem(r: CardRequest, store: Store, variants: Variant[], today: string, complete: (body: string, language: string) => boolean): CommItem | null {
  const card = cardFor(r, null, store, variants);
  if (!card) return null;
  const base = { version: card.version, language: card.language };
  if ((r.end_date ?? r.start_date ?? today) < today) return { ...base, list: "past", why: card.why ? notReadyText(card.why, r) : null };
  if (card.why) return { ...base, list: "wait", why: notReadyText(card.why, r) };
  if (!card.version || !complete(card.version.body, card.language)) return { ...base, list: "wait", why: "Some details are missing" };
  return { ...base, list: "ready", why: null };
}

/** The Communication list, with delivery: a program that tracks delivery moves a delivered message to Delivered (it stays there; sending
 *  another version later is done by hand). Other programs have no delivered state. Past wins once the event has ended. */
export function commList(it: CommItem, tracked: boolean, delivered: boolean): "ready" | "wait" | "delivered" | "past" {
  if (it.list === "past") return "past";
  if (tracked && delivered) return "delivered";
  return it.list;
}

/** One tap to download a creative: a Google Drive file link becomes Drive's own download address; any other link opens as it is
 *  (the host offers its download there, on phones too). */
export function downloadUrl(url: string): string {
  const m = /drive\.google\.com\/(?:file\/d\/([\w-]{10,})|open\?id=([\w-]{10,})|uc\?(?:[^#]*&)?id=([\w-]{10,}))/.exec(url ?? "");
  const id = m && (m[1] ?? m[2] ?? m[3]);
  return id ? `https://drive.google.com/uc?export=download&id=${id}` : url;
}
