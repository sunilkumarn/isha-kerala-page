export type Role = "scheduling" | "hatha_scheduling" | "web_update" | "admin" | "communication" | "creative_coordinator" | "creative_volunteer" | "requester" | "website_admin" | "mandala_scheduling";

export type Me = {
  email: string;
  full_name: string | null;
  phone?: string | null;
  roles: Role[];
  centre_ids: string[];
  plans_for?: string[];
  bell_seen_at?: string | null;
};

/** What a person can be allowed to plan on the Ishanga calendar. "full" is the Full time tag; the rest are capabilities. */
export const PLAN_GROUPS: [string, string][] = [["full", "Full-time ishangas"], ["IE", "Inner Engineering (IE)"], ["90 day", "90 day"], ["Satsang", "Satsang"], ["Guru Pooja", "Guru Pooja"], ["SPS", "SPS"], ["Hatha teacher", "Hatha teachers"], ["other", "Ishangas with no capability set"]];
/** The capability that makes someone a Hatha teacher, and, in a program's own list (Settings > Program setup), makes the program a Hatha one. */
export const HATHA_CAP = "Hatha teacher";
type PlanT = { full_time?: boolean; capabilities?: string[]; tags?: string[] };
export function ishangaGroups(t: PlanT): string[] {
  const have = [...(t.capabilities ?? []), ...(t.tags ?? [])].map((c) => c.toLowerCase());
  const g = PLAN_GROUPS.filter(([k]) => k !== "full" && k !== "other" && have.includes(k.toLowerCase())).map(([k]) => k);
  return g.length ? g : ["other"];
}
/** Full-time ishangas need the Full time permission whatever their capabilities. Everyone else needs any one of their capabilities. Mirrors can_plan_teacher in the database, which is the real check. */
export function canPlanFor(me: Me | null, t: PlanT): boolean {
  if (!me) return false;
  if (me.roles.includes("admin")) return true;
  if (!me.roles.includes("scheduling") && !me.roles.includes("hatha_scheduling")) return false;
  const mine = [...(me.plans_for ?? []), ...(me.roles.includes("hatha_scheduling") ? [HATHA_CAP] : [])];
  if (t.full_time) return mine.includes("full");
  return ishangaGroups(t).some((x) => mine.includes(x));
}

/** The Ishanga Calendar lists only full-time, 90 day, IE and Guru Pooja ishangas. Satsang ishangas and Hatha teachers have their own calendars.
 *  Shared by the calendar page, the sheet sync and the allotting suggestions. */
export function onCalendar(p: { full_time?: boolean | null; tags?: string[] | null; capabilities?: string[] | null }): boolean {
  return !!p.full_time || (p.tags ?? []).some((x) => x.toLowerCase() === "90 day") || (p.capabilities ?? []).some((c) => ["guru pooja", "ie"].includes(c.toLowerCase()));
}

/** The plan label a request stands for: a label of the same program whose language and number of days fit (when the label sets them),
 *  or the only label of that program. Null when none fits or several do. Shared by the Ishanga Calendar and the sheet sync. */
export function labelForRequest<L extends { program: string; progDays: number; language: string }>(r: { program_name: string; start_date: string | null; end_date: string | null; language: string | null }, labels: L[]): L | null {
  if (!r.start_date) return null;
  const days = daysBetween(r.start_date, r.end_date ?? r.start_date) + 1;
  const c = labels.filter((l) => l.program === r.program_name.replace(/\s*\(Private institution\)\s*$/i, ""));
  return c.find((l) => (!l.language || l.language === r.language) && (!l.progDays || l.progDays === days)) ?? (c.length === 1 ? c[0] : null);
}

export const STATUSES = [
  "Submitted",
  "Awaiting Web Update",
  "Web updated",
  "Postponed",
  "Cancelled",
  "Archived",
] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_STYLE: Record<string, string> = {
  Submitted: "bg-amber-50 text-amber-800 border-amber-200",
  "Awaiting Web Update": "bg-sky-50 text-sky-800 border-sky-200",
  "Web updated": "bg-emerald-50 text-emerald-800 border-emerald-200",
  Postponed: "bg-purple-50 text-purple-800 border-purple-200",
  Cancelled: "bg-rose-50 text-rose-800 border-rose-200",
  Archived: "bg-gray-100 text-gray-600 border-gray-200",
};

/** Which statuses a scheduler can move a request to, from its current status. */
export const NEXT_STATUS: Record<string, { to: Status; label: string }[]> = {
  Submitted: [
    { to: "Awaiting Web Update", label: "Confirm" },
    { to: "Cancelled", label: "Cancel" },
  ],
  "Awaiting Web Update": [
    { to: "Web updated", label: "Mark web updated" },
    { to: "Cancelled", label: "Cancel" },
  ],
  "Web updated": [
    { to: "Archived", label: "Archive" },
    { to: "Cancelled", label: "Cancel" },
  ],
  Postponed: [
    { to: "Submitted", label: "Reopen" },
    { to: "Cancelled", label: "Cancel" },
  ],
  Cancelled: [],   // a cancelled program stays cancelled; the centre raises a new request if it happens later
  Archived: [],
};

export type ProgramSetup = {
  name: string;
  active: boolean;
  /** The contact row (enquiry number by program type) this program uses; empty: the centre default number. Settings > Program setup. */
  contact_group?: string | null;
  conducted_by: string | null;
  fee: string | null;
  assignment: string | null;
  centre_requestable: boolean;
  internal_portal?: boolean;
  centre_can_choose?: boolean;
  centre_can_say_assigned?: boolean;
  centre_specific: boolean;
  default_city_id: string | null;
  note: string | null;
  form_group?: string | null;
  sort_order?: number | null;
  ask_language?: string | null;
  regional_ok?: boolean;
  venue_optional?: boolean;
  online?: boolean;
  show_reg_link?: boolean;
};

/** Everything the request panel shows, as the dashboard's lists load it. The Ishanga is embedded through requests.teacher_id by name
 *  (requests_teacher_id_fkey): since request_ishangas (SQL 174) there is a second path from requests to teachers, and an unnamed embed fails. The Ishanga Calendar loads one request with it when its card is opened. */
/** A row id (uuid). Anything else in a link's ?open= (an area name, a typo) must never reach a database filter: an id filter with a
 *  non-uuid value is a 400 from the database and the whole list fails with it. */
export function isUuid(s: string | null | undefined): s is string {
  return !!s && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}

export const REQUEST_COLS = "id, city_id, program_name, status, start_date, end_date, language, teacher_id, venue_id, details, created_by, created_at, updated_at, creative_state, creative_links, message_delivered_at, cities(name), venues(name, address, pincode, google_maps_url, name_ml, address_ml, ml_source), teachers!requests_teacher_id_fkey(name)";

export type RequestRow = {
  id: string;
  city_id: string;
  program_name: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  language: string | null;
  teacher_id: string | null;
  venue_id: string | null;
  details: Record<string, unknown> | null;
  created_by: string | null;
  created_at: string;
  cities?: { name: string } | null;
  venues?: { name: string; address?: string | null; pincode?: string | null; google_maps_url?: string | null; name_ml?: string | null; address_ml?: string | null; ml_source?: string | null } | null;
  teachers?: { name: string } | null;
  creative_state?: "Assigned" | "Review" | "Ready" | "Shared" | null;
  creative_links?: { name: string; url: string }[] | null;
  message_delivered_at?: string | null;
  /** Set by markOnline: the program is online, so the request has no venue. */
  online?: boolean;
};

/** An online program (Settings > Program setup) has no venue: it is not shown, asked or required. False while the column is not in the database. */
export const isOnline = (setup: { online?: boolean | null } | null | undefined): boolean => !!setup?.online;
/** The rows, with the requests of online programs marked. */
export function markOnline<T extends { program_name: string }>(rows: T[], setups: { name: string; online?: boolean | null }[]): T[] {
  const on = new Set(setups.filter(isOnline).map((x) => x.name));
  return on.size ? rows.map((r) => (on.has(r.program_name) ? { ...r, online: true } : r)) : rows;
}
/** What is missing in the request form's hall, venue and inquiry part, or null. An online program asks only for the inquiry contact. */
export function venueProblem(f: { online: boolean; meeting: boolean; atInstitution: boolean; hall: string; reg: string; contact: string; newVenue: string[] | null }): string | null {
  const need: [string, string][] = [...(f.online || f.meeting ? [] : [[f.hall, "hall booked"], [f.reg, "registrations expected"]] as [string, string][]), [f.contact, "first inquiry contact"]];
  const empty = need.filter(([v]) => !v.trim()).map(([, n]) => n);
  if (empty.length) return `Fill in: ${empty.join(", ")}.`;
  if (!f.online && !f.atInstitution && f.newVenue?.some((x) => !x.trim())) return "For a new venue, give the venue name and address, in English and in Malayalam.";
  return null;
}

/** The creative line on a request: only the creative's own state. The announcement message is a separate item (Communication) and no
 *  longer holds the creative's status back, so there is no "pending communication" step. plain is kept for the callers' wording. */
export function creativeForCentre(r: { program_name: string; status: string; creative_state?: string | null; message_delivered_at?: string | null }, plain = false): { label: string; tone: "wa" | "in" | "ok"; icon: string } | null {
  void plain;
  if (r.status !== "Awaiting Web Update" && r.status !== "Web updated") return null;
  // Creative work can start as soon as the programme is confirmed, so progress shows from then; "Creative pending" (nothing started) only once web updated.
  if (r.status === "Awaiting Web Update" && !r.creative_state) return null;
  const s = r.creative_state ?? null;
  if (!s) return { label: "Creative pending", tone: "wa", icon: "clock" };
  if (s === "Ready") return { label: "Creative ready", tone: "in", icon: "image" };
  if (s === "Shared") return { label: "Creative delivered", tone: "ok", icon: "checkc" };
  return { label: "Creative in progress", tone: "in", icon: "edit" };
}

export function isStaff(me: Me | null) {
  return !!me && me.roles.some((r) => r === "admin" || r === "scheduling" || r === "hatha_scheduling" || r === "web_update");
}

/** Hatha Scheduling without Program Scheduling or admin: handles the Hatha programs' requests only, and has no calendars.
 *  The same rule as hatha_only() in the database (sql/191), which is the real check. */
export function hathaOnlyRoles(roles: Iterable<string> | null | undefined): boolean {
  const r = new Set(roles ?? []);
  return r.has("hatha_scheduling") && !r.has("scheduling") && !r.has("admin");
}
export const isHathaOnly = (me: Me | null) => !!me && hathaOnlyRoles(me.roles);

/** The pages of the Calendars area. A Hatha-only person has none of them, by the menu or by a link. */
export const CALENDAR_PAGES = ["/scheduling/ishangas", "/scheduling/program-calendar", "/scheduling/satsang", "/scheduling/settings/ishanga-sync", "/scheduling/share"];
export const isCalendarPage = (path: string) => CALENDAR_PAGES.some((p) => path === p || path.startsWith(`${p}/`));

/** A Hatha program: one whose capabilities in Program setup include Hatha teacher, the same list the teacher picker goes by. No program is
 *  named in code, so one added in Settings counts at once. A private institution program with no row of its own follows its base program.
 *  Mirrors is_hatha_program in the database (sql/191). */
export function isHathaProgram(program: string, setups: { name: string; capabilities?: string[] | null }[]): boolean {
  const s = setups.find((x) => x.name === program) ?? setups.find((x) => x.name === baseName(program));
  return (s?.capabilities ?? []).some((c) => c.trim().toLowerCase() === HATHA_CAP.toLowerCase());
}

export function formatDateRange(start: string | null, end: string | null) {
  if (!start) return "Date to be decided";
  const fmt = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  return end && end !== start ? `${fmt(start)} – ${fmt(end)}` : fmt(start);
}

/** Anyone on the creative team: the coordinator assigns and reviews, a volunteer works on what is assigned to them. */
export function isCreative(me: Me | null) {
  return !!me && (me.roles.includes("admin") || me.roles.includes("creative_coordinator") || me.roles.includes("creative_volunteer"));
}

export function isCreativeCoordinator(me: Me | null) {
  return !!me && (me.roles.includes("admin") || me.roles.includes("creative_coordinator"));
}

export function isAdmin(me: Me | null) {
  return !!me && me.roles.includes("admin");
}

/** The website admin (and admin): website sessions, website programs, centre images and the volunteering list. */
export function isWebsiteAdmin(me: Me | null) {
  return !!me && (me.roles.includes("admin") || me.roles.includes("website_admin"));
}

/** Someone who is only a website admin: they raise no requests, so they have no Home and no New request. */
export function isWebsiteOnly(me: Me | null) {
  return !!me && me.roles.length > 0 && me.roles.every((r) => r === "website_admin");
}

/** The communication coordinator (and admin) manage message templates. */
export function canTemplates(me: Me | null) {
  return !!me && (me.roles.includes("admin") || me.roles.includes("communication"));
}

/** The announcement message on a request starts closed for the admin, scheduling, web update and creative people. It is open for those who send it:
 *  a centre coordinator, and someone who only does communication. */
export function foldMessage(me: Me | null) {
  return isStaff(me) || !!me?.roles.some((x) => x === "admin" || x === "creative_coordinator" || x === "creative_volunteer");
}

/** Settings pages are visible to every volunteer role; only the admin can change them (templates: admin or communication). */
export function canSettings(me: Me | null) {
  return isStaff(me) || canTemplates(me);
}

export const ACTIVE_STATUSES = ["Submitted", "Awaiting Web Update", "Web updated"];

export function isoAddDays(d: string, n: number) {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string) {
  const ms = (s: string) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((ms(b) - ms(a)) / 86400000);
}


/** Ashram programs go to the web update lane in two steps: first submitted for web update, then marked web updated once it is live. */
export const webSubmitted = (r: { status: string; details?: Record<string, unknown> | null }) => r.status === "Awaiting Web Update" && !!r.details?.webSubmittedAt;

/** Registration short links: the column of the Short Link map a request belongs to, or null when the program has no short link. */
export const SHORT_KINDS = ["Malayalam", "English", "Youth Program", "Institution", "Free Yoga", "Free Inner Engineering Intro", "Guru Pooja", "Guru Poornima"] as const;
export function shortLinkKind(r: { program_name: string; language?: string | null; details?: Record<string, unknown> | null }): string | null {
  const priv = /\(Private institution\)$/.test(r.program_name);
  const base = r.program_name.replace(/ \(Private institution\)$/, "");
  if (base === "Inner Engineering") {
    if (priv) return "Institution";
    if (r.details?.youth === "Yes") return "Youth Program";
    return r.language === "Malayalam" || r.language === "English" ? r.language : null;
  }
  if (base === "Free Yoga") return priv ? "Institution" : "Free Yoga";
  if (base === "Free Inner Engineering Intro") return priv ? "Institution" : "Free Inner Engineering Intro";
  if (base === "Guru Pooja") return "Guru Pooja";
  if (base === "Guru Purnima") return "Guru Poornima";
  return null;
}

/** How a short link type reads on screen: the two language columns are Inner Engineering programs. */
export const kindLabel = (k: string) => (k === "Malayalam" || k === "English" ? `Inner Engineering ${k}` : k);


/** A venue change made after the request was confirmed. Stays open until every team that has to act has marked its part done. */
export type VenueChange = { kind?: string; fromName: string; toName: string; at: string; by?: string; reason?: string; needs?: string[]; acks?: Record<string, { by?: string; at?: string }>; closedAt?: string };
export const venueChangeOf = (r: { status?: string; online?: boolean; details?: Record<string, unknown> | null }): VenueChange | null => {
  if (r.online) return null;   // an online program has no venue
  const v = r.details?.venueChange as VenueChange | undefined;
  // A cancelled, postponed or archived program has nothing left to change.
  if (r.status === "Cancelled" || r.status === "Postponed" || r.status === "Archived") return null;
  // A warning, not a task: it shows for two weeks after the change.
  return v && !v.closedAt && Date.now() - Date.parse(v.at) < 14 * 864e5 ? v : null;
};
/** An enquiry contact change made after the request was confirmed. Which teams must act is worked out when it is saved. */
export type ContactChange = { from1?: string; from2?: string; to1: string; to2?: string; at: string; by?: string; reason?: string; needs?: string[]; acks?: Record<string, { by?: string; at?: string }>; closedAt?: string };
export const contactChangeOf = (r: { status?: string; details?: Record<string, unknown> | null }): ContactChange | null => {
  const v = r.details?.contactChange as ContactChange | undefined;
  if (r.status === "Cancelled" || r.status === "Postponed" || r.status === "Archived") return null;
  return v && !v.closedAt && Date.now() - Date.parse(v.at) < 14 * 864e5 ? v : null;
};
/** A cancellation after which some teams still have a part to do (update the portal, stop the creative, tell the groups). Which teams is worked out when it is saved. */
export type CancelChange = { at: string; by?: string; reason?: string; from?: string; needs?: string[]; tell?: string[]; acks?: Record<string, { by?: string; at?: string }>; closedAt?: string };
export const cancelChangeOf = (r: { details?: Record<string, unknown> | null }): CancelChange | null => {
  const v = r.details?.cancelChange as CancelChange | undefined;
  return v && !v.closedAt && Date.now() - Date.parse(v.at) < 14 * 864e5 ? v : null;
};
/** The cancellation notice for the teams that are only told (creative, communication): it stays for two weeks even after the portal step is done. */
export const cancelNoticeOf = (r: { details?: Record<string, unknown> | null }): CancelChange | null => {
  const v = r.details?.cancelChange as CancelChange | undefined;
  return v && Date.now() - Date.parse(v.at) < 14 * 864e5 ? v : null;
};
/** What to call a request in lists: "Other" shows the name the centre typed. */
export const progTitle = (prog: string, r: { details?: Record<string, unknown> | null; otherName?: unknown }) => {
  const n = String(r.details?.otherName ?? r.otherName ?? "").trim();
  return prog === "Other" && n ? `Other: ${n}` : prog;
};
/** The offerings of a program that has a choice of them: the request form's ticks (saved in details.offerings) and the Mandala setting. */
export const PROGRAM_OFFERINGS: Record<string, string[]> = { "Temple offerings": ["Rudraksha Diksha", "Live streaming"] };
export const VC_TEAMS: Record<string, string> = { web: "Web update (Foundation portal)", creative: "Creative (poster)", comm: "Communication (message)" };
export const VC_DONE: Record<string, string> = { web: "Portal updated", creative: "Poster updated", comm: "Message resent" };


/** One look for every request status chip: colour says who has to act, the icon says what it is. */
export function reqChip(status: string, webSub = false): { tone: "wa" | "in" | "ok" | "mu" | "rd"; icon: string; label: string } {
  switch (status) {
    case "Submitted": return { tone: "in", icon: "inbox", label: "Submitted" };
    case "Awaiting Web Update": return webSub ? { tone: "in", icon: "send", label: "Submitted for web update" } : { tone: "wa", icon: "clock", label: "Awaiting web update" };
    case "Web updated": return { tone: "ok", icon: "checkc", label: "Web updated" };
    case "Cancelled": return { tone: "rd", icon: "xc", label: "Cancelled" };
    case "Postponed": return { tone: "mu", icon: "clock", label: "Postponed" };
    case "Archived": return { tone: "mu", icon: "archive", label: "Archived" };
    default: return { tone: "wa", icon: "clock", label: status };
  }
}

/** The creative team's own steps. */
export function creativeChip(state: string | null | undefined, assignedLabel = "Assigned"): { tone: "wa" | "in" | "ok"; icon: string; label: string } {
  if (state === "Shared") return { tone: "ok", icon: "checkc", label: "Creative delivered" };
  if (state === "Ready") return { tone: "ok", icon: "checkc", label: "Approved" };
  if (state === "Review") return { tone: "in", icon: "eye", label: "Under review" };
  if (state === "Assigned") return { tone: "in", icon: "usercheck", label: assignedLabel };
  return { tone: "wa", icon: "clock", label: "To make" };
}


/** The centre, with the place chosen on the request added after it. The centre is always shown. */
/** The centre coordinator's greeting on their Home: "Namaskaram, <name>" with the person's own name, or just "Namaskaram".
 *  Never the email address: a name that looks like one (it has an @) is left out. */
export const greeting = (fullName: string | null | undefined) => {
  const n = String(fullName ?? "").replace(/\s+/g, " ").trim();
  return n && !n.includes("@") ? `Namaskaram, ${n}` : "Namaskaram";
};
/** Whether a request row or header shows its centre: where nothing above says which centre it is (showCentre), and on the open
 *  request's header, except for a centre coordinator, whose centre picker already says it (then never, in any state). */
export const showsCentreLine = (showCentre: boolean, open: boolean, centreOnly: boolean) => !centreOnly && (showCentre || open);
export function centreLabel(r: { details?: Record<string, unknown> | null; cities?: { name: string } | null }): string {
  const p = typeof r.details?.place === "string" ? r.details.place.trim() : "";
  const c = r.cities?.name ?? "";
  return p ? (c ? `${c} · ${p}` : p) : c;
}

/** For creatives: the place chosen on the request stands in for the centre. With no place, the centre is shown. */
export function creativeCentre(r: { details?: Record<string, unknown> | null; cities?: { name: string } | null }): string {
  const p = typeof r.details?.place === "string" ? r.details.place.trim() : "";
  return p || (r.cities?.name ?? "");
}

/** Public contact numbers are kept per centre and "contact row" (a program type: one number serves the programs that name that row in
 *  Settings > Program setup). A program with no row uses the centre default number. No program name is written in code: the rows,
 *  their order and which programs use them all come from program_setup.contact_group, and each contact stores its row in contacts.contact_group. */
export type ContactGroupSource = { name: string; contact_group?: string | null; sort_order?: number | null };
/** The contact rows, in the order of the first program that uses each (Program setup's order). */
export function contactGroups(setups: ContactGroupSource[]): string[] {
  const first = new Map<string, number>();
  for (const s of setups) {
    const g = (s.contact_group ?? "").trim();
    if (!g) continue;
    const o = s.sort_order ?? 1e9;
    if (!first.has(g) || o < first.get(g)!) first.set(g, o);
  }
  return [...first.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([g]) => g);
}
/** The contact row a request's program uses, or null (the centre default). A request's program may end in " (Private institution)". */
export function contactGroupForProgram(setups: ContactGroupSource[], programName: string): string | null {
  const ps = setups.find((x) => x.name === programName) ?? setups.find((x) => x.name === baseName(programName));
  return (ps?.contact_group ?? "").trim() || null;
}
/** Splits a stored number such as "9746729988 & 9207918703" into its numbers, dropping +91 and spaces. A landline keeps its leading 0. */
export function splitPhones(v: string | null | undefined): string[] {
  return (v ?? "").split(/&|,|\/|\band\b/i).map((x) => { let d = x.replace(/\D/g, ""); if (d.length === 12 && d.startsWith("91")) d = d.slice(2); return d; }).filter((x) => x.length >= 10 && x.length <= 11);
}

/** A venue's address for display, under or after its name. Many addresses are saved with the name in front ("Heritage Hotel, near Main Post Office"):
 *  only that repeated name is left out, the rest always shows. Nothing is left when the address is just the name. When the name runs on into
 *  more words ("Town Hall Road, Kochi" for "Town Hall") it is part of the address, which then shows whole. */
export const venueAddr = (name: string | null | undefined, address: string | null | undefined): string => {
  const a = (address ?? "").trim(), n = (name ?? "").trim().replace(/[\s,;.\-]+$/, "");
  if (!n || !a.toLowerCase().startsWith(n.toLowerCase())) return a;
  const rest = a.slice(n.length);
  return !rest || /^\s*[,;:.\-\u2013\u2014|\n]/.test(rest) ? rest.replace(/^[\s,;:.\-\u2013\u2014|]+/, "") : a;
};

/** A program name without the " (Private institution)" ending. */
export const baseName = (n: string) => n.replace(/\s*\(Private institution\)\s*$/i, "");

/** A centre coordinator and nothing else: they raise and follow their own centres' requests, and keep their venues and contacts.
 *  Someone who is also staff, on the creative team or communication keeps that role's menus. */
export function isCentreOnly(me: Me | null): boolean {
  return !!me && me.roles.includes("requester") && !isStaff(me) && !isCreative(me) && !me.roles.includes("communication") && !me.roles.includes("website_admin");
}

/** A creative's links that still show. They stop the day after the program ends, except a link added after the program's last day: that is
 *  the new version of a creative reworked after delivery (sql/183 takes the old links off), so it is never expired from the start. */
export function liveCreativeLinks<L extends { url: string; added?: string | null }>(r: { start_date: string | null; end_date: string | null; creative_links?: L[] | null }, today: string): L[] {
  const end = r.end_date ?? r.start_date ?? today;
  const links = r.creative_links ?? [];
  if (isoAddDays(end, 1) >= today) return links;
  const addedOn = (l: L) => { const t = Date.parse(l?.added ?? ""); return Number.isNaN(t) ? "" : new Date(t + 19800000).toISOString().slice(0, 10); };   // the day in India
  return links.filter((l) => addedOn(l) > end);
}

/** The approved or delivered creative links a centre coordinator can open. Drafts and work under review are never shown,
 *  nor anything on a cancelled or postponed program. Links stop showing the day after the program ends, as on the Creatives page. */
export function readyCreatives(r: { status: string; start_date: string | null; end_date: string | null; creative_state?: string | null; creative_links?: { name: string; url: string }[] | null }, today: string): { name: string; url: string }[] {
  if (r.creative_state !== "Ready" && r.creative_state !== "Shared") return [];
  if (r.status === "Cancelled" || r.status === "Postponed" || r.status === "Archived") return [];
  return liveCreativeLinks(r, today).filter((l) => !!l && /^https?:\/\//i.test(String(l.url ?? "")));
}

/** The centre coordinator's Requests list has two views. "Upcoming and recent": programs that end today or later, or ended in the last
 *  RECENT_DAYS days, and every request without a date. "Past": programs that ended before that. A program ends on its end_date, or on its
 *  start_date when it has no end_date (a one-day program). Cancelled requests follow the same rule. Change the window here only. */
export const RECENT_DAYS = 14;
export type ListView = "current" | "past";
/** The first day that is still "recent": a program ending on this day or later is in the current view. */
export const recentFrom = (today: string) => isoAddDays(today, -RECENT_DAYS);
/** The view's date rule, as a database filter (the body of a PostgREST or=(…)). The rows are filtered in the query, never on the screen. */
export function viewFilter(view: ListView, today: string): string {
  const c = recentFrom(today);
  return view === "past"
    ? `end_date.lt.${c},and(end_date.is.null,start_date.lt.${c})`
    : `end_date.gte.${c},and(end_date.is.null,start_date.gte.${c}),start_date.is.null`;
}
/** Both views are newest first: by start date (undated requests first), then id. The next page starts after the last row shown
 *  (keyset paging), so a page never counts through the rows before it. */
export function afterFilter(last: { start_date: string | null; id: string }): string {
  return last.start_date
    ? `start_date.lt.${last.start_date},and(start_date.eq.${last.start_date},id.lt.${last.id})`
    : `start_date.not.is.null,and(start_date.is.null,id.lt.${last.id})`;
}

/** A request's history as a centre coordinator sees it: only what happened to their request, in plain words ("Requested", "Confirmed",
 *  "Cancelled"), never the internal steps or who did them in which team. A line that is only internal (teacher changes, web update
 *  steps, registration links, messages, calendar sync) returns null and is not shown. */
export function centreHistoryLine(action: string | null | undefined): string | null {
  const a = (action ?? "").trim();
  const st = /^Status:.*→\s*([^.]+)/.exec(a);
  if (st) {
    const to = st[1].trim();
    return to === "Awaiting Web Update" ? "Confirmed" : to === "Web updated" ? "Web updated" : to === "Cancelled" ? "Cancelled" : to === "Postponed" ? "Postponed" : to === "Submitted" ? "Requested again" : null;
  }
  if (/^Created\b/i.test(a)) return "Requested";
  if (/^Edited\b/i.test(a)) return "Request edited";
  if (/^Confirmed\b/i.test(a)) return "Confirmed";
  if (/^Cancel/i.test(a)) return "Cancelled";
  if (/^Postpone/i.test(a)) return "Postponed";
  if (/\bvenue\b/i.test(a) && !/\bml\b|malayalam/i.test(a)) return "Venue changed";
  if (/\b(contact|phone|enquiry)\b/i.test(a)) return "Contact number changed";
  return null;
}

/** A contact as the Contacts pages read it. */
export type ContactRow = { id: string; name: string; phone: string | null; city_id: string; is_center_specific: boolean | null; place: string | null; contact_group?: string | null };
/** The columns every contact list reads. */
export const CONTACT_COLS = "id, name, phone, city_id, is_center_specific, place, contact_group";
/** A contact's row: its contact_group, else "Centre default" for a centre-wide number, else none. */
export const contactRowOf = (c: ContactRow): string | null => (c.contact_group ?? "").trim() || (c.is_center_specific ? CONTACT_DEFAULT : null);
export const CONTACT_DEFAULT = "Centre default";
/** One number per centre and contact row ("Centre default" for a centre-wide number). When a centre has two for the same type, the one used
 *  on most website listings wins and the other is listed as unused. A contact for a place is kept apart, by centre. */
export function contactCells(contacts: ContactRow[], uses: Record<string, number> = {}): { cell: Record<string, ContactRow>; unused: ContactRow[]; placed: Record<string, ContactRow[]> } {
  const cell: Record<string, ContactRow> = {};
  const unused: ContactRow[] = [];
  const placed: Record<string, ContactRow[]> = {};
  const sorted = [...contacts].sort((a, b) => (uses[b.id] ?? 0) - (uses[a.id] ?? 0) || a.name.localeCompare(b.name));
  for (const c of sorted) {
    if (c.place) { (placed[c.city_id] ??= []).push(c); continue; }
    const t = contactRowOf(c);
    if (!t) { unused.push(c); continue; }
    const key = `${c.city_id}|${t}`;
    if (cell[key]) unused.push(c); else cell[key] = c;
  }
  for (const k of Object.keys(placed)) placed[k].sort((a, b) => (a.place ?? "").localeCompare(b.place ?? "") || a.name.localeCompare(b.name));
  return { cell, unused, placed };
}
/** The contact rows a centre has no number for yet: the only ones "Add contact" offers, so a second number for a row is never added,
 *  and a row no program uses cannot be added. */
export function missingContactTypes(cell: Record<string, ContactRow>, cityId: string, groups: string[]): string[] {
  return [...groups, CONTACT_DEFAULT].filter((t) => !cell[`${cityId}|${t}`]);
}

// ---- The centre coordinator's centre filter: one choice shared by Requests, Venues and Contacts ----
export type MyCentre = { id: string; name: string; slug?: string | null };
/** The one centre a centre coordinator works in: the first of the given values (a ?centre= id or slug, then what this browser chose
 *  last) that is one of their own centres; anything else, empty or forged, falls back to their first centre by name. "" with no centre. */
export function pickCentre(tries: (string | null | undefined)[], mine: MyCentre[]): string {
  for (const v of tries) {
    const x = (v ?? "").trim().toLowerCase();
    if (!x) continue;
    const c = mine.find((m) => m.id.toLowerCase() === x || (m.slug ?? "").toLowerCase() === x);
    if (c) return c.id;
  }
  return [...mine].sort((p, q) => p.name.localeCompare(q.name))[0]?.id ?? "";
}
/** Whether a centre id is one of the person's own centres (a deep link to another centre is "Not available"). */
export const ownsCentre = (id: string | null | undefined, mine: MyCentre[]) => !!id && mine.some((m) => m.id === id);
/** The round badge's letter for a centre. */
export const centreInitial = (name: string) => name.trim().charAt(0).toUpperCase() || "?";

/** A creative that was delivered and then sent back for changes (sql/183): it is being made again until it is ready again. */
export function creativeReworking(r: { creative_state?: string | null; creative_changes?: { after_delivery?: boolean }[] | null }): boolean {
  return (r.creative_state === "Assigned" || r.creative_state === "Review") && (r.creative_changes ?? []).some((c) => !!c?.after_delivery);
}

/* ---------- one date label for every request list and card ---------- */

const DL_MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DL_DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export type DateLabel = { tbd: boolean; same: boolean; cross: boolean; head: string; day: string; wday: string; dayMon: string; text: string };
/** A request's dates, the same everywhere. One day (start = end, or no end): "3 Jan" and "Sun", never "3–3 Jan Sun–Sun".
 *  A range: "6–12 Jan" and "Wed–Tue"; across months "30 Dec–5 Jan". The date tile shows day and head on one line (across months
 *  day is the whole "30 Dec–5 Jan" and head is empty) and wday below. */
export function dateLabel(start: string | null | undefined, end?: string | null): DateLabel {
  if (!start) return { tbd: true, same: true, cross: false, head: "TBD", day: "–", wday: "", dayMon: "Date to be decided", text: "Date to be decided" };
  const s = start.slice(0, 10), e0 = (end ?? start).slice(0, 10), e = e0 > s ? e0 : s;
  const [, m1, d1] = s.split("-").map(Number), [, m2, d2] = e.split("-").map(Number);
  const w = (x: string) => { const [y, m, d] = x.split("-").map(Number); return DL_DAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; };
  if (s === e) return { tbd: false, same: true, cross: false, head: DL_MON[m1 - 1], day: String(d1), wday: w(s), dayMon: `${d1} ${DL_MON[m1 - 1]}`, text: `${d1} ${DL_MON[m1 - 1]} ${w(s)}` };
  const cross = m1 !== m2;
  const dayMon = cross ? `${d1} ${DL_MON[m1 - 1]}–${d2} ${DL_MON[m2 - 1]}` : `${d1}–${d2} ${DL_MON[m1 - 1]}`;
  const wday = `${w(s)}–${w(e)}`;
  return { tbd: false, same: false, cross, head: cross ? "" : DL_MON[m1 - 1], day: cross ? dayMon : `${d1}–${d2}`, wday, dayMon, text: `${dayMon} ${wday}` };
}

/** The shared upcoming list only (the public link and its WhatsApp text), never the request lists: the same program, dates and status at
 *  several centres is one line, its centres comma-separated and alphabetical, at the place of its first item. Two items of one centre stay
 *  apart. Language is not part of it, as the list does not show it. */
export function combineUpcoming<T extends { location_name: string; program_name: string; start_date: string; end_date?: string | null; status: string }>(items: T[]): T[] {
  const out: T[][] = [];
  const open = new Map<string, T[]>();
  for (const x of items) {
    const k = [x.program_name, x.start_date.slice(0, 10), (x.end_date ?? x.start_date).slice(0, 10), x.status].join("|");
    const g = open.get(k);
    if (g && !g.some((y) => y.location_name === x.location_name)) { g.push(x); continue; }
    const ng = [x];
    out.push(ng);
    open.set(k, ng);
  }
  return out.map((g) => ({ ...g[0], location_name: g.map((y) => y.location_name).sort((a, b) => a.localeCompare(b)).join(", ") }));
}
