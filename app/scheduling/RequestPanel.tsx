"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { supabase } from "@/lib/supabase";
import { plainName } from "./whoName";
import { canTemplates, foldMessage, isOnline, centreHistoryLine, dateLabel, isCentreOnly, isHathaOnly, baseName, ACTIVE_STATUSES, NEXT_STATUS, canPlanFor, labelForRequest, centreLabel, creativeCentre, creativeForCentre, daysBetween, isStaff, isoAddDays, kindLabel, onCalendar, shortLinkKind, webSubmitted, cancelChangeOf, progTitle, venueAddr, type RequestRow } from "@/lib/scheduling";
import { buildCopyText, copyRange } from "@/lib/requestCopy";
import { loadCalendarData, type CalendarData } from "@/lib/calendarData";
import IshangaPicker, { type PickItem } from "./IshangaPicker";
import { busyOnRequests, crewErrorText, saveCrew, type CrewDb } from "@/lib/requestCrew";
import { addIshanga, appRuns, confirmWord, coverage, dateRuns, dayRange, mainIshanga, noFullCover, partialNote, personNotes, pickGroup, plannedFor, preselectCrew, sheetRuns, takenOn, sheetState, withCentres, type PlaceMap } from "@/lib/ishangaSheet";
import { useMe } from "./MeContext";
import { Ic } from "./Icons";
import ChangeRow, { LINK_BTN } from "./ChangeRow";
import { CallBtns, persons } from "./Contact";
import { headBits } from "./headBits";
import { suggestForNewVenue } from "@/lib/venueMl";
import { cached } from "@/lib/refcache";
import VenueMl, { type VenueMlRow } from "./VenueMl";
import BoardingMl from "./BoardingMl";
import VenueChange from "./VenueChange";
import { boardingMapOf } from "@/lib/boarding";
import ContactChange from "./ContactChange";
import ChangeActs from "./ChangeActs";
import { CentreDetailSections } from "./CentreExtras";
import AnnouncementCard from "./AnnouncementCard";
import { hathaCheck, ieCheck, loadFeeCtx, rupees, IE_PCT, type FeeCtx } from "@/lib/feecheck";

type Hist = { id: number; at: string; by_email: string | null; by_name?: string | null; action: string | null };
type Teacher = { id: string; name: string; capabilities: string[]; tags: string[]; full_time?: boolean | null };
type SheetRow = { teacher_id: string; entry_date: string; program_text: string; place_text: string };
type Venue = { id: string; name: string };
type Busy = { id?: string; teacher_id: string | null; program_name: string; start_date: string | null; end_date: string | null; language?: string | null; city_id?: string | null; cities?: { name: string } | null };
type Plan = { teacher_id: string; start_date: string; end_date: string | null; place?: string | null; label_id?: string | null };
type PlanLabel = { id: string; label: string; program_name: string | null; days?: number | null; language?: string | null; kind?: string | null };

const PKEY: Record<string, string> = {
  "Inner Engineering": "IE", "Monthly Satsang": "SA", "Isha Sangamam": "SA", "Guru Pooja": "GP", "Hatha Yoga": "HY", "Free Yoga": "FY", "Ashram Visit": "AV",
  "Samyama Satsang": "SA", "Bhairavi Sadhana": "SA", "Shivanga Sadhana": "SA", "Guru Purnima": "SA", "Enlightenment Day": "SA", "Sadhguru Satsang": "SA",
  "Free Inner Engineering Intro": "FY", "Temple offerings": "AV", "Temple visit": "AV", "Maha Shivaratri at Isha": "AV", Other: "FY",
};
export { baseName };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function flat(v: unknown): string {
  if (v == null || v === "") return "";
  if (Array.isArray(v)) return v.map(flat).filter(Boolean).join(", ");
  if (typeof v === "object") return Object.entries(v as Record<string, unknown>).map(([k, x]) => (flat(x) ? `${k}: ${flat(x)}` : "")).filter(Boolean).join(" · ");
  return String(v);
}
function dayWord(s: string, withYear = false) {
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${DAY[dt.getUTCDay()]} ${d} ${MON[m - 1]}${withYear ? ` ${y}` : ""}`;
}
const tm = (x: string) => { const [h, m] = x.split(":").map(Number); if (Number.isNaN(h)) return x; return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`; };
/** "3 Jan", "6–12 Jan" or "30 Dec–5 Jan": the one date label (lib/scheduling). */
const shortRange = (a?: string | null, b?: string | null) => (a ? dateLabel(a, b).dayMon : "");
const S = (x: unknown) => flat(x);
// A link typed without http(s):// would open as a page of this site; add https:// when it is missing.
const fixUrl = (u: string) => { const t = u.trim(); return t && !/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? `https://${t}` : t; };
const inr = (v: unknown) => { const n = Number(String(v).replace(/,/g, "")); return Number.isNaN(n) ? String(v) : `₹${n.toLocaleString("en-IN")}`; };

/** The full request, laid out as the sheets app's side panel: what, when, where, who to call, then what to do next. */
/** A small copy icon beside a detail, for the web update and creative teams who paste these into the portal or a poster. */
function Cp({ text, on }: { text: string; on: boolean }) {
  const [ok, setOk] = useState(false);
  if (!on || !text.trim()) return null;
  return (
    <button type="button" className="cpi" aria-label={`Copy ${text}`} title="Copy" onClick={(e) => { e.stopPropagation(); try { navigator.clipboard.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1200); }, () => {}); } catch { /* ignore */ } }}>
      <Ic n={ok ? "check" : "copy"} />
    </button>
  );
}

/** creative: the creative team sees the same details, without the scheduling actions, history or message. */
/** One choice for this request: an icon and name on the left, a joined switch on the right, a quiet note and an amber flag underneath. */
function ChoiceRow({ icon, label, note, flag, first, children }: { icon: string; label: string; note?: string; flag?: string; first?: boolean; children: React.ReactNode }) {
  return (
    <div className="mcr" style={{ padding: "10px 0", borderTop: first ? 0 : "1px solid var(--line)" }}>
      <div className="mcrh" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 600, fontSize: 13 }}><Ic n={icon} />{label}</span>
        {children}
      </div>
      {note && <div className="sub" style={{ marginTop: 4 }}>{note}</div>}
      {flag && <div style={{ marginTop: 4, fontSize: 12, color: "var(--no)", display: "flex", alignItems: "center", gap: 6 }}><Ic n="alert" />{flag}</div>}
    </div>
  );
}
function Seg({ opts, value, onPick, disabled }: { opts: [string, string][]; value: string; onPick: (v: string) => void; disabled?: boolean }) {
  return (
    <span role="radiogroup" className="mseg" style={{ display: "inline-flex", border: "1px solid var(--line)", borderRadius: 8, overflow: "hidden" }}>
      {opts.map(([v, t], i) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} disabled={disabled} onClick={() => onPick(v)}
          style={{ minHeight: 34, padding: "0 14px", border: 0, borderLeft: i ? "1px solid var(--line)" : 0, borderRadius: 0, fontSize: 13, fontWeight: value === v ? 600 : 400, background: value === v ? "#E3EDFC" : "transparent", color: value === v ? "#12356F" : "var(--mut)" }}>{t}</button>
      ))}
    </span>
  );
}

/** For Hatha Scheduling alone, which cannot see other programs' requests: who is on one of them on these dates, and when, never which program
 *  or centre (sql/191 hatha_busy_elsewhere). They count as taken on all of its days. Nothing before that SQL is run. */
async function busyElsewhere(from: string, to: string): Promise<(Busy & { teacher_id: string })[]> {
  const x = await supabase.rpc("hatha_busy_elsewhere", { p_from: from, p_to: to });
  return x.error ? [] : ((x.data ?? []) as { teacher_id: string; start_date: string; end_date: string }[]).map((b) => ({ ...b, program_name: "Another program" }));
}
const BUSY_COLS = "id, teacher_id, program_name, start_date, end_date, language, city_id, cities(name)";
/** The Ishangas on these other requests (main ones, and rows of extra ones) who are taken on this request's days (lib/ishangaSheet takenOn): an extra
 *  Ishanga only on the days they cover. When the plans or the sheet cannot be read, everyone on an overlapping request counts as taken. */
async function reallyTaken(r: RequestRow, others: Busy[], extraRows: { request_id: string; teacher_id: string }[] | null, isMain: (teacherId: string) => boolean) {
  const rows = busyOnRequests(others.map((x) => ({ ...x, id: x.id ?? "" })), extraRows);
  if (!rows.length || !extraRows || !r.start_date) return rows;
  const ids = Array.from(new Set(rows.map((x) => x.teacher_id))), rEnd = r.end_date ?? r.start_date;
  const from = rows.reduce((m, x) => (x.start_date && x.start_date < m ? x.start_date : m), r.start_date);
  const to = rows.reduce((m, x) => { const e = x.end_date ?? x.start_date; return e && e > m ? e : m; }, rEnd);
  const [pl, sh, lb, pm, ct] = await Promise.all([
    supabase.from("teacher_plans").select("teacher_id, start_date, end_date, place, label_id").in("teacher_id", ids).lte("start_date", to).or(`end_date.gte.${from},and(end_date.is.null,start_date.gte.${from})`),
    supabase.from("ishanga_calendar_entries").select("teacher_id, entry_date, program_text, place_text").in("teacher_id", ids).gte("entry_date", from).lte("entry_date", to),
    supabase.from("plan_labels").select("id, label, program_name, days, language, kind"),
    supabase.from("ishanga_calendar_place_map").select("place_key, kind, city_id"),
    supabase.from("cities").select("id, name, short_name"),
  ]);
  if (pl.error || sh.error || lb.error || pm.error) return rows;
  const labels = ((lb.data ?? []) as PlanLabel[]).map((l) => ({ id: l.id, name: l.label, program: l.program_name ?? "", progDays: l.days ?? 0, language: l.language ?? "", kind: l.kind ?? "c" }));
  const places = withCentres(Object.fromEntries(((pm.data ?? []) as { place_key: string; kind: PlaceMap[string]["kind"]; city_id: string | null }[]).map((x) => [x.place_key, { kind: x.kind, city_id: x.city_id }])), ct.data ?? []);
  const cityOf = new Map([...others, r].map((x) => [(x.cities?.name ?? "").trim().toLowerCase(), x.city_id ?? null]));
  const runs = [...appRuns((pl.data ?? []) as Plan[], labels, (p) => cityOf.get(p.toLowerCase()) ?? null), ...sheetRuns((sh.data ?? []) as SheetRow[], labels, places)];
  const mainOf = new Map(others.map((x) => [x.id ?? "", x.teacher_id]));
  return takenOn(rows.map((x) => ({ ...x, language: x.language ?? null })), { id: r.id, program_name: r.program_name, start_date: r.start_date, end_date: rEnd, language: r.language, city_id: r.city_id, teacher_id: r.teacher_id }, runs, (x) => labelForRequest(x, labels), (id) => mainOf.get(id) ?? null, isMain);
}

export default function RequestPanel({ r, onChanged, creative = false, extra }: { r: RequestRow; onChanged: () => void; creative?: boolean; extra?: React.ReactNode }) {
  const me = useMe();
  const staff = !creative && isStaff(me);
  const [showMl, setShowMl] = useState(false);
  useEffect(() => { setShowMl(false); }, [r.id]);   // the Malayalam card opens only for the request where it was asked for
  const sched = staff && !!me?.roles.some((x) => x === "admin" || x === "scheduling" || x === "hatha_scheduling");
  const hathaOnly = isHathaOnly(me);   // no calendars, and other programs' requests are not theirs to see
  const id = r.id;
  const d = (r.details ?? {}) as Record<string, unknown>;
  const [hist, setHist] = useState<Hist[]>([]);
  // A centre coordinator sees outcomes only: the history in plain words (internal steps left out) and no "who confirms" line.
  const cco = isCentreOnly(me);
  const shownHist = cco
    ? hist.map((h) => ({ ...h, action: centreHistoryLine(h.action) })).filter((h) => !!h.action).filter((h, i, all) => !(i > 0 && all[i - 1].action === h.action))
    : hist;
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [busyReq, setBusyReq] = useState<Busy[]>([]);
  const [loadedFor, setLoadedFor] = useState("");   // the request whose program setting, Ishanga list and calendar have finished loading
  const ready = loadedFor === r.id;
  const [plans, setPlans] = useState<Plan[]>([]);
  // The Ishanga calendar sheet for this request's dates (one query), and which Ishangas and places are mapped (rarely changes, cached).
  const [sheetRows, setSheetRows] = useState<SheetRow[]>([]);
  const [sheetMap, setSheetMap] = useState<{ mapped: string[]; places: PlaceMap } | null>(null);
  const [unlinked, setUnlinked] = useState(false);
  // The centre's email (Settings, Centres), for the web update person to enter on the portal. Only looked up for volunteers once the program is confirmed.
  const [centreEmail, setCentreEmail] = useState("");
  useEffect(() => {
    setCentreEmail("");
    if (!staff || (r.status !== "Awaiting Web Update" && r.status !== "Web updated")) return;
    let live = true;
    (async () => {
      const a = await supabase.from("centre_settings").select("group_email").eq("city_id", r.city_id).maybeSingle();
      let em = !a.error ? String(a.data?.group_email ?? "").trim() : "";
      if (!em) {
        const c = await supabase.from("cities").select("email").eq("id", r.city_id).maybeSingle();
        em = !c.error ? String((c.data as { email?: string | null } | null)?.email ?? "").trim() : "";
      }
      if (live && em) setCentreEmail(em);
    })();
    return () => { live = false; };
  }, [staff, r.id, r.status, r.city_id]);
  const [setupPub, setSetupPub] = useState(false);   // the program setting: publish on our internal website
  const [linked, setLinked] = useState(false);        // linked to a program on the website
  const [askAshram, setAskAshram] = useState(false);
  const [planLabels, setPlanLabels] = useState<PlanLabel[]>([]);
  const [slCands, setSlCands] = useState<{ place: string; url: string }[]>([]);
  const [slUrl, setSlUrl] = useState("");
  const [slLoaded, setSlLoaded] = useState(false);
  const [slNew, setSlNew] = useState(false);          // typing a new link instead of picking a saved one
  const [slPlace, setSlPlace] = useState("");         // the city the new link is for ("" = the whole centre)
  const [slPlaces, setSlPlaces] = useState<string[]>([]);
  const [slEdit, setSlEdit] = useState(false);
  const [slSearch, setSlSearch] = useState("");
  const [slNeed, setSlNeed] = useState<"yes" | "no">("no");   // does this Foundation program use a short link?
  const [slPlain, setSlPlain] = useState("");                // when not: the plain registration link for this request
  const [slWarn, setSlWarn] = useState<{ k: "main" | "used"; t: string } | null>(null);
  const slAck = useRef({ main: false, used: false });
  const slInit = useRef("");                          // which request and saved link the picker was last set up for
  const slLast = useRef("");                          // the last link the app suggested, so a typed link is never overwritten
  const [rlOpen, setRlOpen] = useState(false);
  const [rlVal, setRlVal] = useState("");
  const [setupBy, setSetupBy] = useState<string>("Ashram");
  const [canChoose, setCanChoose] = useState(false);
  const [asgOpen, setAsgOpen] = useState(false);   // the Ishanga row on a confirmed request is open
  const [askOver, setAskOver] = useState(false);   // the one check before Confirm when a choice differs from the centre or the program setting
  // The scheduler's choices stay on this page and are saved once, when Confirm is pressed.
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  useEffect(() => { setDraft({}); setAskOver(false); setAsgOpen(false); }, [id]);
  const ov = { ...d, ...draft } as Record<string, unknown>;
  // Which way this request registers: the scheduler's choice, else the centre's choice (when the program lets it choose), else the program's Registration setting.
  const centreBy = canChoose && (d.regBy === "Ashram" || d.regBy === "Centre") ? String(d.regBy) : "";
  const baseBy = centreBy || (setupBy === "Centre" ? "Centre" : "Ashram");
  const by = ov.schedBy === "Ashram" || ov.schedBy === "Centre" ? String(ov.schedBy) : baseBy;
  // A request that lists several programs (Hatha Yoga practices) cannot go the Foundation way: each program would need its own registration link.
  const practiceNames = d.practices && typeof d.practices === "object" ? Object.keys(d.practices as object) : [];
  const manyPractices = by === "Ashram" && practiceNames.length > 1;
  const manyMsg = `This request has ${practiceNames.length} ${baseName(r.program_name)} programs. A Foundation program takes one per request. Open Edit request, keep one, and raise the others as new requests.`;
  // Publishing on our internal website starts from the program setting; the scheduler can turn it off, or on, for this request.
  const pubOn = setupPub ? ov.webOff !== true : ov.webOn === true;
  const webOff = !pubOn;
  const byName = (v: string) => (v === "Centre" ? "Centre program" : "Foundation program");
  const [optionalSetup, setOptional] = useState(true);
  const [canSayVol, setCanSayVol] = useState(false);
  // The centre may say a conducting volunteer is already assigned; the scheduler can change it. Yes means nobody needs to be picked.
  const volCentre = canSayVol && (d.volAssigned === "Yes" || d.volAssigned === "No") ? String(d.volAssigned) : "";
  const volAssigned = ov.schedVol === "Yes" || ov.schedVol === "No" ? String(ov.schedVol) : (volCentre || "No");
  const optional = optionalSetup || (canSayVol && volAssigned === "Yes");
  // Where the scheduler's choices differ from the centre's or from the program setting.
  const overrideNotes: string[] = [];
  if (centreBy && by !== centreBy) overrideNotes.push(`Registration is ${by === "Centre" ? "Centre program" : "Foundation program"}, but the centre chose ${centreBy === "Centre" ? "Centre program" : "Foundation program"}.`);
  if (canSayVol && volCentre && volAssigned !== volCentre) overrideNotes.push(`Conducting volunteer already assigned is ${volAssigned}, but the centre said ${volCentre}.`);
  if (setupPub && !pubOn) overrideNotes.push("You are skipping the internal website, but the program setting is to publish.");
  if (!setupPub && pubOn) overrideNotes.push("You are publishing on the internal website, but the program setting is not to publish.");
  const [venueOpt, setVenueOpt] = useState(false);
  const [onlineSetup, setOnline] = useState(false);
  const online = ready ? onlineSetup : !!r.online;   // an online program: no venue anywhere on this request (the list knows it while this loads)
  const [linkOff, setLinkOff] = useState(false);
  const [need, setNeed] = useState<string[]>([]);
  const [hasPriv, setHasPriv] = useState(false);
  const [fctx, setFctx] = useState<FeeCtx | null>(null);
  useEffect(() => { if (!staff) return; loadFeeCtx().then(setFctx).catch(() => setFctx(null)); }, [staff]);   // scheduling team only: fees and centre tiers are never loaded for a centre coordinator
  const [cxOpen, setCxOpen] = useState(false);
  // The Ishangas chosen for this request, the saved main one first. pick is the first one: the single picker and the older checks read it.
  const [crew, setCrew] = useState<string[]>(r.teacher_id ? [r.teacher_id] : []);
  const pick = crew[0] ?? "";
  const setPick = useCallback((v: string) => setCrew(v ? [v] : []), []);
  // The extra Ishangas saved on this request (request_ishangas, SQL 174), never the main one. null: the table cannot be read, so the panel
  // works with the single Ishanga exactly as before.
  const [extras, setExtras] = useState<string[] | null>(null);
  const [adding, setAdding] = useState(false);   // "+ Add Ishanga" opened the picker
  const [preN, setPreN] = useState(0);           // how many were preselected from the plan
  const myName = (me?.full_name ?? "").trim() || plainName(me?.email ?? "");
  const [pending, setPending] = useState<{ teacherId: string; plans: { id: string; label: string }[] } | null>(null);
  const [, setCx] = useState<null | "Cancelled" | "Postponed">(null);
  const [why, setWhy] = useState("");
  const [showHist, setShowHist] = useState(false);
  const [mmOpen, setMmOpen] = useState(false); // phone: the More sheet
  const [busy, setBusy] = useState(false);
  const [delAsk, setDelAsk] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const end = r.end_date ?? r.start_date;
  const load = useCallback(async () => {
    // The people list and the plan labels rarely change, so they come from the cache. Program setup and everything else is read fresh, all at once.
    const datesKnown = staff && !!r.start_date && !!end;
    const [h, v, setup, teachersList, labels, rq, pl, sh, shMap, ex] = await Promise.all([
      supabase.from("request_history").select("id, at, by_email, by_name, action").eq("request_id", id).order("at", { ascending: false }),
      supabase.from("venues").select("id, name").eq("city_id", r.city_id).order("name"),
      // Read fresh, never from the cache: it decides whether this request can be published, so it must always match the database.
      supabase.from("program_setup").select("name, internal_portal, program_id, assignment, conducted_by, capabilities, venue_optional, show_reg_link, centre_can_choose, centre_can_say_assigned, online").in("name", [r.program_name, `${baseName(r.program_name)} (Private institution)`])
        .then(async (x) => (x.error ? await supabase.from("program_setup").select("name, internal_portal, program_id, assignment, conducted_by, capabilities, venue_optional, show_reg_link, centre_can_choose, centre_can_say_assigned").in("name", [r.program_name, `${baseName(r.program_name)} (Private institution)`]) : x))   // before the online column exists
        .then(async (x) => (x.error ? await supabase.from("program_setup").select("name, internal_portal, program_id, assignment, conducted_by, capabilities, venue_optional, show_reg_link").in("name", [r.program_name, `${baseName(r.program_name)} (Private institution)`]) : x))   // before the centre-choice column exists
        .then((x) => (x.error ? null : ((x.data ?? []) as { name: string; internal_portal: boolean | null; program_id: string | null; assignment: string | null; conducted_by: string | null; capabilities: string[] | null; venue_optional?: boolean | null; show_reg_link?: boolean | null; centre_can_choose?: boolean | null; centre_can_say_assigned?: boolean | null; online?: boolean | null }[]))),
      staff ? cached("teachers-active-ft", async () => {
        const x = await supabase.from("teachers").select("id, name, capabilities, tags, full_time").eq("active", true).order("name");
        if (x.error) throw new Error(x.error.message);
        return (x.data ?? []) as Teacher[];
      }).catch(() => null) : Promise.resolve(null),
      datesKnown ? cached("plan-labels-basic-kind", async () => {
        const x = await supabase.from("plan_labels").select("id, label, program_name, days, language, kind");
        if (x.error) throw new Error(x.error.message);
        return (x.data ?? []) as PlanLabel[];
      }).catch(() => null) : Promise.resolve(null),
      datesKnown ? supabase.from("requests").select(BUSY_COLS).in("status", ACTIVE_STATUSES).neq("id", id).lte("start_date", end!).or(`end_date.gte.${r.start_date},and(end_date.is.null,start_date.gte.${r.start_date})`) : Promise.resolve(null),
      datesKnown ? supabase.from("teacher_plans").select("teacher_id, start_date, end_date, place, label_id").lte("start_date", end!).or(`end_date.gte.${r.start_date},and(end_date.is.null,start_date.gte.${r.start_date})`) : Promise.resolve(null),
      datesKnown ? supabase.from("ishanga_calendar_entries").select("teacher_id, entry_date, program_text, place_text").gte("entry_date", r.start_date!).lte("entry_date", end!) : Promise.resolve(null),
      datesKnown ? cached("ish-cal-map-centres", async () => {
        const [c, p, ct] = await Promise.all([supabase.from("ishanga_calendar_columns").select("teacher_id"), supabase.from("ishanga_calendar_place_map").select("place_key, kind, city_id"), supabase.from("cities").select("id, name, short_name")]);
        if (c.error || p.error) throw new Error((c.error ?? p.error)!.message);
        return { mapped: ((c.data ?? []) as { teacher_id: string | null }[]).map((x) => x.teacher_id).filter((x): x is string => !!x), places: withCentres(Object.fromEntries(((p.data ?? []) as { place_key: string; kind: PlaceMap[string]["kind"]; city_id: string | null }[]).map((x) => [x.place_key, { kind: x.kind, city_id: x.city_id }])), ct.data ?? []) };
      }).catch(() => null) : Promise.resolve(null),
      // The extra Ishangas, in the order they were added. An error (no table, no access) leaves the panel as it was.
      staff ? supabase.from("request_ishangas").select("teacher_id, added_at").eq("request_id", id).order("added_at").then((x) => (x.error ? null : ((x.data ?? []) as { teacher_id: string }[]).map((y) => y.teacher_id)), () => null) : Promise.resolve(null),
    ]);
    // The extra Ishangas on those other requests are taken too (never "Free on these dates"). Unreadable: main Ishangas only, as before.
    const others = ((rq?.data ?? []) as unknown as Busy[]).filter((x) => (x.end_date ?? x.start_date ?? "") >= (r.start_date ?? ""));
    const oIds = others.map((x) => x.id!).filter(Boolean);
    const oRows = ex !== null && oIds.length ? await supabase.from("request_ishangas").select("request_id, teacher_id").in("request_id", oIds).then((x) => (x.error ? null : (x.data ?? []) as { request_id: string; teacher_id: string }[]), () => null) : null;
    const taken = datesKnown ? (await Promise.all([reallyTaken(r, others, oRows, () => false), hathaOnly ? busyElsewhere(r.start_date!, end!) : []])).flat() : [];
    const ps = { data: setup?.find((x) => x.name === r.program_name) ?? null };
    setHasPriv(!!setup?.some((x) => x.name === `${baseName(r.program_name)} (Private institution)`));
    setHist((h.data ?? []) as Hist[]);
    setVenues((v.data ?? []) as Venue[]);
    setUnlinked(!!ps.data?.internal_portal && !ps.data?.program_id);
    setSetupPub(!!ps.data?.internal_portal);
    setLinked(!!ps.data?.program_id);
    setSetupBy(ps.data?.conducted_by ?? "Ashram");
    setCanChoose(!!ps.data?.centre_can_choose);
    setCanSayVol(!!ps.data?.centre_can_say_assigned);
    setNeed((ps.data?.capabilities ?? []).map((x) => x.toLowerCase()));
    setOptional((ps.data?.assignment ?? "Optional") !== "Required");
    setVenueOpt(!!ps.data?.venue_optional);
    setOnline(isOnline(ps.data));
    setLinkOff(ps.data?.show_reg_link === false);
    setExtras(ex);
    if (staff) {
      setTeachers(teachersList ?? []);
      if (datesKnown && rq && pl) {
        setPlanLabels(labels ?? []);
        setBusyReq(taken);
        setPlans(((pl.data ?? []) as Plan[]).filter((x) => (x.end_date ?? x.start_date) >= r.start_date!));
        // Before the sheet sync exists (or when it cannot be read) the picker works as before.
        setSheetRows(sh && !sh.error ? ((sh.data ?? []) as SheetRow[]) : []);
        setSheetMap(sh && !sh.error ? shMap : null);
      }
    }
    setLoadedFor(id);
  }, [id, r.city_id, r.program_name, r.language, r.start_date, end, staff, me, hathaOnly]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPending(null); setCx(null); setCxOpen(false); setError(null); setDelAsk(false); }, [r.id, r.teacher_id]);
  // The saved Ishangas: the main one, then the extra ones. The chosen list starts from them, and again whenever they change.
  const savedKey = [...(r.teacher_id ? [r.teacher_id] : []), ...(extras ?? []).filter((t) => t !== r.teacher_id)].join(",");
  useEffect(() => { setCrew(savedKey ? savedKey.split(",") : []); setAdding(false); setPreN(0); }, [r.id, savedKey]);

  // A Monthly Satsang request for a centre and Sunday that already has a planned ishanga: pre-select that person once, for the scheduler to confirm.
  const preset = useRef("");
  useEffect(() => {
    if (!staff || r.teacher_id || pick || preset.current === r.id || baseName(r.program_name) !== "Monthly Satsang" || !r.start_date) return;
    const lab = planLabels.find((l) => l.program_name === "Monthly Satsang");
    if (!lab) return;
    const centre = (r.cities?.name ?? "").trim().toLowerCase();
    const p = plans.find((x) => x.label_id === lab.id && x.start_date === r.start_date && String(x.place ?? "").trim().toLowerCase() === centre);
    if (p && !busyReq.some((x) => x.teacher_id === p.teacher_id)) { preset.current = r.id; setPick(p.teacher_id); }
  });
  const done = async () => { await load(); onChanged(); };
  const webSub = by !== "Centre" && webSubmitted(r);
  const submitForWeb = () => change({ details: { ...d, webSubmittedAt: new Date().toISOString(), webSubmittedBy: me?.email } }, "Submitted for web update");
  const undoSubmitted = () => change({ details: { ...d, webSubmittedAt: null, webSubmittedBy: null } }, "Submitted for web update undone");
  const isSat = baseName(r.program_name) === "Monthly Satsang";
  // Any Foundation program has a registration link. The known kinds keep their names; any other program and language gets its own.
  const slKnown = shortLinkKind(r);
  const slKind = slKnown ?? (by !== "Centre" ? `${baseName(r.program_name)}${practiceNames.length === 1 ? ` · ${practiceNames[0]}` : ""}${r.language ? ` ${r.language}` : ""}`.trim() : null);
  const slLabel = slKind ? (slKnown ? kindLabel(slKind) : slKind) : "";
  const slSaved = String((r.details as Record<string, unknown> | null)?.shortLink ?? "").trim();
  // When the web update question opens, look up the saved short links for this centre and program type and pre-fill the best match.
  // The web update person sees the link on the card itself, before opening the dialog: the one already in use, or a suggested new one.
  const showSl = !!slKind && staff && by !== "Centre" && r.status === "Awaiting Web Update";
  // A suggestion only: the program's usual prefix and the city (the centre when no city is given). Never the centre name as well.
  const slSuggestFor = (place: string) => {
    const c = (place || r.cities?.name || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, "");
    if (!c || !slKind || !slKnown) return ""; // a program with no usual prefix gets no guess; the person types the link she created
    const pre: Record<string, string> = { Malayalam: "", English: "eng-", "Youth Program": "ie-youth-", Institution: "ie-institution-", "Free Yoga": "fy-", "Free Inner Engineering Intro": "intro-", "Guru Pooja": "gp-", "Guru Poornima": "gurupoornima-" };
    return `https://isha.co/${pre[slKind] ?? ""}${c}`;
  };
  useEffect(() => {
    if ((!askAshram && !showSl) || !slKind) return;
    const initKey = `${r.id}|${slKind}|${slSaved}`;
    const first = slInit.current !== initKey;   // only the first time: opening the dialog must not wipe what was already typed
    if (first) setSlLoaded(false);
    (async () => {
      // The centre's towns are the same list the request form offers for "Place"; one small extra read, only while this picker is open.
      const [{ data }, tw] = await Promise.all([
        supabase.from("short_links").select("kind, place, url").eq("city_id", r.city_id).order("place"),
        supabase.from("centre_towns").select("name").eq("city_id", r.city_id).order("sort"),
      ]);
      const all = (data ?? []) as { kind: string; place: string; url: string }[];
      const townNames = ((tw.data ?? []) as { name: string }[]).map((x) => x.name);
      const place0 = String((r.details as Record<string, unknown> | null)?.place ?? "").trim();   // the place the sender chose on the request
      const c = all.filter((x) => x.kind === slKind).map((x) => ({ place: x.place, url: x.url }));
      setSlCands(c);
      setSlPlaces(Array.from(new Set([...(place0 ? [place0] : []), ...townNames, ...all.map((x) => x.place).filter(Boolean)])));
      if (!first) { setSlLoaded(true); return; }
      slInit.current = initKey;
      const pre = slSaved || (place0 ? c.find((x) => x.place.toLowerCase() === place0.toLowerCase())?.url : "") || c.find((x) => !x.place)?.url || c[0]?.url || "";
      const sug = slSuggestFor(place0);
      slLast.current = sug;
      setSlUrl(pre || sug);
      setSlNew(!pre || !c.some((x) => x.url === pre));
      const plain = String((r.details as Record<string, unknown> | null)?.regLink ?? "").trim();
      if (isSat) {
        // Monthly Satsang starts on "No": its own link for the month, beginning with the general Satsang page.
        setSlPlain(slSaved || plain || SAT_DEFAULT);
        setSlNeed(slSaved && c.some((x) => x.url === slSaved) ? "yes" : "no");
      } else {
        setSlPlain(plain);
        setSlNeed(slSaved ? "yes" : plain ? "no" : c.length ? "yes" : "no");
      }
      setSlPlace(place0); setSlWarn(null); setSlEdit(false); slAck.current = { main: false, used: false };
      setSlLoaded(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askAshram, showSl, r.id, slKind]);
  // Monthly Satsang: a full registration link that changes every month. It starts as the general Satsang page and is not kept in the short link map.
  const SAT_DEFAULT = "https://isha.co/satsang";
  // Monthly Satsang always has its link. For any other Foundation program the web update person chooses: a short link (saved in Short links) or a plain link for this request only.
  const slOk = !slKind ? true
    : slNeed === "no" ? (isSat ? /^https?:\/\/\S+\.\S+$/.test(fixUrl(slPlain)) : (!slPlain.trim() || /^https?:\/\/\S+\.\S+$/.test(fixUrl(slPlain))))
    : /^https?:\/\/\S+\.\S+/.test(slUrl.trim());
  // Save the link on the request, and remember it for the next request of the same centre and program type.
  // Returns false when a warning needs the person's yes first (shown in the picker).
  const saveShortLink = async (): Promise<boolean> => {
    if (slKind && slNeed === "no") {
      const plain = fixUrl(slPlain);
      // Monthly Satsang also keeps it as its short link, as before, so nothing that reads it changes.
      await supabase.from("requests").update({ details: { ...d, regLink: plain || null, shortLink: isSat ? plain || null : null } }).eq("id", id);
      return true;
    }
    const url = slUrl.trim();
    if (!slKind || !url) return true;
    if (slNew) {
      const place = slPlace.trim();
      const main = slCands.find((c) => !c.place);
      if (!place && main && main.url !== url && !slAck.current.main) {
        setSlWarn({ k: "main", t: `Every ${r.cities?.name} request for ${slLabel} without its own city link will use ${url.replace(/^https?:\/\//, "")} instead of ${main.url.replace(/^https?:\/\//, "")}.` });
        return false;
      }
      if (!slAck.current.used) {
        const norm = url.toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "").replace(/[%_]/g, "\\$&");
        let q = await supabase.from("short_links").select("city_id, kind, place, url, cities(name)").ilike("url", `%${norm}`);
        if (q.error) q = (await supabase.from("short_links").select("city_id, kind, place, url").ilike("url", `%${norm}`)) as typeof q;
        const rows = (q.data ?? []) as unknown as { city_id: string; kind: string; place: string | null; url: string; cities?: { name?: string } | null }[];
        const other = rows.find((x) => !(x.city_id === r.city_id && x.kind === slKind && String(x.place ?? "") === place));
        if (other) {
          setSlWarn({ k: "used", t: `Already used for ${other.cities?.name ?? "another centre"}${other.place ? ` · ${other.place}` : ""}, ${other.kind}. Using it here too means one link for more than one place or program.` });
          return false;
        }
      }
    }
    // Short links first: if that fails the person is told, and the request is left as it was.
    if (slNew) {
      const up = await supabase.from("short_links").upsert({ city_id: r.city_id, kind: slKind, place: slPlace.trim(), url, updated_by: me?.email, updated_at: new Date().toISOString() }, { onConflict: "city_id,kind,place" });
      if (up.error) { setError(`The link could not be saved in Short links: ${up.error.message}`); return false; }
    }
    // One link everywhere: the short link is also the request's registration link, so an older plain link can never disagree with it.
    const rq = await supabase.from("requests").update({ details: { ...d, shortLink: url, regLink: url } }).eq("id", id);
    if (rq.error) { setError(rq.error.message); return false; }
    setSlWarn(null); slAck.current = { main: false, used: false };
    return true;
  };
  // Mark web updated: the link is saved first, and the confirmation (if any) is asked before anything changes.
  const confirmWeb = async () => {
    if (!(await saveShortLink())) return;
    setAskAshram(false);
    if (canPub) await publish(); else await change({ status: "Web updated" }, `Status: Awaiting Web Update → Web updated. ${pubOn ? "Portal and internal website" : "Portal only"}`);
  };
  // The picker: saved links for this centre and program, or a new link with its city.
  const slPicker = (withButtons: boolean) => {
    const box: CSSProperties = { display: "flex", gap: 10, alignItems: "flex-start", borderWidth: 1, borderStyle: "solid", borderColor: "var(--line)", background: "transparent", borderRadius: 10, padding: "9px 12px", marginTop: 8, cursor: "pointer" };
    const dot = (on: boolean) => <span style={{ width: 18, height: 18, borderRadius: "50%", border: `2px solid ${on ? "var(--ac)" : "var(--mut)"}`, display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "none", marginTop: 1 }}>{on && <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--ac)" }} />}</span>;
    const q = slSearch.trim().toLowerCase();
    const cands = slCands.length > 6 && q ? slCands.filter((c) => `${c.url} ${c.place}`.toLowerCase().includes(q)) : slCands;
    const pickPlace = (v: string) => { setSlPlace(v); setSlWarn(null); slAck.current = { main: false, used: false }; const sug = slSuggestFor(v); if (!slUrl.trim() || slUrl === slLast.current) setSlUrl(sug); slLast.current = sug; };
    const seg = (v: "yes" | "no", t: string) => <span role="radio" aria-checked={slNeed === v} tabIndex={0} style={{ display: "inline-flex", alignItems: "center", gap: 7, cursor: "pointer", fontSize: 14 }} onClick={() => { setSlNeed(v); setSlWarn(null); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSlNeed(v); setSlWarn(null); } }}>{dot(slNeed === v)}{t}</span>;
    return (
      <div>
        <div style={{ fontWeight: 600, fontSize: 13 }}>Short link needed?</div>
        <div role="radiogroup" aria-label="Short link needed" style={{ display: "flex", gap: 22, marginTop: 8 }}>{seg("yes", "Yes")}{seg("no", "No")}</div>
        {linkOff && <div className="sub" style={{ marginTop: 6 }}>This program does not show a registration link on the website, so a link is only kept for reference.</div>}
        {slNeed === "no" ? (
          linkOff ? null : withButtons ? (
            <div className="sub" style={{ marginTop: 10 }}>You add the registration link when you mark it web updated, once the program is live in the portal.</div>
          ) : (
            <>
              <input inputMode="url" placeholder="https://…" value={slPlain} onChange={(e) => setSlPlain(e.target.value)} style={{ marginTop: 10 }} />
              <div className="sub" style={{ marginTop: 4 }}>{isSat && slPlain.trim() === SAT_DEFAULT ? "Default link. The visitor picks their centre on that page. Paste the centre's own link here if you have one." : "Used for the Register button on the website for this request only. Not kept in Short links."}</div>
            </>
          )
        ) : (<>
        <div className="sub" style={{ marginTop: 10 }}>{r.cities?.name} · {slLabel}{slCands.length ? `. ${slCands.length} saved link${slCands.length > 1 ? "s" : ""}.` : ". No link saved yet."}</div>
        {slCands.length > 6 && <input aria-label="Search a place" placeholder="Search a place" value={slSearch} onChange={(e) => setSlSearch(e.target.value)} style={{ marginTop: 8 }} />}
        {slCands.length > 0 && (
          <div style={{ maxHeight: 262, overflowY: "auto", paddingRight: 2 }}>
            {cands.map((c) => (
              <div key={c.url + c.place} role="radio" aria-checked={!slNew && slUrl === c.url} tabIndex={0} style={{ ...box, ...(!slNew && slUrl === c.url ? { borderColor: "var(--ac)", background: "var(--chip)" } : {}) }} onClick={() => { setSlNew(false); setSlUrl(c.url); setSlWarn(null); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSlNew(false); setSlUrl(c.url); setSlWarn(null); } }}>
                {dot(!slNew && slUrl === c.url)}
                <div style={{ minWidth: 0 }}><div style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{c.url.replace(/^https?:\/\//, "")}</div><div className="sub">{c.place || "Whole centre"}</div></div>
              </div>
            ))}
          </div>
        )}
        <div role="radio" aria-checked={slNew} tabIndex={0} style={{ ...box, ...(slNew ? { borderColor: "var(--ac)", background: "var(--chip)" } : {}) }} onClick={() => { setSlNew(true); setSlUrl(slLast.current || slSuggestFor(slPlace)); }} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSlNew(true); setSlUrl(slLast.current || slSuggestFor(slPlace)); } }}>
          {dot(slNew)}<div style={{ fontWeight: 600 }}>Enter a new link</div>
        </div>
        {slNew && (
          <>
            <input inputMode="url" placeholder="https://isha.co/…" value={slUrl} onChange={(e) => { setSlUrl(e.target.value); setSlWarn(null); slAck.current = { main: false, used: false }; }} style={{ marginTop: 8 }} />
            <div style={{ fontWeight: 600, fontSize: 13, marginTop: 12 }}>Which city is this link for?</div>
            <div className="sub">Pick from this centre's places, or type a new one.</div>
            <input list="sl_places" placeholder="No city (whole centre)" value={slPlace} onChange={(e) => pickPlace(e.target.value)} style={{ marginTop: 6 }} />
            <datalist id="sl_places">{slPlaces.map((x) => <option key={x} value={x} />)}</datalist>
            <div className="sub" style={{ marginTop: 6 }}>{slPlace.trim() ? `Saved for ${slPlace.trim()} · ${slLabel}.` : `Without a city, this becomes the ${r.cities?.name} centre's link for ${slLabel}.`}</div>
          </>
        )}
        {slWarn && (
          <div style={{ border: "1px solid var(--gold)", background: "var(--chip)", borderRadius: 10, padding: "10px 12px", marginTop: 10, fontSize: 13.5, lineHeight: 1.4 }}>
            <b>{slWarn.k === "main" ? `This replaces the ${r.cities?.name} centre's main link.` : "This link is already used elsewhere."}</b><br />{slWarn.t}
            <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 10 }}>
              <button disabled={busy} onClick={async () => { slAck.current = { ...slAck.current, [slWarn.k]: true }; setSlWarn(null); if (withButtons) { if (await saveShortLink()) { setSlEdit(false); await done(); } } else await confirmWeb(); }}>{slWarn.k === "main" ? "Yes, replace it" : "Yes, use it here"}</button>
              <button className="o" style={LINK_BTN} onClick={() => setSlWarn(null)}>{slWarn.k === "main" ? "Choose a city" : "Change link"}</button>
            </div>
          </div>
        )}
        </>)}
        {withButtons && !slWarn && (slNeed === "yes" || slSaved || regLinkSaved) && (
          <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 12 }}>
            {slNeed === "yes" && <button disabled={busy || !slOk || (slNeed === "yes" && !slUrl.trim())} onClick={async () => { setBusy(true); try { if (await saveShortLink()) { setSlEdit(false); await done(); } } finally { setBusy(false); } }}>{slNew ? "Save and use" : "Use this link"}</button>}
            {(slSaved || regLinkSaved) && <button className="o" style={LINK_BTN} onClick={() => setSlEdit(false)}>Cancel</button>}
          </div>
        )}
      </div>
    );
  };
  // Programs the centre runs: the registration link the centre gave (or staff add later) becomes the website's Register button.
  const regLinkSaved = String((r.details as Record<string, unknown> | null)?.regLink ?? "").trim();
  const rlOk = !rlVal.trim() || /^https?:\/\/\S+\.\S+$/.test(fixUrl(rlVal));
  const saveRegLink = async () => {
    setBusy(true); setError(null);
    const { error: e1 } = await supabase.from("requests").update({ details: { ...d, regLink: fixUrl(rlVal) }, updated_at: new Date().toISOString() }).eq("id", id);
    if (e1) { setError(e1.message); setBusy(false); return; }
    await supabase.from("request_history").insert({ request_id: id, by_email: me?.email, action: rlVal.trim() ? "Registration link saved" : "Registration link removed" });
    if (status === "Web updated" && canPub) { const p = await supabase.rpc("publish_request", { p_request: id }); if (p.error) setError(p.error.message); }
    setRlOpen(false); setBusy(false); await done();
  };
  const change = async (patch: Record<string, unknown>, action: string) => {
    setBusy(true); setError(null);
    const { error } = await supabase.from("requests").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) setError(error.message);
    else { await supabase.from("request_history").insert({ request_id: id, by_email: me?.email, action, changes: patch }); await done(); }
    setBusy(false);
  };

  /** Blocked if already confirmed elsewhere on those dates; asks first if only planned elsewhere. Returns true when it is clear to assign. */
  const clear = async (teacherId: string, release: boolean, keepOwn = false, isMain = true) => {
    if (!teacherId || !r.start_date) return true;
    const e = end!;
    const [rq, pl, lb] = await Promise.all([
      supabase.from("requests").select(BUSY_COLS).eq("teacher_id", teacherId).in("status", ACTIVE_STATUSES).neq("id", id).lte("start_date", e),
      supabase.from("teacher_plans").select("id, label_id, start_date, end_date, place").eq("teacher_id", teacherId).lte("start_date", e),
      cached("plan-labels-basic", async () => {
        const x = await supabase.from("plan_labels").select("id, label, program_name, days, language");
        if (x.error) throw new Error(x.error.message);
        return (x.data ?? []) as PlanLabel[];
      }).then((data) => ({ data })).catch(async () => supabase.from("plan_labels").select("id, label, program_name, days, language")),
    ]);
    // Also taken as an extra Ishanga on another active request (request_ishangas). Unreadable: main Ishangas only, as before.
    const xr = await supabase.from("request_ishangas").select("request_id").eq("teacher_id", teacherId).neq("request_id", id).then((x) => (x.error ? [] : ((x.data ?? []) as { request_id: string }[]).map((y) => y.request_id)), () => [] as string[]);
    const xq = xr.length ? await supabase.from("requests").select(BUSY_COLS).in("id", xr).in("status", ACTIVE_STATUSES).lte("start_date", e) : null;
    // On the days they are really there, on both requests: here every day when they would be the main Ishanga.
    const near = [...((rq.data ?? []) as unknown as Busy[]), ...((xq?.data ?? []) as unknown as Busy[])].filter((x) => (x.end_date ?? x.start_date ?? "") >= r.start_date!);
    const clash = (await reallyTaken(r, near, xr.map((x) => ({ request_id: x, teacher_id: teacherId })), () => isMain)).filter((x) => x.teacher_id === teacherId);
    if (clash.length) { setError(`Already confirmed on ${clash[0].program_name} (${clash[0].start_date}). Change the person on that request first.`); return false; }
    const other = hathaOnly ? (await busyElsewhere(r.start_date, e)).find((x) => x.teacher_id === teacherId) : undefined;
    if (other) { setError(`Already confirmed on another program (${shortRange(other.start_date, other.end_date)}). Choose someone else, or ask Program Scheduling to change it first.`); return false; }
    const labs = new Map((lb.data ?? []).map((l) => [l.id as string, l as { label: string; program_name: string | null; days?: number | null; language?: string | null }]));
    // A plan that meets these dates only on its travel days is no conflict.
    const onlyTravel = (x: { start_date: string; end_date: string | null }) => { let d = x.start_date > r.start_date! ? x.start_date : r.start_date!; const z = (x.end_date ?? x.start_date) < e ? x.end_date ?? x.start_date : e; for (; d <= z; d = isoAddDays(d, 1)) if (!cal?.travel.has(`${teacherId}|${d}`)) return false; return true; };
    const over = (pl.data ?? []).filter((x) => (x.end_date ?? x.start_date) >= r.start_date! && !onlyTravel(x));
    const centreName = (r.cities?.name ?? "").trim().toLowerCase();
    // a plan for this program only counts as this request's own when it names no place, or names this centre's place
    const reqDays = daysBetween(r.start_date!, e) + 1;
    // a plan is this request's own only when it is the same program, language and length, and names no place or this centre's place
    const sameKind = (l?: { program_name: string | null; days?: number | null; language?: string | null }) => !!l && l.program_name === baseName(r.program_name) && (!l.language || l.language === r.language) && (!l.days || l.days === reqDays);
    const mine = over.filter((x) => sameKind(labs.get(x.label_id as string)) && (!x.place || String(x.place).trim().toLowerCase() === centreName));
    const others = over.filter((x) => !mine.includes(x));
    if (others.length && !release) {
      setPending({ teacherId, plans: others.map((x) => ({ id: x.id as string, label: `${labs.get(x.label_id as string)?.label ?? "another plan"}${x.place ? ` at ${x.place}` : ""}` })) });
      return false;
    }
    // With several Ishangas (keepOwn) the plans for this program stay: they say which days each one covers, and the calendar shows the request over them.
    const drop = [...(keepOwn ? [] : mine), ...others].map((x) => x.id as string);
    if (drop.length) await supabase.from("teacher_plans").delete().in("id", drop);
    setPending(null);
    return true;
  };
  /** How the request and its extra Ishangas are written (saveCrew): the request update and its undo, and the extra rows by name. */
  const crewDb = (patch: Record<string, unknown>, back: Record<string, unknown>): CrewDb => ({
    saveRequest: async () => (await supabase.from("requests").update(patch).eq("id", id)).error,
    revertRequest: async () => (await supabase.from("requests").update({ ...back, updated_at: new Date().toISOString() }).eq("id", id)).error,
    removeExtras: async (ids) => (await supabase.from("request_ishangas").delete().eq("request_id", id).in("teacher_id", ids)).error,
    addExtras: async (ids) => (await supabase.from("request_ishangas").insert(ids.map((t) => ({ request_id: id, teacher_id: t, added_by_name: myName })))).error,
  });
  const namesOf = (ids: string[]) => ids.map((t) => lookup(t) ?? "An Ishanga").join(", ");
  const assignOnly = async (release = false) => {
    setBusy(true); setError(null);
    if (extras === null) {
      if (await clear(pick, release)) await change({ teacher_id: pick || null }, "Teacher changed");
      setBusy(false);
      return;
    }
    const main = cov ? mainIshanga(cov) : "", others = crew.filter((t) => t !== main);
    for (const t of crew) if (!(await clear(t, release, true, t === main))) { setBusy(false); return; }
    // The main Ishanga and the extra ones in one save; any failure puts both back as they were.
    const patch = { teacher_id: main || null, updated_at: new Date().toISOString() };
    const xe = await saveCrew(crewDb(patch, { teacher_id: r.teacher_id ?? null }), others, extras, true);
    if (xe) { setError(crewErrorText(xe)); setBusy(false); return; }
    await supabase.from("request_history").insert({ request_id: id, by_email: me?.email, by_name: myName, action: crew.length > 1 ? `Teacher changed. Ishangas: ${namesOf([main, ...others])}` : "Teacher changed", changes: { teacher_id: main || null } });
    await done();
    setBusy(false);
  };
  // Ashram-portal programs wait for the web update person (who updates the Foundation portal, which then publishes on our site).
  // Every other program needs no web update step: Confirm publishes it on our own website straight away, or just completes it.
  // A trip is listed on the website like any program but has no venue; the boarding point is a separate field on the request.
  // A request is a trip or visit if it says so, has a boarding point, or has a visit-type program name. Such a request never has a venue.
  const travel = !!(r.details as Record<string, unknown> | null)?.visitType || !!String((r.details as Record<string, unknown> | null)?.boarding ?? "").trim() || /visit$|Shivaratri at Isha/i.test(baseName(r.program_name));
  const canPub = linked && pubOn;
  const typedVenue = online ? "" : String((r.details as Record<string, unknown> | null)?.venueText ?? "").trim();
  const instD = (r.details as Record<string, unknown> | null)?.institution as Record<string, string> | undefined;
  const isInst = !online && !!instD && (instD.same === "Yes" || (instD.same === undefined && !r.venue_id));   // held at the institution itself
  const cp = creative || (staff && r.status === "Awaiting Web Update");   // copy icons where details are pasted into the portal or a poster
  const [copied, setCopied] = useState(false);
  const boardMl = String((r.details as Record<string, unknown> | null)?.boardingMl ?? "").trim();
  const isVisitRow = travel;
  const mlName = isInst ? instD?.inml : isVisitRow ? boardMl : online ? "" : r.venues?.name_ml;
  const mlAddr = isInst ? instD?.iaml : isVisitRow || online ? "" : r.venues?.address_ml;
  const mlLink = (mlName || mlAddr) && (creative || staff) && r.status !== "Central"
    ? <> · <button type="button" className="mll" title={[mlName, mlAddr].filter(Boolean).join(" · ")} aria-expanded={showMl} onClick={() => setShowMl(!showMl)}>Malayalam</button></>
    : null;
  // A small disclosure under the venue line: the Malayalam name and address with copy icons. No card.
  const mlPin = isInst ? S(instD?.ip) : isVisitRow ? "" : flat(d.pincode) || (r.venues?.pincode ?? "").trim();   // the pincode, shown with the Malayalam address
  const mlAddrPin = mlAddr ? (mlPin && !mlAddr.includes(mlPin) ? `${mlAddr.replace(/[\s,;.\-]+$/, "")} - ${mlPin}` : mlAddr) : "";
  const mlBox = showMl && (mlName || mlAddr) ? (
    <span className="mlx" lang="ml">
      {mlName ? <span className="mlr"><span>{mlName}</span>{mlAddr ? null : <Cp on text={mlName} />}</span> : null}
      {mlAddr ? <span className="mlr"><span>{mlAddrPin}</span><Cp on text={[mlName, mlAddrPin].filter(Boolean).join(", ")} /></span> : null}
    </span>
  ) : null;
  const venueOk = travel || isInst || venueOpt || online || !!r.venue_id || !!typedVenue;
  const toWeb = by === "Ashram";
  const direct = !toWeb && canPub;
  // The web update person sees what the scheduler chose (Foundation portal, internal website), and afterwards where it went.
  const ctx = staff && !creative && toWeb && (r.status === "Awaiting Web Update" || r.status === "Web updated");
  const ctxDone = r.status === "Web updated";
  const webEntry = ctxDone ? hist.find((h) => /→ Web updated|^Web updated/.test(h.action ?? "")) : undefined;
  const webBy = webEntry?.by_email ? (webEntry.by_name || plainName(webEntry.by_email)) : "";
  const webAt = webEntry ? new Date(webEntry.at).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
  const daysTxt = headBits(r, staff, creative).days;
  const afterConfirm = r.status === "Awaiting Web Update" || r.status === "Web updated";
  const canEditAfter = staff && sched && afterConfirm && (!r.start_date || r.start_date >= new Date(Date.now() + 19800000).toISOString().slice(0, 10));
  // Phones: the Change links sit in the rows themselves and press the matching hidden button, so each form still opens as its sheet.
  const openChg = (k: string) => { (document.querySelector(`.chr[data-chg="${k}"] .chra`) as HTMLElement | null)?.click(); };
  const rlEditor = staff && !toWeb && canPub && !linkOff && (r.status === "Submitted" || r.status === "Awaiting Web Update" || r.status === "Web updated");   // staff get the editable registration link row, so the plain link line is hidden for them
  const needVenue = canPub && !venueOk;   // Ashram-portal programs too: the web update person cannot publish without a venue
  // The creative team needs the venue in Malayalam: a scheduler must add it (or accept the suggestion) before Confirm.
  const mlStage = (sched || (staff && r.status !== "Submitted")) && !travel && !isInst && !online && canPub && (r.status === "Submitted" || r.status === "Awaiting Web Update");
  const addingVenue = mlStage && !r.venue_id && !!typedVenue;
  const needMl = mlStage && ((!!r.venue_id && !!r.venues && !r.venues.name_ml) || addingVenue);
  // A trip or visit has a boarding point instead of a venue; it needs Malayalam too.
  const boardEn = String((r.details as Record<string, unknown> | null)?.boarding ?? "").trim();
  const boardStage = (sched || (staff && r.status !== "Submitted")) && travel && !!boardEn && (r.status === "Submitted" || r.status === "Awaiting Web Update");
  const needBoardMl = boardStage && !String((r.details as Record<string, unknown> | null)?.boardingMl ?? "").trim();
  // A venue typed by the centre is added to the venue list and selected, so staff only confirm it.
  // Done for every request type except trips, which use a boarding point instead of a venue.
  useEffect(() => {
    if (!ready || online || !sched || travel || r.venue_id || !typedVenue) return;   // ready: whether the program is online is known
    if (r.status !== "Submitted" && r.status !== "Awaiting Web Update") return;
    let live = true;
    (async () => {
      const { data: vid, error } = await supabase.rpc("adopt_typed_venue", { p_request: id });
      if (!error) void suggestForNewVenue(vid as string | null);
      if (live && !error) await done();
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, online, sched, travel, r.venue_id, typedVenue, r.status, id]);
  const confirm = async (release = false) => {
    setBusy(true); setError(null);
    if (manyPractices) { setError(manyMsg); setBusy(false); return; }
    if (unlinked && pubOn && !toWeb) { setError(`${baseName(r.program_name)} is set to publish on the website but is not linked to a website program yet. Link it first, then confirm.`); setBusy(false); return; }
    if (needVenue) { setError("Choose a venue from the venue list first. The website listing needs it."); setBusy(false); return; }
    // Several Ishangas: the main one is the first who is there for the whole program, else the first; the others go in request_ishangas.
    const multi = extras !== null;
    const main = multi && cov ? mainIshanga(cov) : pick, others = multi ? crew.filter((t) => t !== main) : [];
    for (const t of multi ? crew : [pick]) if (!(await clear(t, release, multi, !multi || t === main))) { setBusy(false); return; }
    // An online program keeps no venue: one given before the program was made online goes here, so publishing cannot put it on the website.
    const noVenue = online && !travel;
    const patch = { ...(noVenue ? { venue_id: null } : {}), teacher_id: main || null, status: toWeb || direct ? "Awaiting Web Update" : "Web updated", details: { ...d, ...(noVenue ? { venueText: "", venueAddress: "", venueMl: "", venueAddressMl: "", pincode: "", map: "" } : {}), schedBy: by, ...(canSayVol ? { schedVol: volAssigned } : {}), ...(setupPub ? { webOff: !pubOn } : { webOn: pubOn }) }, updated_at: new Date().toISOString() };
    const overrides = overrideNotes.length ? `. Scheduler choices: ${overrideNotes.join(" ")}` : "";
    // One save: the request and its extra Ishangas together. Any part failing puts back what this save did (the request's status, Ishanga
    // and details, and the extra rows), so a failed Confirm never leaves the request confirmed without its Ishangas or its history line.
    const xe = await saveCrew(crewDb(patch, { status: r.status, teacher_id: r.teacher_id ?? null, details: r.details ?? null }), others, extras ?? [], multi);
    if (xe) { setError(multi ? crewErrorText(xe) : xe.message); setBusy(false); return; }
    const noOne = multi && !!cov && noFullCover(cov);
    const crewLine = multi && main ? `${noOne ? `Confirmed with no Ishanga for the whole program, ${dateRuns(cov!.days)}. ` : ""}Ishangas: ${namesOf([main, ...others])}` : "";
    await supabase.from("request_history").insert([
      { request_id: id, by_email: me?.email, action: (toWeb ? `Confirmed. Foundation program, internal website ${pubOn ? "on" : "off"}` : direct ? "Confirmed and published to website" : "Confirmed (no web update needed)") + overrides, changes: patch },
      ...(crewLine ? [{ request_id: id, by_email: me?.email, by_name: myName, action: crewLine }] : []),
    ]);
    await supabase.rpc("sync_venue_from_request", { p_request: id });   // the pincode and map link on the request update the venue (does nothing until the database function exists)
    if (direct) {
      const pub = await supabase.rpc("publish_request", { p_request: id });
      if (pub.error) {
        // Publishing failed: put the request back in Requests so it does not sit in the web update tab by mistake.
        await supabase.from("requests").update({ status: "Submitted", teacher_id: r.teacher_id ?? null, updated_at: new Date().toISOString() }).eq("id", id);
        if (multi) await saveCrew({ ...crewDb({}, {}), saveRequest: async () => null, revertRequest: async () => null }, extras ?? [], others, true);
        await supabase.from("request_history").insert({ request_id: id, by_email: me?.email, action: `Not confirmed: publishing to the website failed (${pub.error.message})` });
        setError(`Not confirmed. It could not be published to the website: ${pub.error.message}`);
      }
    }
    await done();
    setBusy(false);
  };
  const publish = async () => {
    setBusy(true); setError(null);
    const { error } = await supabase.rpc("publish_request", { p_request: id });
    if (error) setError(error.message);
    else {
      if (r.status === "Awaiting Web Update") await supabase.from("request_history").insert({ request_id: id, by_email: me?.email, action: "Status: Awaiting Web Update → Web updated. Portal and internal website" });
      await done();
    }
    setBusy(false);
  };
  const stop = async (to: "Cancelled" | "Postponed") => {
    if (to === "Cancelled") {
      // The server decides which teams still have a part to do and records it with the cancellation.
      setBusy(true); setError(null);
      const { error } = await supabase.rpc("cancel_request", { p_request: id, p_reason: why.trim() });
      if (error) setError(error.message); else await done();
      setBusy(false);
      setCx(null); setCxOpen(false); setWhy("");
      return;
    }
    await change({ status: to, details: { ...d, cxReason: why.trim() } }, `Status: ${r.status} → ${to} (${why.trim()})`);
    setCx(null); setCxOpen(false); setWhy("");
  };

  const eligible = useMemo(() => (need.length && baseName(r.program_name) !== "Free Yoga" ? teachers.filter((t) => need.some((n) => [...(t.capabilities ?? []), ...(t.tags ?? [])].some((c) => c.toLowerCase() === n))) : teachers), [teachers, need, r.program_name]);
  const busyOf = (tid: string) => busyReq.find((x) => x.teacher_id === tid);
  // The picker's rows: the app's own plan (planned for this program, free, planned for something else), any other confirmed request,
  // and for Ishangas on the Ishanga Calendar what the sheet says for these dates (at this centre, blank, busy). Suggestions only: a person always picks.
  const reqDates = useMemo(() => {
    if (!r.start_date || !end) return [] as string[];
    const n = Math.min(60, Math.max(0, daysBetween(r.start_date, end)));
    return Array.from({ length: n + 1 }, (_, i) => isoAddDays(r.start_date!, i));
  }, [r.start_date, end]);
  // Travel days around these dates (lib/calendarData): a quiet note under the name. They never put anyone in a busy group. Unreadable: no notes.
  const [cal, setCal] = useState<CalendarData | null>(null);
  const wantsCal = sched && !hathaOnly && !!r.start_date && ACTIVE_STATUSES.includes(r.status);
  useEffect(() => {
    setCal(null);
    if (!wantsCal) return;
    let live = true;
    loadCalendarData(r.start_date!, end ?? r.start_date!).then((x) => { if (live) setCal(x); }, () => {});
    return () => { live = false; };
  }, [wantsCal, r.id, r.start_date, end]);
  const elsewhere = useMemo(() => (cal?.blocks ?? []).filter((x) => !x.standsFor.includes(r.id)), [cal, r.id]);
  const travelNote = (tid: string) => (r.start_date ? personNotes(elsewhere, { teacher: tid }, r.start_date, end ?? r.start_date).filter((x) => x.startsWith("Travelling")).join(" ") : "");
  const pickItems: PickItem[] = eligible.map((t) => {
    const b = busyOf(t.id);
    const p = plans.find((x) => x.teacher_id === t.id);
    const lab = p ? planLabels.find((l) => l.id === p.label_id) : undefined;
    const own = !!p && !!lab && lab.program_name === baseName(r.program_name) && (!lab.language || lab.language === r.language) && (!lab.days || lab.days === daysBetween(r.start_date!, end!) + 1) && (!p.place || String(p.place).trim().toLowerCase() === (r.cities?.name ?? "").trim().toLowerCase());
    const app = !p ? { kind: "none" as const } : own ? { kind: "this" as const } : { kind: "else" as const, note: `${lab?.label ?? "A plan"}${p.place ? `, ${p.place}` : ""}` };
    const onSheet = !!sheetMap && sheetMap.mapped.includes(t.id) && onCalendar(t);
    const sheet = sheetState(reqDates, onSheet ? sheetRows.filter((x) => x.teacher_id === t.id && !cal?.travel.has(`${t.id}|${x.entry_date}`)) : [], r.city_id, sheetMap?.places ?? {}, onSheet);
    const g = pickGroup(app, sheet, b?.program_name), tn = travelNote(t.id);
    return { id: t.id, name: t.name, ...g, ...(tn ? { under: tn } : {}) };
  });
  // The person already on the request stays in the list even when they are not in the eligible set.
  if (r.teacher_id && !eligible.some((t) => t.id === r.teacher_id)) pickItems.push({ id: r.teacher_id, name: teachers.find((t) => t.id === r.teacher_id)?.name ?? (r as unknown as { teachers?: { name?: string } | null }).teachers?.name ?? "Assigned", group: "free" });
  const pickCaption = (() => { const it = pickItems.find((x) => x.id === pick); return !it ? "" : it.group === "this" ? "Planned for this program on the calendar" : it.group === "here" ? `Planned at ${r.cities?.name ?? "this centre"} in the Ishanga sheet` : it.group === "else" && it.note ? `Planned on the calendar: ${it.note}` : (it.group === "busy" || it.group === "differ") && it.note ? it.note : ""; })();
  const pickLabels = { here: `Planned at ${r.cities?.name ?? "this centre"}` };
  const lookup = (tid: string) => teachers.find((t) => t.id === tid)?.name;
  // "Planned for this": every app plan or sheet run this request stands for (same programme, centre and overlapping dates), one per Ishanga.
  // The same matching as the Ishanga Calendar and the dashboard (lib/ishangaSheet: appRuns, sheetRuns, runFitsRequest).
  const fitCtx = useMemo(() => {
    if (!r.start_date || !end) return null;
    const fit = planLabels.map((l) => ({ id: l.id, name: l.label, program: l.program_name ?? "", progDays: l.days ?? 0, language: l.language ?? "", kind: l.kind ?? "c" }));
    const centre = (r.cities?.name ?? "").trim().toLowerCase();
    const runs = [
      ...appRuns(plans, fit, (place) => (place.toLowerCase() === centre ? r.city_id : null)),
      ...(sheetMap ? sheetRuns(sheetRows.filter((x) => sheetMap.mapped.includes(x.teacher_id)), fit, sheetMap.places) : []),
    ];
    const req = { id: r.id, program_name: r.program_name, start_date: r.start_date, end_date: end, language: r.language, city_id: r.city_id, teacher_id: r.teacher_id };
    return { runs, req, lab: labelForRequest(req, fit) };
  }, [r.id, r.program_name, r.start_date, end, r.language, r.city_id, r.teacher_id, r.cities?.name, planLabels, plans, sheetRows, sheetMap]);
  const planned = useMemo(() => {
    if (!fitCtx) return [];
    const ok = new Set(eligible.map((t) => t.id));
    return plannedFor(fitCtx.runs, fitCtx.req, fitCtx.lab).filter((x) => ok.has(x.teacher_id));
  }, [fitCtx, eligible]);
  // Who is there for the whole program, live from each one's plans for it: the chosen list, and the saved one.
  // A few Ishangas over at most 61 days: cheap enough to work out on each render.
  const cov = fitCtx && crew.length ? coverage(crew, fitCtx.runs, fitCtx.req, fitCtx.lab) : null;
  const covSaved = fitCtx && savedKey ? coverage(savedKey.split(","), fitCtx.runs, fitCtx.req, fitCtx.lab) : null;
  const plannedLines = planned.length ? (
    <div className="why opt" style={{ marginBottom: 8 }}>
      {planned.map((x) => <div key={x.teacher_id}>Planned for this: <b>{lookup(x.teacher_id) ?? "An Ishanga"}</b> · {x.label.name} at {r.cities?.name ?? "this centre"}, {dayRange(x.start, x.end)}</div>)}
    </div>
  ) : null;
  // The Ishangas planned for this: preselect all of them once (one per Ishanga), for the scheduler to confirm. Without the extra Ishangas table,
  // only when exactly one is planned, as before.
  const presetPlan = useRef("");
  useEffect(() => {
    // Only once this request's own plans have loaded (ready), so a request opened while another was open never uses the other one's plans.
    if (!staff || !ready || r.teacher_id || pick || presetPlan.current === r.id || !planned.length) return;
    const okT = (tid: string) => { const t = teachers.find((x) => x.id === tid); return !!t && canPlanFor(me, { ...t, full_time: !!t.full_time }) && !busyReq.some((x) => x.teacher_id === tid); };
    if (extras === null) {
      if (planned.length !== 1 || !okT(planned[0].teacher_id)) return;
      presetPlan.current = r.id;
      setPick(planned[0].teacher_id);
      return;
    }
    const ids = preselectCrew(planned, okT);
    if (!ids.length) return;
    presetPlan.current = r.id;
    setCrew(ids); setPreN(ids.length);
  }, [staff, ready, r.teacher_id, r.id, pick, planned, teachers, me, busyReq, extras, setPick]);
  // The Ishangas section (with the extra Ishangas table): one row per Ishanga with a quiet remove, a note when they are planned for part of
  // the dates only, "+ Add Ishanga" for the same picker (nobody twice), and whether someone is there for the whole program.
  const extraNames = (extras ?? []).filter((t) => t !== r.teacher_id).map((t) => lookup(t) ?? "").filter(Boolean);
  const nameOf = (tid: string) => lookup(tid) ?? pickItems.find((x) => x.id === tid)?.name ?? "An Ishanga";
  const confirmed = r.status === "Awaiting Web Update" || r.status === "Web updated";
  const noFullSaved = staff && !creative && confirmed && ready && extras !== null && !!covSaved && noFullCover(covSaved);
  const crewEditor = (none: string, doing: "confirm" | "save") => (
    <div className="crew">
      {crew.map((tid) => {
        const c = cov?.crew.find((x) => x.teacher_id === tid), note = ready && c ? partialNote(nameOf(tid), c) : "";
        return (
          <div className="crw" key={tid}>
            <div className="crr"><Ic n="person" /><b>{nameOf(tid)}</b>
              <button type="button" className="crx" aria-label={`Remove ${nameOf(tid)}`} title="Remove" disabled={busy} onClick={() => { setCrew(crew.filter((x) => x !== tid)); setPreN(0); setPending(null); }}>&#x2715;</button></div>
            {note ? <div className="crn">{note}</div> : null}
          </div>
        );
      })}
      {adding || !crew.length ? (
        <div className="cra">
          <IshangaPicker label={who} value="" disabled={busy} loading={!ready} items={pickItems.filter((x) => !crew.includes(x.id))} noneLabel={crew.length ? `Choose another ${who}` : none} clearLabel="Clear selection" groupLabels={pickLabels} startOpen={adding}
            onChange={(v) => { if (v) setCrew(addIshanga(crew, v)); setAdding(false); setPending(null); }} />
          {adding && crew.length ? <button type="button" className="crc" onClick={() => setAdding(false)}>Cancel</button> : null}
        </div>
      ) : <button type="button" className="cradd" disabled={busy} onClick={() => setAdding(true)}>+ Add {who}</button>}
      {preN > 0 ? <div className="crq">Preselected from the plan: {preN} {preN === 1 ? who : `${who}s`}</div> : null}
      {ready && cov ? (cov.full.length
        ? <div className="crq">&#x2713; {nameOf(cov.full[0])} is there for the whole program.</div>
        : <div className="crq crw2">No one is there for the whole program, {dateRuns(cov.days)}. Change who is assigned, or {doing} anyway.{cov.gaps.length ? ` Nobody is planned for ${dateRuns(cov.gaps)}.` : ""}</div>) : null}
    </div>
  );
  const free = useMemo(() => eligible.filter((t) => !busyReq.some((x) => x.teacher_id === t.id) && !plans.some((x) => x.teacher_id === t.id) && !planned.some((x) => x.teacher_id === t.id)), [eligible, busyReq, plans, planned]);
  const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  const pastProg = !!(r.end_date ?? r.start_date) && (r.end_date ?? r.start_date)! < today;
  const status = r.status;
  const nextOk = NEXT_STATUS[status] ?? [];
  const canStop = staff && (status === "Submitted" ? sched : (status === "Awaiting Web Update" || status === "Web updated"));
  const dates = r.start_date ? (r.end_date && r.end_date !== r.start_date ? `${dayWord(r.start_date)} to ${dayWord(r.end_date, true)}` : dayWord(r.start_date, true)) : "Date to be decided";
  const prog = baseName(r.program_name);
  const visit = !!d.visitType || /visit$|Shivaratri at Isha/i.test(prog);
  const temple = (d.temple && typeof d.temple === "object" ? d.temple : null) as Record<string, unknown> | null;
  const inst = (d.institution && typeof d.institution === "object" ? d.institution : null) as Record<string, string> | null;
  const hatha = prog === "Hatha Yoga";
  const who = hatha ? "Hatha teacher" : "Ishanga";
  const practices = (d.practices && typeof d.practices === "object" ? d.practices : null) as Record<string, { start?: string; end?: string; from?: string; to?: string }> | null;
  const nDays = r.start_date && r.end_date ? daysBetween(r.start_date, r.end_date) + 1 : 1;
  const expected = visit || temple ? S(d.regExpected) || S(temple?.tpe) : S(d.regExpected);
  const meta = (visit
    ? [S(d.visitType) || prog, !creative && expected ? `${expected} expected` : ""]
    : temple ? [!creative && expected ? `${expected} expected` : ""]
    : [nDays > 1 || prog === "Monthly Satsang" ? `${nDays} ${nDays === 1 ? "day" : "days"}` : "", r.language, creative ? "" : inst ? "Private" : hasPriv ? "Public" : "", !creative && expected ? `${expected} expected` : ""]
  ).filter(Boolean).join(" · ");
  const venue = online ? "Online" : (r.venues?.name ?? flat(d.venueText)).replace(/[\s,;.]+$/, "");   // a name saved with a trailing comma shows without it
  const vaddr = online ? "" : venueAddr(r.venues?.name, r.venues?.address) || (!r.venue_id ? flat(d.venueAddress) : "");
  // The pincode and map link: what was saved on this request, else the venue list's current value (the venue may have been completed after the request was made).
  const vpin = online ? "" : flat(d.pincode) || (r.venues?.pincode ?? "").trim();
  const vmap = online ? "" : String(d.map || r.venues?.google_maps_url || "");   // the venue's full address, shown under its name so it can be copied into a poster
  const vaddrShow = vaddr.replace(/[\s,;.\-]+$/, "");   // address as shown: no dangling comma, so "address - pincode" reads cleanly
  // One copy button for the whole place: name, address and pincode, exactly as shown.
  const vcopy = online ? "" : [venue || vpin, [vaddrShow, venue && vpin && !vaddr.includes(vpin) ? vpin : ""].filter(Boolean).join(" - ")].filter(Boolean).join(", ");
  const hall = online ? "" : d.hallBooked === "Yes" ? "y" : d.hallBooked === "No" ? "n" : "";
  const hallReq = !online && status === "Submitted" && d.hallBooked === "No" && !visit && !temple;
  const cre = persons(S(d.creativeName), S(d.creativePhone)).filter((x) => x.name || x.phones.length);
  const sender = flat(d.sender);
  const phone1 = S(visit ? d.contact1 : d.contact1);
  const reason = flat(d.cxReason);
  const mine = plans.find((x) => x.teacher_id === pick);

  // Batch names by the hour, so the card says which batch is which.
  const batchList = Array.isArray(d.batches) ? (d.batches as string[]).filter(Boolean) : [];
  const batchName = (b: string) => { const m = /^(\d{1,2})(?::\d{2})?\s*(am|pm)/i.exec(b.trim()); if (!m) return ""; const h = (Number(m[1]) % 12) + (m[2].toLowerCase() === "pm" ? 12 : 0); return h < 10 ? "Morning" : h < 12 ? "Late morning" : h < 17 ? "Afternoon" : "Evening"; };
  const closingOnly = d.closingMorning === true || d.closingMorning === "Yes";
  const copyAll = () => {
    const txt = buildCopyText({
      title: progTitle(prog, r as never), centre: creativeCentre(r), status, reason, start: r.start_date, end: r.end_date, language: r.language,
      ishanga: r.teachers?.name ?? "", teacherRole: who, visit, hatha, venueName: venue, venueAddr: vaddr, pincode: vpin, map: vmap,
      mlName: S(mlName), mlAddr: S(mlAddr), institutionSame: isInst, details: d as Record<string, unknown>,
    });
    try { navigator.clipboard.writeText(txt).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => {}); } catch { /* ignore */ }
  };

  return (
    <div className={`rq pdp ${PKEY[baseName(r.program_name)] ?? "IE"}`}>
      <div className="pdh">
        {/* The centre follows the program, except for a centre coordinator: their centre picker already says it. */}
        <div className="pdt"><b>{progTitle(prog, r as never)}{cco && !creative ? "" : ` · ${creative ? creativeCentre(r) : centreLabel(r)}`}</b>
          <div className="pdr">
            {creative && status !== "Central" ? <button type="button" className="cpall" onClick={copyAll} aria-label="Copy details for WhatsApp" title="Copy all details as a WhatsApp message"><Ic n={copied ? "check" : "copy"} />{copied ? "Copied" : "Copy details"}</button> : null}
            {(() => {
              if (!r.created_at) return staff && sender ? <span>Sent by {sender}</span> : null;
              const n = Math.floor((Date.now() - Date.parse(r.created_at)) / 864e5);
              const ago = n <= 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`;
              const exact = `Requested on ${new Date(r.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true })}`;
              return <span title={exact}>{staff && sender ? <>Sent by {sender} · <span className="pdago">{ago}</span></> : <>Requested <span className="pdago">{ago}</span></>}</span>;
            })()}
            {r.teachers?.name && status !== "Cancelled" && status !== "Postponed" && (staff || status === "Awaiting Web Update" || status === "Web updated")
              ? <span className="pdw"><Ic n="person" />{hatha ? "Hatha teacher" : "Ishanga"}{extraNames.length ? "s" : ""} <b>{[r.teachers.name, ...extraNames].join(", ")}</b></span>
              : !r.teachers?.name && status === "Submitted" && staff && !hatha && !visit ? <span className="pdw no"><Ic n="person" />No Ishanga assigned</span> : null}
          </div></div>
        {meta && <div className="pdm">{meta}</div>}
        {noFullSaved ? <div className="crnf">No Ishanga for the whole program</div> : null}
      </div>

      <div className="info">
        {hatha && practices ? (
          <>{Object.entries(practices).map(([n, i]) => (
            <div className="ln" key={n}><Ic n="calendar" /><div>
              <b>{n}</b>{i.start ? ` · ${copyRange(i.start, i.end)}` : ""}
              {i.from && i.to ? <div className="wsub">{tm(i.from)} to {tm(i.to)}</div> : null}
            </div></div>
          ))}</>
        ) : visit ? (
          <>
            <div className="ln"><Ic n="calendar" /><div><b>{r.start_date ? dayWord(r.start_date, true) : "Date to be decided"}</b><Cp on={cp} text={shortRange(r.start_date)} /></div></div>
            {(d.departTime || d.arriveTime || d.arriveDate) ? (
              <div className="ln"><Ic n="clock" /><div>{[d.departTime ? `Departs ${tm(S(d.departTime))}` : "", d.arriveDate && d.arriveDate !== d.departDate ? `back ${dayWord(S(d.arriveDate), true)}${d.arriveTime ? `, ${tm(S(d.arriveTime))}` : ""}` : d.arriveTime ? `back ${tm(S(d.arriveTime))}` : ""].filter(Boolean).join(" · ")}</div></div>
            ) : null}
          </>
        ) : (
          <>
            <div className="ln"><Ic n="calendar" /><div>
              <b>{r.start_date ? dates : "Date to be decided"}{daysTxt ? <span className="phonly mdd2"> · {daysTxt}</span> : null}{temple && !creative ? ` · Temple confirmations: Rudraksha Diksha ${temple.tdc === "Yes" ? "Yes" : "No"}${temple.tfo ? `, Live streaming ${temple.tlc === "Yes" ? "Yes" : "No"}` : ""}` : ""}</b><Cp on={cp} text={dates} />
            </div></div>
            {batchList.length > 0 ? (
              <div className="ln"><Ic n="clock" /><div>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}><div className="ieb">{batchList.map((b) => <Fragment key={b}><span className="iebl">{batchName(b)}</span><span>{b.replace(/\s+/g, "")}</span></Fragment>)}</div><Cp on={cp} text={batchList.join(" / ")} /></div>
                {closingOnly ? <div className="wsub">{dayWord(r.end_date ?? r.start_date!)}, last day: morning batch only</div> : null}
              </div></div>
            ) : prog === "Inner Engineering" ? (
              <div className="ln"><Ic n="clock" /><div><span className="sub">Batch times not recorded</span>{staff && !creative && status === "Submitted" ? <> · <Link href={`/scheduling/${id}/edit`} className="lk">Add batches</Link></> : null}</div></div>
            ) : S(d.timeFrom) ? (
              <div className="ln"><Ic n="clock" /><div>{S(d.timeTo) ? `${tm(S(d.timeFrom))} to ${tm(S(d.timeTo))}` : `From ${tm(S(d.timeFrom))}`}</div></div>
            ) : !temple && status !== "Central" ? (
              <div className="ln"><Ic n="clock" /><div><span className="sub">Time not given</span>{staff && !creative && status === "Submitted" ? <span className="mlk"> · <Link href={`/scheduling/${id}/edit`} className="lk">Add time</Link></span> : null}</div>{staff && !creative && status === "Submitted" ? <Link href={`/scheduling/${id}/edit`} className="mbtn">Add time</Link> : null}</div>
            ) : null}
          </>
        )}
        {visit && d.boarding ? (
          <div className="ln"><Ic n="pin" /><div>Boarding {S(d.boarding)}{boardingMapOf(d) ? <> · <a className="lk" href={boardingMapOf(d)} target="_blank" rel="noreferrer">Map</a></> : null}{mlLink}{mlBox}</div></div>
        ) : inst ? (
          <>
            <div className="ln"><Ic n="user" /><div><span className="xk">Institution:</span> <b>{inst.in}</b>{[inst.ia, inst.ip].filter(Boolean).length ? ` · ${[inst.ia, inst.ip].filter(Boolean).join(" · ")}` : ""}<Cp on={cp} text={[S(inst.in), S(inst.ia), S(inst.ip)].filter(Boolean).join(", ")} /></div></div>
            <div className="ln"><Ic n="pin" /><div><span className="xk">Venue:</span> {isInst
              ? <b>Same as the institution</b>
              : <><b>{venue || "Not decided yet"}</b>{vcopy ? <Cp on={cp} text={vcopy} /> : null}{vmap ? <> · <a className="lk" href={vmap} target="_blank" rel="noreferrer">Map</a></> : null}</>}
              {isInst && inst.im ? <> · <a className="lk" href={inst.im} target="_blank" rel="noreferrer">Map</a><Cp on={cp} text={S(inst.im)} /></> : null}{mlLink}{!isInst && (vaddr || (venue && vpin)) ? <div className="wsub">{vaddrShow}{venue && vpin && !vaddr.includes(vpin) ? <span className="nw">{vaddrShow ? " - " : ""}{vpin}</span> : null}</div> : null}{mlBox}</div></div>
          </>
        ) : temple ? (
          <div className="ln"><Ic n="pin" /><div>{[S(temple.tn), S(temple.ta), S(temple.tp)].filter(Boolean).join(" · ")}{temple.tm ? <> · <a className="lk" href={S(temple.tm)} target="_blank" rel="noreferrer">Map</a></> : null}</div></div>
        ) : online ? (
          <div className="ln"><Ic n="home" /><div><b>{venue}</b></div></div>
        ) : (venue || vpin || vmap) ? (
          <>
          <div className="ln phonly vblk"><Ic n="home" /><div style={{ flex: 1, minWidth: 0 }}>
            <div className="vnh"><b>{venue || vpin}</b>{vaddr || (venue && vpin) ? null : <Cp on={cp} text={vcopy} />}{canEditAfter && !isInst ? <button type="button" className="chgl" onClick={() => openChg(travel ? "Boarding point" : "Venue")}>Change</button> : null}</div>
            {(vaddr || (venue && vpin) || vmap) ? <div className="wsub">{vaddrShow}{venue && vpin && !vaddr.includes(vpin) ? <span className="nw">{vaddrShow ? " - " : ""}{vpin}</span> : null}{vaddr || (venue && vpin) ? <Cp on={cp} text={vcopy} /> : null}{vmap ? <> <a className="lk vmp" href={vmap} target="_blank" rel="noreferrer"><Ic n="pin" />Map</a></> : null}</div> : null}
            {(mlName || mlAddr) && (creative || staff) && status !== "Central" ? <div><button type="button" className="mlt" aria-expanded={showMl} onClick={() => setShowMl(!showMl)}>Malayalam<Ic n="down" /></button></div> : null}
            {mlBox}
          </div></div>
          </>
        ) : null}
        {!!(phone1 || d.contact2) && (
          <div className="ln"><Ic n="phone" /><div><span className="xk">Inquiry:</span> {phone1}<Cp on={cp} text={phone1} />{phone1 && d.contact2 ? ", " : ""}{d.contact2 ? S(d.contact2) : ""}{d.contact2 ? <Cp on={cp} text={S(d.contact2)} /> : null}</div>{canEditAfter && !travel && !isInst ? <button type="button" className="chgl" onClick={() => openChg("Enquiry contact")}>Change</button> : null}</div>
        )}
        {centreEmail ? <div className="ln eml"><Ic n="mail" /><div style={{ minWidth: 0, overflowWrap: "anywhere" }}>{centreEmail}<Cp on text={centreEmail} /></div></div> : null}
        {afterConfirm && !creative && !visit && (r.teachers?.name || canEditAfter) ? <div className="ln phonly"><Ic n="person" /><div style={{ flex: 1, minWidth: 0 }}><span className="xk">{who}:</span> {r.teachers?.name ?? "Not assigned"}</div>{canEditAfter ? <button type="button" className="chgl" onClick={() => openChg(who)}>{r.teacher_id ? "Reassign" : "Assign"}</button> : null}</div> : null}
        {cre.map((p, i) => <div className="ln" key={`cd${i}`}><Ic n="phone" /><div><span className="xk">Creative delivery:</span> {p.name} {p.phones.map((n) => <span key={n}>{n}{creative ? <> <CallBtns n={n} /></> : null}</span>)}</div></div>)}
        {sched && (inst?.ic || inst?.iv) && <div className="ln"><Ic n="user" /><div>{inst?.ic ? `Institution contact: ${inst.ic}${inst.iph ? ` · ${inst.iph}` : ""}` : ""}{inst?.ic && inst?.iv ? ", " : ""}{inst?.iv ? `volunteer: ${inst.iv}${inst.ivp ? ` · ${inst.ivp}` : ""}` : ""}</div></div>}
        {!creative && d.note ? <div className="ln"><Ic n="info" /><div>{flat(d.note)}</div></div> : null}
      </div>

      {!creative && (() => {
        const chips: React.ReactNode[] = [];
        const post = status === "Awaiting Web Update" || status === "Web updated";   // once confirmed, the web update person only needs what goes into the portal
        if (hall && !post) chips.push(<span key="h" className={`fg ${hall}`}><Ic n={hall === "y" ? "check" : "x"} />{hall === "y" ? "Hall booked" : "Hall not booked"}</span>);
        if (d.feeAmt !== undefined && d.feeAmt !== "" && !visit && !temple) chips.push(<span key="fa" className="fg v"><Ic n="rupee" />Fee {inr(d.feeAmt)} per person</span>);
        if (d.hallRent !== undefined && d.hallRent !== "" && !online && !visit && !temple && !post) chips.push(<span key="r" className="fg v"><Ic n="rupee" />Rent {inr(d.hallRent)}</span>);
        let lnk: React.ReactNode = null;
        if (status === "Submitted" && fctx && !online) {
          const h = hathaCheck(fctx, r), i = h ? null : ieCheck(fctx, r);
          const edit = staff ? <Link key="fx" href={`/scheduling/${id}/edit`} className="fxl">Check fee or update</Link> : null;
          if (h) {
            const t = `Expected income ${rupees(h.inc)} minus hall rent ${rupees(h.rent)}${h.oe ? ` and other expenses ${rupees(h.oe)}` : ""} leaves ${rupees(h.left)} (minimum ${rupees(h.min)})`;
            chips.push(<span key="lim" tabIndex={0} title={t} aria-label={t} className={`fg ${h.ok ? "y" : "n"} tip`}><Ic n={h.ok ? "check" : "alert"} />{h.ok ? "Covers teacher expenses" : "Short of teacher expenses"}</span>);
            if (!h.ok) lnk = edit;
          } else if (i) {
            const t = `Hall rent ${rupees(i.rent)} against the limit of ${rupees(Math.round(i.lim))} (${IE_PCT}% of expected income ${rupees(i.inc)})`;
            chips.push(<span key="lim" tabIndex={0} title={t} aria-label={t} className={`fg ${i.ok ? "y" : "n"} tip`}><Ic n={i.ok ? "check" : "alert"} />{i.ok ? `Within ${IE_PCT}% limit` : `Over ${IE_PCT}% limit`}</span>);
            if (!i.ok) lnk = edit;
          }
        }
        if (d.gamesGround && !post && baseName(r.program_name) === "Inner Engineering") chips.push(<span key="gg" className={`fg ${d.gamesGround === "Yes" ? "y" : "n"}`} title={d.gamesGround === "Yes" ? "Games ground available" : "No games ground"}><Ic n="ball" />Games ground</span>);
        if (d.classMaterials && !post && baseName(r.program_name) === "Inner Engineering") chips.push(<span key="cm" className={`fg ${d.classMaterials === "Yes" ? "y" : "n"}`} title={d.classMaterials === "Yes" ? "Class materials arranged" : "Class materials not arranged"}><Ic n="folder" />Class materials</span>);
        if (hatha && !post) chips.push(<span key="rh" className="fg v"><Ic n="users" />Registration by centre</span>);
        return chips.length ? <div className="flags" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>{chips}{lnk}</div> : null;
      })()}

      {(() => {
        const progRows: React.ReactNode[] = [];
        if (temple) {
          const occ = temple.toc === "Other occasion" ? S(temple.ton) || "Other occasion" : S(temple.toc) || S(d.occasion);
          if (occ) progRows.push(<div className="ln" key="oc"><Ic n="info" /><div><span className="xk">Occasion:</span> <b>{occ}</b></div></div>);
          const off = Array.isArray(d.offerings) ? (d.offerings as string[]).join(", ") : "";
          if (off && !creative) progRows.push(<div className="ln" key="of"><Ic n="info" /><div><span className="xk">Offerings:</span> <b>{off}</b></div></div>);
          if (temple.tpe && !creative) progRows.push(<div className="ln" key="rd"><Ic n="users" /><div><span className="xk">Rudraksha Diksha:</span> <b>{S(temple.tpe)} expected</b></div></div>);
          if (temple.tfo && !creative) progRows.push(<div className="ln" key="ls"><Ic n="users" /><div><span className="xk">Live streaming:</span> <b>{S(temple.tfo)} footfall</b></div></div>);
          const fac = Array.isArray(temple.facilities) ? (temple.facilities as string[]).join(", ") : "";
          if (fac && !creative) progRows.push(<div className="ln" key="fa"><Ic n="check" /><div><span className="xk">Facilities needed:</span> <b>{fac}</b></div></div>);
          if (temple.tc && !creative) progRows.push(<div className="ln" key="tc"><Ic n="user" /><div><span className="xk">Temple contact:</span> <b>{S(temple.tc)}{temple.tph ? ` · ${S(temple.tph)}` : ""}</b></div></div>);
        }
        const visitRows: React.ReactNode[] = [];
        if (visit && d.fee) visitRows.push(<div className="ln" key="vf"><Ic n="rupee" /><div><span className="xk">Fee, set by the centre:</span> <b>{inr(d.fee)} per person</b></div></div>);
        if (d.regLink && !rlEditor && !showSl && !(slSaved && (staff || status === "Web updated"))) visitRows.push(<div className="ln" key="vr"><Ic n="ext" /><div><a className="lk" href={fixUrl(S(d.regLink))} target="_blank" rel="noreferrer">{S(d.regLink).replace(/^https?:\/\//, "")}</a></div></div>);
        const sec = (title: string, body: React.ReactNode[]) => (body.length ? <div className="xg" key={title}><div className="xh">{title}</div>{body}</div> : null);
        const secs = [
          sec("Program", progRows), sec("Visit", visitRows),
        ].filter(Boolean);
        return secs.length ? <div className="xgs">{secs}</div> : null;
      })()}

      {ctx && (
        <>
          <div className="xgt">{ctxDone ? "Where it went" : "What to update"}</div>
          <div className="info wgi">
            <div className="ln"><Ic n="globe" /><div style={{ flex: 1, minWidth: 0 }}>
              <div className="wgh"><b>Foundation portal</b><span className="sub">{ctxDone ? "Updated" : webSub ? "Submitted" : "To do"}</span></div>
              <div className="wsub">{ctxDone ? [webBy && `By ${webBy}`, webAt].filter(Boolean).join(" · ") || "Updated" : webSub ? `Submitted${d.webSubmittedAt ? ` on ${String(d.webSubmittedAt).slice(0, 10).split("-").reverse().join("/")}` : ""}. It can take a few days to go live.` : "Create or update this program there"}</div>
            </div></div>
            <div className={`ln${pubOn ? "" : " wgoff"}`}><Ic n="building" /><div style={{ flex: 1, minWidth: 0 }}>
              <div className="wgh"><b>{pubOn ? "Internal website" : "Not on internal website"}</b><span className="sub">{!pubOn ? "Skipped" : ctxDone ? "Published" : "After portal"}</span></div>
              <div className="wsub">{!pubOn ? `The scheduler chose to skip it.${setupPub ? " Program setting is to publish." : ""}` : ctxDone ? webAt || "Published" : "Shows on the internal website once you mark it updated"}</div>
            </div></div>
          </div>
        </>
      )}
      {showSl && slLoaded && !askAshram && !(webSub && !slSaved && !regLinkSaved) && (
        <div className="info"><div className="ln reg"><Ic n="ext" /><div style={{ flex: 1, minWidth: 0 }}>
          <div className="wgh"><b>Registration link</b>{(slSaved || regLinkSaved) && !slEdit && <button className="o" style={LINK_BTN} onClick={() => setSlEdit(true)}>Edit</button>}</div>
          {(slSaved || regLinkSaved) && !slEdit
            ? <div className="wsub"><a className="lk" href={fixUrl(slSaved || regLinkSaved)} target="_blank" rel="noreferrer">{(slSaved || regLinkSaved).replace(/^https?:\/\//, "")}</a><Cp text={slSaved || regLinkSaved} on /></div>
            : slPicker(true)}
        </div></div></div>
      )}
      {slSaved && (staff || status === "Web updated") && !(showSl && slLoaded && !askAshram) && (
        <div className="info"><div className="ln"><Ic n="ext" /><div><span className="xk">Registration link:</span> <a className="lk" href={fixUrl(slSaved)} target="_blank" rel="noreferrer">{slSaved.replace(/^https?:\/\//, "")}</a><Cp text={slSaved} on /></div></div></div>
      )}
      {rlEditor && (
        <div className="info"><div className="ln"><Ic n="ext" /><div>
          <span className="xk">Registration link:</span>{" "}
          {rlOpen ? (
            <>
              <input className="tx" inputMode="url" placeholder="https://…" value={rlVal} onChange={(e) => setRlVal(e.target.value)} aria-label="Registration link" />
              {!rlOk && <div className="sub">The link must start with http:// or https://.</div>}
              <div className="acts"><button disabled={busy || !rlOk} onClick={saveRegLink}>Save link</button><button className="o" disabled={busy} onClick={() => setRlOpen(false)}>Cancel</button></div>
            </>
          ) : (
            <>
              {regLinkSaved ? <><a className="lk" href={fixUrl(regLinkSaved)} target="_blank" rel="noreferrer">{regLinkSaved.replace(/^https?:\/\//, "")}</a><Cp text={regLinkSaved} on /> </> : <span className="sub">none given. The website shows no Register button without one. </span>}
              <button type="button" className="mll" onClick={() => { setRlVal(regLinkSaved); setRlOpen(true); }}>{regLinkSaved ? "Change" : "Add link"}</button>
            </>
          )}
        </div></div></div>
      )}
      {!staff && !creative && (() => {
        const c = creativeForCentre(r, cco);
        if (!c) return null;
        return (
          <div className="info">
            <div className="ln"><Ic n="image" /><div><span className="xk">Creative:</span> <b>{c.label}</b></div></div>
          </div>
        );
      })()}
      {/* The centre coordinator's own sections (creatives ready to download, and the place for the next ones). */}
      {/* The announcement message with Copy: a centre coordinator, and the communication coordinator or admin (who also get Edit template). */}
      {!creative && (cco || canTemplates(me)) && <AnnouncementCard key={r.id} id={r.id} folded={foldMessage(me)} />}
      {!staff && !creative && <CentreDetailSections r={r} />}

      {reason && (status === "Cancelled" || status === "Postponed") && (
        <div className="rb"><div className="why"><div>{status}: {reason}</div>
          {cancelChangeOf(r) && (cancelChangeOf(r)?.needs ?? []).length ? <ChangeActs id={r.id} kind="cancel" needs={cancelChangeOf(r)?.needs} acks={cancelChangeOf(r)?.acks} onDone={() => { void done(); }} /> : null}
        </div></div>
      )}

      {error && <div className="rb"><div className="why"><div>{error}</div></div></div>}

      {sched && status === "Submitted" && (
        <div className="rb">
          <div className="info" style={{ background: "var(--chip)", borderRadius: 10, padding: "10px 12px", fontSize: 13 }}>
            <div className="ln"><Ic n="person" /><div>
              {mine && pick ? <><b>{lookup(pick)}</b> is booked for this on the Ishanga calendar, {shortRange(mine.start_date, mine.end_date)}. </> : null}
              {optional && !pick ? `No ${who.toLowerCase()} is needed unless you choose one. ` : ""}
              {!(mine && pick) && free.length ? <>Free{r.start_date ? ` on ${r.start_date === end ? dayWord(r.start_date).slice(4) : `${dayWord(r.start_date).slice(4)} to ${dayWord(end!).slice(4)}`}` : ""}: {free.slice(0, 5).map((t) => t.name).join(", ")}{free.length > 5 ? ` and ${free.length - 5} more` : ""}. </> : null}
              {hathaOnly ? null : baseName(r.program_name) === "Monthly Satsang"
                ? <Link href={`/scheduling/satsang?${new URLSearchParams({ ...(r.start_date ? { date: r.start_date } : {}), ...(r.cities?.name ? { centre: r.cities.name } : {}) }).toString()}`} className="lk">Plan in Satsang Ishanga Calendar</Link>
                : <Link href={`/scheduling/ishangas?${new URLSearchParams({ ...(r.start_date ? { date: r.start_date } : {}), ...(r.end_date ? { to: r.end_date } : {}), ...(pick ? { teacher: pick } : {}) }).toString()}`} className="lk">View in Ishanga Calendar</Link>}
            </div></div>
          </div>
          <div className="asg" style={{ marginTop: 10 }}>
            <div className="asl">{who}{optional ? " (optional)" : ""}</div>
            <div className="asr">
              {plannedLines}
              {extras !== null ? crewEditor(`Select ${who}`, "confirm")
                : <IshangaPicker label={who} value={pick} disabled={busy} loading={!ready} items={pickItems} noneLabel={`Select ${who}`} clearLabel="Clear selection" caption={pickCaption} groupLabels={pickLabels} onChange={(v) => { setPick(v); setPending(null); }} />}
            </div>
            {sched && status === "Submitted" && (
              <div style={{ marginTop: 14 }}>
                <div className="sub" style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}><Ic n="sliders" />Choices for this request</div>
                <div className="mchb" style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "0 12px", background: "var(--card)" }}>
                  <ChoiceRow first icon="building" label="Registration" note={centreBy ? `The centre chose ${byName(centreBy)}.` : undefined} flag={manyPractices ? manyMsg : centreBy && by !== centreBy ? "Differs from the centre's choice" : undefined}>
                    <Seg disabled={busy} value={by} opts={[["Centre", "Centre program"], ["Ashram", "Foundation program"]]} onPick={(v) => { setAskOver(false); setDraft((q) => ({ ...q, schedBy: v })); }} />
                  </ChoiceRow>
                  <ChoiceRow icon="globe" label="Internal website" flag={setupPub && !pubOn ? "Program setting is to publish" : !setupPub && pubOn ? "Program setting is not to publish" : undefined}>
                    <Seg disabled={busy} value={pubOn ? "on" : "off"} opts={[["on", "Publish"], ["off", "Skip"]]} onPick={(v) => {
                      setAskOver(false);
                      if (v === "on") { if (!setupPub && !linked) { setError(`${baseName(r.program_name)} is not linked to a website program yet, so it cannot be published there.`); return; } setDraft((q) => (setupPub ? { ...q, webOff: false } : { ...q, webOn: true })); }
                      else setDraft((q) => (setupPub ? { ...q, webOff: true } : { ...q, webOn: false }));
                    }} />
                  </ChoiceRow>
                  {canSayVol && (
                    <ChoiceRow icon="usercheck" label="Conducting volunteer assigned" note={volCentre ? `The centre said ${volCentre}.` : undefined} flag={volCentre && volAssigned !== volCentre ? "Differs from the centre's answer" : undefined}>
                      <Seg disabled={busy} value={volAssigned} opts={[["Yes", "Yes"], ["No", "No"]]} onPick={(v) => { setAskOver(false); setDraft((q) => ({ ...q, schedVol: v })); }} />
                    </ChoiceRow>
                  )}
                </div>
              </div>
            )}
            {askOver && overrideNotes.length > 0 && (
              <div className="why" style={{ marginTop: 10 }}><div><b>Before you confirm.</b> {overrideNotes.join(" ")} Do you want to continue?</div>
                <div className="acts"><button disabled={busy} onClick={() => { setAskOver(false); void confirm(); }}>Confirm anyway</button>
                  <button className="o" onClick={() => setAskOver(false)}>Go back</button></div></div>
            )}
            <div className="sub">{(optional ? "Pick a person if someone is going, or press Confirm below to go ahead without one. " : `Pick the ${who}, then press Confirm below. `) + (toWeb ? "Confirming sends the program to web update." : direct ? "Confirming publishes it on the website straight away." : "Confirming completes it. No web update is needed.")}</div>
            {hallReq && <div className="why"><div>First mark the hall as booked in Edit request.</div></div>}
            {needVenue && <div className="why"><div>Add the venue in Edit request first. The website listing needs it.</div></div>}
            {addingVenue && <div className="sub">Adding the venue to the venue list…</div>}
          </div>
        </div>
      )}

      <VenueChange
        part="notice"
        r={online ? { ...r, online } : r}
        onDone={() => { void done(); }}
        canChange={sched && (status === "Awaiting Web Update" || status === "Web updated") && !isInst && (!r.start_date || r.start_date >= today)}
        trip={travel}
        needs={[
          ...(toWeb ? ["web"] : []),
          ...(r.creative_state ? ["creative"] : []),
          ...(["Inner Engineering", "Monthly Satsang"].includes(baseName(r.program_name)) && (r.creative_state || r.message_delivered_at) ? ["comm"] : []),
        ]}
      />

      <ContactChange part="notice" r={r} onDone={() => { void done(); }} canChange={sched && (status === "Awaiting Web Update" || status === "Web updated") && !travel && !isInst && (!r.start_date || r.start_date >= today)} />

      {boardStage && needBoardMl && (
        <div className="rb"><BoardingMl r={r as unknown as { id: string; details: Record<string, unknown> | null }} canEdit required={needBoardMl} onSaved={() => { void done(); }} /></div>
      )}
      {mlStage && r.venue_id && r.venues && needMl && (
        <div className="rb"><VenueMl r={r as unknown as VenueMlRow} canEdit required={needMl} onSaved={() => { void done(); }} /></div>
      )}


      {sched && (status === "Awaiting Web Update" || status === "Web updated") && (!r.start_date || r.start_date >= today) && (
        <div className="rb chgbox">
          <div className="sub" style={{ fontWeight: 600, display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}><Ic n="sliders" />Changes after confirming</div>
      <VenueChange
        part="row"
        r={online ? { ...r, online } : r}
        onDone={() => { void done(); }}
        canChange={sched && (status === "Awaiting Web Update" || status === "Web updated") && !isInst && (!r.start_date || r.start_date >= today)}
        trip={travel}
        needs={[
          ...(toWeb ? ["web"] : []),
          ...(r.creative_state ? ["creative"] : []),
          ...(["Inner Engineering", "Monthly Satsang"].includes(baseName(r.program_name)) && (r.creative_state || r.message_delivered_at) ? ["comm"] : []),
        ]}
      />

      <ContactChange part="row" r={r} onDone={() => { void done(); }} canChange={sched && (status === "Awaiting Web Update" || status === "Web updated") && !travel && !isInst && (!r.start_date || r.start_date >= today)} />
          <ChangeRow icon="usercheck" label={extraNames.length ? `${who}s` : who} value={r.teacher_id ? [lookup(r.teacher_id) ?? "", ...extraNames].filter(Boolean).join(", ") : "Not assigned"} action={r.teacher_id ? "Reassign" : "Assign"} open={asgOpen} onOpen={() => setAsgOpen(true)} onClose={() => { setCrew(savedKey ? savedKey.split(",") : []); setAdding(false); setAsgOpen(false); }}>
            {plannedLines}
            {extras !== null ? crewEditor("Not assigned", "save")
              : <IshangaPicker label={who} value={pick} disabled={busy} items={pickItems} noneLabel="Not assigned" clearLabel="Not assigned" caption={pickCaption} groupLabels={pickLabels} onChange={(v) => { setPick(v); setPending(null); }} />}
            <div className="why opt" style={{ marginTop: 8 }}>{r.teacher_id ? "Reassign" : "Assign"} anytime until the program starts. The request stays &ldquo;{status === "Web updated" ? "Web updated" : "Awaiting web update"}&rdquo;. If the name is on the website or a creative, tell the web update team.</div>
            <div className="acts" style={{ marginTop: 8 }}>
              <button disabled={busy || (extras !== null ? crew.join(",") === savedKey : pick === (r.teacher_id ?? ""))} onClick={async () => { await assignOnly(); setAsgOpen(false); }}>{r.teacher_id ? "Reassign" : "Assign"}</button>
              <button className="o" style={LINK_BTN} onClick={() => { setCrew(savedKey ? savedKey.split(",") : []); setAdding(false); setAsgOpen(false); }}>Keep as it is</button>
            </div>
          </ChangeRow>
        </div>
      )}
      {!creative && staff && (status === "Cancelled" || status === "Postponed") && r.teachers?.name && (
        <div className="ln" style={{ marginTop: 12 }}><Ic n="person" /><div>{who} <b>{r.teachers.name}</b></div></div>
      )}

      {pending && (
        <div className="rb">
          <div className="why opt" style={{ color: "var(--ink)" }}>{lookup(pending.teacherId)} is planned on {pending.plans.map((x) => x.label).join(", ")} on these dates. Releasing removes that plan completely.</div>
          <div className="acts" style={{ marginTop: 8 }}>
            <button disabled={busy} onClick={() => (status === "Submitted" ? confirm(true) : assignOnly(true))}>Release and assign</button>
            <button className="o" onClick={() => setPending(null)}>Cancel</button>
          </div>
        </div>
      )}

      {staff && status === "Awaiting Web Update" && canPub && !venueOk && (
        <div className="rb"><div className="why"><div>This request has no venue yet. Use Add venue below. The website listing needs it.</div></div></div>
      )}

      {sched && status === "Submitted" && d.origin === "Public form" && (
        <div className="rb">
          {delAsk ? (
            <div className="acts">
              <button className="o dg" disabled={busy} style={{ marginLeft: 0 }} onClick={async () => {
                setBusy(true); setError(null);
                const { error } = await supabase.from("requests").delete().eq("id", id);
                setBusy(false);
                if (error) return setError(error.message);
                onChanged();
              }}>Yes, delete it</button>
              <button className="o" onClick={() => setDelAsk(false)}>Keep it</button>
            </div>
          ) : (
            <div className="acts mhid"><button className="o dg" style={{ marginLeft: 0 }} onClick={() => setDelAsk(true)}>Delete as spam</button></div>
          )}
        </div>
      )}

      {!creative && (cxOpen ? (
        <div className="rb msheet">
          <div className="mshh">
            <div className="mshs"><b>Cancel this program</b></div>
            <button type="button" className="mshx" aria-label="Close" onClick={() => { setCx(null); setCxOpen(false); }}>✕</button>
          </div>
          <div className="asl mshdt" style={{ fontWeight: 700, marginBottom: 6 }}>Cancel this program</div>
          <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Reason (kept with the request)" aria-label="Reason" />
          <div className="sub" style={{ marginTop: 6 }}>A cancelled program stays in Cancelled. If it happens later, the centre coordinator raises a new request.</div>
          <div className="acts" style={{ marginTop: 8 }}>
            <button className="o dg" disabled={busy || !why.trim()} onClick={() => stop("Cancelled")} style={{ marginLeft: 0 }}>Cancel program</button>
            <button className="o" onClick={() => { setCx(null); setCxOpen(false); }}>Keep it</button>
          </div>
        </div>
      ) : (
        <div className="acts mact" style={{ marginTop: 12 }}>
          {sched && status === "Submitted" && !pastProg && (() => {
            const need = needVenue ? "Needs a venue to confirm" : hallReq ? "Needs the hall booked to confirm" : needMl || needBoardMl ? "Needs the Malayalam details to confirm" : (!pick && !optional) ? "Needs an ishanga to confirm" : !ready ? "Loading details" : "";
            return need ? <div className="mneed">{need}</div> : null;
          })()}
          {sched && status === "Submitted" && pastProg && <span className="sub">The program date has passed, so it cannot be confirmed. Cancel it if it did not run.</span>}
          {sched && status === "Submitted" && !pastProg && <button disabled={busy || !ready || hallReq || needVenue || needMl || needBoardMl || (!pick && !optional)} onClick={() => { if (overrideNotes.length && !askOver) setAskOver(true); else void confirm(); }}>{extras !== null && ready ? confirmWord(cov) : "Confirm"}</button>}
          {sched && status === "Submitted" && <Link href={`/scheduling/${id}/edit`} className="o mhid" style={{ display: "inline-flex", alignItems: "center", minHeight: 38, padding: "0 14px", borderRadius: 10, border: "1.5px solid var(--ac)", color: "var(--ac)", fontWeight: 600, fontSize: 14, textDecoration: "none", gap: 6 }}><Ic n="edit" />Edit request</Link>}
          {staff && status === "Awaiting Web Update" && !!(r.end_date ?? r.start_date) && (r.end_date ?? r.start_date)! < today && <span className="sub">The program date has passed, so it is no longer put on the website. Cancel it if it did not run.</span>}
          {staff && status === "Awaiting Web Update" && !((r.end_date ?? r.start_date) && (r.end_date ?? r.start_date)! < today) && (askAshram
            ? <div className="rb" style={{ width: "100%", background: "var(--chip)", borderRadius: 10, padding: 12 }}>
                <div style={{ fontWeight: 600, marginBottom: 8, display: "flex", alignItems: "center", gap: 6 }}><Ic n="globe" />Is this live in the Foundation portal?</div>
                {slKind && <div style={{ marginBottom: 10 }}><div style={{ fontWeight: 600 }}>Registration link</div>{slPicker(false)}</div>}
                <div className="acts" style={{ marginTop: 0 }}>
                  <button disabled={busy || !slOk || (!!slKind && ((slNeed === "yes" && !slUrl.trim()) || (slNeed === "no" && isSat && !slPlain.trim())))} onClick={() => void confirmWeb()}>{canPub ? "Yes, publish to the website" : "Yes, mark web updated"}</button>
                  <button className="o" style={LINK_BTN} onClick={() => setAskAshram(false)}>Not yet</button>
                </div>
              </div>
            : <button disabled={busy || !ready || (canPub && !venueOk)} onClick={() => { if (unlinked && pubOn) setError(`${baseName(r.program_name)} is not linked to a website program yet, so it cannot be published.`); else if (by === "Centre") { if (canPub) void publish(); else void change({ status: "Web updated" }, `Status: Awaiting Web Update → Web updated. ${pubOn ? "Portal and internal website" : "Portal only"}`); } else if (webSub) setAskAshram(true); else void submitForWeb(); }} title={canPub && !venueOk ? "Choose a venue from the list first" : ""}>{by === "Centre" ? (canPub ? "Web update" : "Mark web updated") : webSub ? "Mark web updated" : "Mark submitted to portal"}</button>)}
          {staff && status === "Awaiting Web Update" && webSub && !askAshram && <button className="o mhid" disabled={busy} onClick={() => undoSubmitted()}>Not submitted yet</button>}
          {staff && status === "Web updated" && <button className="o mhid" disabled={busy} onClick={() => change({ status: "Archived" }, "Status: Web updated → Archived")}>Archive</button>}
          {staff && status === "Postponed" && nextOk.some((n) => n.to === "Submitted") && (
            <button className="o mhid" disabled={busy} onClick={() => change({ status: "Submitted" }, `Status: ${status} → Submitted`)}>Move back to Requests</button>
          )}
          {!creative && (
            <span className="mhid" style={{ marginLeft: "auto", display: "inline-flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="o" style={{ border: 0, background: "transparent", color: "var(--mut)", display: "inline-flex", alignItems: "center", gap: 6 }} onClick={() => setShowHist(!showHist)}><Ic n="clock" />{showHist ? "Hide history" : `History (${shownHist.length})`}</button>
              {canStop && <button className="o dg" style={{ border: 0, background: "transparent", color: "var(--no)", display: "inline-flex", alignItems: "center", gap: 6 }} onClick={() => setCxOpen(true)}><Ic n="xc" />Cancel program</button>}
            </span>
          )}
          {!cco && (!staff || (!sched && status === "Submitted")) && <span className="sub">The scheduling team will confirm this request.</span>}
          {!creative && staff && (
            <button type="button" className="o mmore" aria-label="More actions" aria-haspopup="dialog" onClick={() => setMmOpen(true)}>More</button>
          )}
        </div>
      ))}
      {mmOpen && !creative && staff && (
        <div className="mmsh" role="dialog" aria-label="More actions">
          <button type="button" className="mmbk" aria-label="Close" onClick={() => setMmOpen(false)} />
          <div className="mmp">
            <div className="mmg" aria-hidden="true" />
            {sched && status === "Submitted" && <Link href={`/scheduling/${id}/edit`} className="mmr" onClick={() => setMmOpen(false)}><Ic n="edit" />Edit request</Link>}
            {status === "Awaiting Web Update" && webSub && <button type="button" className="mmr" disabled={busy} onClick={() => { setMmOpen(false); void undoSubmitted(); }}>Not submitted yet</button>}
            {status === "Web updated" && <button type="button" className="mmr" disabled={busy} onClick={() => { setMmOpen(false); void change({ status: "Archived" }, "Status: Web updated → Archived"); }}>Archive</button>}
            {status === "Postponed" && nextOk.some((n) => n.to === "Submitted") && <button type="button" className="mmr" disabled={busy} onClick={() => { setMmOpen(false); void change({ status: "Submitted" }, `Status: ${status} → Submitted`); }}>Move back to Requests</button>}
            <button type="button" className="mmr" onClick={() => { setMmOpen(false); setShowHist(!showHist); }}><Ic n="clock" />{showHist ? "Hide history" : `History (${shownHist.length})`}</button>
            {sched && status === "Submitted" && d.origin === "Public form" && !delAsk && <button type="button" className="mmr dg" onClick={() => { setMmOpen(false); setDelAsk(true); }}>Delete as spam</button>}
            {canStop && <button type="button" className="mmr dg" onClick={() => { setMmOpen(false); setCxOpen(true); }}><Ic n="xc" />Cancel program</button>}
          </div>
        </div>
      )}

      {extra}

      {!creative && showHist && (
      <div className="rb xg">
        {showHist && (
          <div style={{ marginTop: 8 }}>
            {shownHist.map((h) => (
              <div className="actr" key={h.id}><span className="when">{new Date(h.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span><span>{h.action} <span className="sub">— {h.by_name || plainName(h.by_email)}</span></span></div>
            ))}
            {shownHist.length === 0 && <div className="sub">No history yet.</div>}
          </div>
        )}
      </div>
      )}
    </div>
  );
}
