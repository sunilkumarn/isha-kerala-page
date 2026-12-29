/** Pure helpers for the Website pages under Settings (sessions, programs, volunteering). No imports, so the tests can load them. */

/** Which sessions a view lists, as a PostgREST "or" filter. A session with no start date counts as current. */
export function sessionViewFilter(past: boolean, today: string): string {
  return past
    ? `end_date.lt.${today},and(end_date.is.null,start_date.lt.${today})`
    : `start_date.gte.${today},start_date.is.null,end_date.gte.${today}`;
}

export type SessionForm = {
  id: string | null; program: string; city: string; venue: string; contact: string; start: string; end: string; from: string; to: string;
  language: string; published: boolean; reg: boolean; link: string; walkin: boolean;
};
export const isWebLink = (v: string) => /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(v.trim());

export type OnlineSetup = { name: string; online: boolean | null; program_id: string | null };
/** Is this website program online (Program setup)? A program inside another (one per language) follows it. When a program that is not online
 *  shares the same website program, a session that has a venue keeps it. */
export function siteOnline(setups: OnlineSetup[], p: { id?: string | number | null; parent_id?: string | number | null } | null | undefined, hasVenue = false): boolean {
  const ids = [p?.id, p?.parent_id].filter((x) => x != null).map(String);
  const mine = setups.filter((x) => x.program_id != null && ids.includes(String(x.program_id)));
  return mine.some((x) => x.online) && (!hasVenue || mine.every((x) => x.online));
}

/** What is wrong with the session form, or null. A session of an online program has a centre and no venue. */
export function sessionProblem(f: SessionForm, online = false): string | null {
  if (online && (!f.program || !f.city)) return "Choose a program and a centre.";
  if (!online && (!f.program || !f.venue)) return "Choose a program and a venue.";
  if (!f.start) return "Choose a start date.";
  if (f.end && f.end < f.start) return "The end date is before the start date.";
  if (f.from && f.to && (!f.end || f.end === f.start) && f.to <= f.from) return "The end time is not after the start time.";
  if (f.reg && f.link.trim() && !isWebLink(f.link)) return "The registration link must start with https://";
  return null;
}

type P = { id: string; name: string; parent_id: string | null };
/** Programs in order, each followed by the ones shown inside it. A parent that is missing (or a loop) never hides a program. */
export function programRows<T extends P>(all: T[]): { p: T; depth: number }[] {
  const ids = new Set(all.map((x) => x.id)), seen = new Set<string>(), out: { p: T; depth: number }[] = [];
  const sorted = [...all].sort((a, b) => a.name.localeCompare(b.name));
  const put = (p: T, depth: number) => {
    if (seen.has(p.id)) return;
    seen.add(p.id); out.push({ p, depth });
    sorted.filter((c) => c.parent_id === p.id).forEach((c) => put(c, depth + 1));
  };
  sorted.filter((p) => !p.parent_id || !ids.has(p.parent_id)).forEach((p) => put(p, 0));
  sorted.forEach((p) => put(p, 0));
  return out;
}
/** The programs this one may be shown inside: not itself, and nothing already inside it. */
export function parentChoices<T extends P>(all: T[], id: string | null): T[] {
  const inside = new Set<string>(id ? [id] : []);
  for (let n = -1; n !== inside.size;) { n = inside.size; for (const p of all) if (p.parent_id && inside.has(p.parent_id)) inside.add(p.id); }
  return all.filter((p) => !inside.has(p.id)).sort((a, b) => a.name.localeCompare(b.name));
}

/** One CSV cell. Text from the public form that a spreadsheet would run as a formula gets a leading apostrophe. */
export function csvCell(v: string): string {
  const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return `"${s.replace(/"/g, '""')}"`;
}
