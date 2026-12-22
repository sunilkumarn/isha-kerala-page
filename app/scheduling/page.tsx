"use client";

import { KW, isKw } from "./CityOptions";
import Link from "next/link";
import { Fragment, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { plainName } from "./whoName";
import { centreLabel, creativeForCentre, isAdmin, isCreative, isStaff, reqChip, venueChangeOf, contactChangeOf, webSubmitted, progTitle, isoAddDays, REQUEST_COLS, type RequestRow } from "@/lib/scheduling";
import { useMe } from "./MeContext";
import { Ic } from "./Icons";
import { HeadExpected, HeadTop } from "./headBits";
import RequestPanel, { baseName } from "./RequestPanel";
import { hathaCheck, ieCheck, loadFeeCtx, type FeeCtx } from "@/lib/feecheck";
import { cached } from "@/lib/refcache";

type Row = RequestRow & { updated_at: string | null };
type Act = { id: number; at: string; by_email: string | null; by_name?: string | null; action: string | null };
type Tab = "dash" | "req" | "conf" | "live" | "cx";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const STG: Record<Exclude<Tab, "dash">, string[]> = { req: ["Submitted"], conf: ["Awaiting Web Update"], live: ["Web updated"], cx: ["Cancelled", "Postponed"] };
const STL: Record<Exclude<Tab, "dash">, string> = { req: "Requests", conf: "Awaiting web update", live: "Web updated", cx: "Cancelled" };
const TABI: Record<Tab, string> = { dash: "chart", req: "inbox", conf: "checkc", live: "globe", cx: "xc" };
const PGROUPS = ["Programs", "Annual offerings", "Live streaming", "Free offerings", "Visits", "Other"];
const PGTYPE: Record<string, number> = {
  "Inner Engineering": 0, "Monthly Satsang": 0, "Guru Pooja": 0, "Hatha Yoga": 0,
  "Isha Sangamam": 3, "Samyama Satsang": 3, "Bhairavi Sadhana": 1, "Shivanga Sadhana": 1,
  "Guru Purnima": 2, "Enlightenment Day": 2, "Sadhguru Satsang": 2,
  "Free Yoga": 3, "Free Inner Engineering Intro": 3, "Temple offerings": 3, "Ananda Alai Meet": 3, "Practice Correction Session": 3,
  "Ashram Visit": 4, "Temple visit": 4, "Maha Shivaratri at Isha": 4,
};
const PK: Record<string, string> = {
  "Inner Engineering": "IE", "Monthly Satsang": "SA", "Isha Sangamam": "SA", "Guru Pooja": "GP", "Hatha Yoga": "HY", "Free Yoga": "FY", "Ashram Visit": "AV",
  "Samyama Satsang": "SA", "Bhairavi Sadhana": "SA", "Shivanga Sadhana": "SA", "Guru Purnima": "SA", "Enlightenment Day": "SA", "Sadhguru Satsang": "SA",
  "Free Inner Engineering Intro": "FY", "Temple offerings": "AV", "Temple visit": "AV", "Maha Shivaratri at Isha": "AV", Other: "FY",
};
// Programs added in Program setup carry their own group; those override the built-in table.
let PGOVR: Record<string, number> = {};
const pgOf = (n: string) => (PGOVR[baseName(n)] !== undefined ? PGOVR[baseName(n)] : PGTYPE[baseName(n)] !== undefined ? PGTYPE[baseName(n)] : 5);
const SCH: Record<string, [string, string, string]> = {
  Submitted: ["in", "", "Submitted"], "Awaiting Web Update": ["wa", "clock", "Awaiting web update"], "Web updated": ["ok", "check", "Web updated"],
  Cancelled: ["mu", "archive", "Cancelled"], Postponed: ["mu", "clock", "Postponed"], Archived: ["mu", "archive", "Archived"],
};

const ymd = (s: string) => s.split("-").map(Number);
const wd = (s: string) => { const [y, m, d] = ymd(s); return DAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; };
const fmt = (s: string) => { const [y, m, d] = ymd(s); return `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`; };
const monthOf = (r: Row) => (r.start_date ?? "").slice(0, 7);
const monthLbl = (m: string) => `${MON[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
const waitDays = (r: Row) => { const t = new Date(r.updated_at ?? r.created_at).getTime(); return Number.isNaN(t) ? 0 : Math.floor((Date.now() - t) / 864e5); };
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 6e4));
  if (Number.isNaN(m)) return "";
  return m < 1 ? "Just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} ${Math.round(m / 60) === 1 ? "hour" : "hours"} ago` : m < 2880 ? "Yesterday" : `${Math.round(m / 1440)} days ago`;
};
const shortWhen = (s: string | null) => { if (!s) return "Date to be decided"; const [, m, d] = ymd(s); return `${d} ${MON[m - 1]}`; };

function Tile({ r }: { r: Row }) {
  if (!r.start_date) return <div className="tile"><b>TBD</b><div className="d">–</div><div className="w">&nbsp;</div></div>;
  const e = r.end_date ?? r.start_date, a = ymd(r.start_date), b = ymd(e), same = r.start_date === e;
  const mm = a[1] === b[1] ? MON[a[1] - 1] : `${b[2]} ${MON[b[1] - 1]}`;
  return (
    <div className="tile"><b>{mm}</b><div className={`d${a[1] !== b[1] ? " x" : ""}`}>{same ? a[2] : a[1] !== b[1] ? `${a[2]} ${MON[a[1] - 1]} –` : `${a[2]}–${b[2]}`}</div><div className="w">{same ? wd(r.start_date) : `${wd(r.start_date)}–${wd(e)}`}</div></div>
  );
}
function Chip({ s, sub = false, hide = false, cls = "" }: { s: string; staff?: boolean; sub?: boolean; hide?: boolean; cls?: string }) {
  const c = reqChip(s, sub);   // everyone sees the same word and the same colour
  return <span className={`stc ${c.tone}${c.icon === "send" ? " sfw" : ""}${hide ? " mhide" : ""}${cls ? ` ${cls}` : ""}`}><Ic n={c.icon} />{c.label}</span>;
}
// Phone list card: the date as words ("Sun 3 Jan", "20 to 26 Jan"). Hidden on wider screens, which show the date tile.
function dateWords(r: Row) {
  if (!r.start_date) return "Date to be decided";
  const e = r.end_date ?? r.start_date, a = ymd(r.start_date), b = ymd(e);
  if (r.start_date === e) return `${wd(r.start_date)} ${a[2]} ${MON[a[1] - 1]}`;
  return a[1] === b[1] ? `${a[2]} to ${b[2]} ${MON[b[1] - 1]}` : `${a[2]} ${MON[a[1] - 1]} to ${b[2]} ${MON[b[1] - 1]}`;
}

function RowCard({ r, sel, open, onPick, staff, fs, fees, aud, ipub, ps, noFull, children }: { r: Row; sel: boolean; open: boolean; onPick: () => void; staff: boolean; noFull?: boolean; fs?: { ok: boolean; text: string; dup?: boolean } | null; fees?: Record<string, string>; aud?: Record<string, string>; ipub?: Record<string, boolean>; ps?: Record<string, { assign: string; need: boolean; say: boolean; lang?: boolean }>; children?: React.ReactNode }) {
  const prog = baseName(r.program_name);
  const d = (r.details ?? {}) as Record<string, unknown>;
  const private_ = /Private institution/i.test(r.program_name);
  const setupFee = (fees ?? {})[prog] ?? "";
  const visitFee = d.fee !== undefined && d.fee !== null && String(d.fee).trim() !== "" ? (Number(String(d.fee).replace(/,/g, "")) > 0 ? "Paid" : "Free") : "";
  const payLbl = d.youth === "Yes" ? "Free" : /^paid$/i.test(setupFee) ? "Paid" : /^free$/i.test(setupFee) ? "Free" : visitFee;
  // One line for every program: language, paid or free, and who it is for (Youth, Private, or the program's own audience).
  const audLbl = d.youth === "Yes" ? "Youth" : private_ ? "Private" : (aud ?? {})[prog] ?? "";
  // On phones the details line uses small icons and codes (rupee, gift, globe, lotus, padlock); the words stay for desktop, the open card header, screen readers and tooltips.
  const AUD_ICON: Record<string, string> = { Public: "globe", Meditators: "lotus", Private: "lock" };
  const pmx = (word: string, mark: React.ReactNode) => <span><span className="pmw">{word}</span><span className="pmi" role="img" aria-label={word} title={word}>{mark}</span></span>;
  const langNode: React.ReactNode = r.language && (ps ?? {})[prog]?.lang !== false ? r.language : null;   // hidden where the program setup does not ask for a language
  const pmParts: React.ReactNode[] = [
    payLbl === "Paid" ? pmx("Paid", <Ic n="rupee" />) : payLbl === "Free" ? pmx("Free", <Ic n="gift" />) : payLbl,
    AUD_ICON[audLbl] ? pmx(audLbl, <Ic n={AUD_ICON[audLbl]} />) : audLbl,
  ].filter(Boolean);
  const gone = r.status === "Cancelled" || r.status === "Postponed" || r.status === "Archived";
  // On phone list cards every card has three rows: centre and date, program and language, and a bottom row with the teacher (or "Not assigned yet") on the left and the fee and audience icons on the right.
  const showCwho = staff && !!r.teachers?.name;
  // Left side of the bottom row when nobody is named: amber "Not assigned yet" only when a teacher is required, otherwise a quiet grey line that says why there is none. A trip or visit (it has a visit type or boarding point) shows nothing.
  const setup = (ps ?? {})[prog];
  const tword = /hatha/i.test(prog) ? "Hatha teacher" : "Ishanga";
  const hasRole = !d.visitType && !String(d.boarding ?? "").trim();   // a trip or visit has no teacher; every other program can have one
  const centreSays = !!setup?.say && d.volAssigned === "Yes";
  let soft = "", needT = false;
  if (staff && !gone && !r.teachers?.name && hasRole) {
    if (r.status === "Submitted") { if (centreSays) soft = "Assigned by the centre"; else if (!setup || setup.assign === "Required") needT = true; else soft = `${tword} optional`; }
    else if (r.status === "Awaiting Web Update" || r.status === "Web updated") soft = centreSays ? "Assigned by the centre" : `No ${tword}`;
  }
  const showNeed = needT && !r.teacher_id;
  const SEP = <span className="sep"> · </span>;
  const pm = (langNode || pmParts.length) ? <>
    {langNode ? <span className="plang">{langNode}{pmParts.length ? SEP : null}</span> : null}
    {pmParts.length ? <span className="prest hr">{pmParts.map((x, i) => <span key={i}>{i ? SEP : null}{x}</span>)}</span> : null}
  </> : null;
  const rowIcons = pmParts.length ? <span className="rowicons">{pmParts.map((x, i) => <span key={i}>{x}</span>)}</span> : null;
  // A trip or visit has no teacher; its bottom row shows the boarding point and how many are expected.
  const boardTxt = String(d.boarding ?? "").trim(), expTxt = String(d.regExpected ?? "").trim();
  const visNode = staff && !!(d.visitType || boardTxt) && (boardTxt || expTxt) ? <div className="msoft mvis">{boardTxt ? <span><Ic n="pin" />{boardTxt}</span> : null}{expTxt ? <span><Ic n="users" />{expTxt} expected</span> : null}{rowIcons}</div> : null;
  const showReady = staff && !gone && r.status === "Awaiting Web Update" && !webSubmitted(r);
  return (
    <div className={`rq ${PK[prog] ?? "IE"}${gone ? " cx" : ""} cmp${sel ? " sel" : ""}`}>
      <div className="top tg" role="button" tabIndex={0} onClick={onPick} onKeyDown={(e) => { if (e.key === "Enter") onPick(); }} title={open ? "Tap to close" : "Tap for details"}>
        {open ? <button type="button" className="mback" aria-label="Back to the list" onClick={(e) => { e.stopPropagation(); onPick(); }}>&#8249;</button> : null}
        <Tile r={r} />
        <div className="mid">
          {open ? null : <div className="mdl">{dateWords(r)}</div>}
          <div className="cen">{centreLabel(r)}{open ? <HeadExpected r={r} staff={staff} /> : null}</div>
          <div className="prog"><span className="pb"><i />{progTitle(prog, r as never)}</span>{pm && <span className="pm">{pm}</span>}</div>
          {showCwho && <div className="cwho"><Ic n="person" /><span className="rl">{prog === "Hatha Yoga" ? "Hatha teacher" : "Ishanga"} </span><b>{r.teachers!.name}</b>{rowIcons}</div>}
          {showNeed ? <div className="mneedl"><Ic n="person" />Not assigned yet{rowIcons}</div> : null}
          {visNode}
          {soft ? <div className="msoft"><Ic n="person" />{soft}{rowIcons}</div> : null}
          {showReady ? <div className="mrdy"><Ic n="send" />Ready to submit for web update{showCwho || showNeed || soft || visNode ? null : rowIcons}</div> : null}
          {!showCwho && !showNeed && !soft && !visNode && !showReady && (rowIcons || !staff) ? <div className="r3">{!staff ? <Chip s={r.status} sub={webSubmitted(r)} cls="r3c" /> : null}{rowIcons}</div> : null}
          {staff && noFull ? <div className="msoft mnofull">No Ishanga for the whole program</div> : null}
          {staff && !gone && (r.status === "Awaiting Web Update" || r.status === "Web updated") && d.schedBy === "Ashram" && (ipub ?? {})[prog] && d.webOff === true ? <div className="mwhere"><Ic n="monitor" />Not on internal website</div> : null}
          {!gone && r.created_at ? <div className="snc rqs">{(() => { const a = ago(r.created_at); return a ? `Requested ${a.charAt(0).toLowerCase()}${a.slice(1)}` : ""; })()}</div> : null}
        </div>
        {open ? <HeadTop r={r} staff={staff} /> : null}
        <div className="rt2"><Chip s={r.status} staff={staff} sub={webSubmitted(r)} cls={staff ? "" : "lhide"} hide={staff && (r.status === "Submitted" || r.status === "Web updated" || (r.status === "Awaiting Web Update" && !webSubmitted(r)))} />{!staff && !gone && (() => { const c = creativeForCentre(r); return c ? <span className={`stc ${c.tone}`}><Ic n={c.icon} />{c.label}</span> : null; })()}{venueChangeOf(r) ? <div className="vcn"><Ic n="alert" />Venue changed</div> : null}{fs && <div className={`fsm ${fs.ok ? "y" : "n"}${fs.dup ? " dup" : ""}`}><Ic n={fs.ok ? "check" : "alert"} />{fs.text}</div>}</div>
      </div>
      {children}
    </div>
  );
}

export default function HomePage() {
  return <Suspense fallback={<p className="sub">Loading…</p>}><Gate /></Suspense>;
}

// Creative and communication team logins never see the request pipelines: they go straight to their own page,
// and this page renders nothing for them (not even for a moment) so the pipelines are never loaded.
function Gate() {
  const me = useMe();
  const router = useRouter();
  const team = !!me && !isStaff(me) && (isCreative(me) || me.roles.includes("communication")) && !me.roles.includes("requester");
  const to = me?.roles.includes("communication") ? "/scheduling/communication" : "/scheduling/creatives";
  useEffect(() => { if (team) router.replace(to); }, [team, to, router]);
  if (team) return <p className="sub">Loading…</p>;
  return <Home />;
}

type Planned = { total: number; byProgram: Record<string, number>; next: { program: string; label: string; teacher_id: string; teacher: string; start: string; end: string; place: string } | null; noFull?: { n: number; ids: string[] } };

function Home() {
  const me = useMe();
  const staff = isStaff(me);
  const admin = isAdmin(me);
  const nav = useRouter();
  // "Planned, no request yet": the Ishanga Calendar's ○ items, counted on the server (scheduling and admins). If it cannot load, the cards are as before.
  const seesPlanned = !!me && (admin || me.roles.includes("scheduling"));
  const [planned, setPlanned] = useState<Planned | null>(null);
  const sp = useSearchParams();
  const [rows, setRows] = useState<Row[]>([]);
  const [fees, setFees] = useState<Record<string, string>>({});
  const [aud, setAud] = useState<Record<string, string>>({});
  const [ipub, setIpub] = useState<Record<string, boolean>>({});
  const [psi, setPsi] = useState<Record<string, { assign: string; need: boolean; say: boolean; lang?: boolean }>>({});
  const [acts, setActs] = useState<Act[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The tab, filters, sort and page are kept in the address, so Back from a card or the edit screen returns to the same place.
  const [tab, setTab] = useState<Tab>(() => (["req", "conf", "live", "cx"].includes(sp.get("t") ?? "") ? (sp.get("t") as Tab) : "dash"));
  const [q, setQ] = useState(() => sp.get("q") ?? "");
  const [centre, setCentre] = useState(() => sp.get("c") ?? "");
  const [month, setMonth] = useState(() => sp.get("m") ?? "");
  const [older, setOlder] = useState(() => Number(sp.get("o")) || 0);
  const [fp, setFp] = useState<string[]>(() => (sp.get("f") ?? "").split("|").filter(Boolean));
  const [nofull, setNofull] = useState(false);   // only the requests with no Ishanga for the whole program (from the Pipeline card)
  const [ft, setFt] = useState("");
  const [mfo, setMfo] = useState(false); // phone: Filters sheet
  const [page, setPage] = useState(() => Number(sp.get("p")) || 0);
  const [sortBy, setSortBy] = useState<"new" | "chg" | "date">(() => (sp.get("s") === "date" ? "date" : sp.get("s") === "chg" ? "chg" : "new"));
  useEffect(() => {
    try {
      const u = new URLSearchParams(window.location.search);
      const put = (k: string, v: string) => { if (v) u.set(k, v); else u.delete(k); };
      put("t", tab === "dash" ? "" : tab); put("q", q); put("c", centre); put("m", month); put("o", older ? String(older) : ""); put("f", fp.join("|")); put("p", page ? String(page) : ""); put("s", sortBy === "new" ? "" : sortBy);
      const qs = u.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
      // Remembered for this browser tab, so Home returns here from the calendars, Creatives and the other pages.
      u.delete("open");
      sessionStorage.setItem("sch.home", u.toString());
    } catch { /* the address is only a convenience */ }
  }, [tab, q, centre, month, older, fp, page, sortBy]);
  // Home tapped while already on Home: back to the dashboard.
  useEffect(() => {
    const toDash = () => { setTab("dash"); setQ(""); setCentre(""); setMonth(""); setOlder(0); setFp([]); setFt(""); setPage(0); setSel(""); };
    window.addEventListener("sch:dash", toDash);
    return () => window.removeEventListener("sch:dash", toDash);
  }, []);
  const [sel, setSel] = useState("");
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [wide, setWide] = useState(false);
  const [narrow, setNarrow] = useState(false);   // phone: a shorter search hint, so the box is not cut off beside the Filters button
  const [ctx, setCtx] = useState<FeeCtx | null>(null);
  useEffect(() => { if (!staff || tab === "dash" || ctx) return; loadFeeCtx().then(setCtx).catch(() => setCtx(null)); }, [tab, staff, ctx]);   // fees and centre tiers are for the scheduling team only: a centre coordinator never loads or caches them
  const fsOf = (r: Row) => {
    if (!ctx || r.status !== "Submitted") return null;
    const h = hathaCheck(ctx, r);
    if (h) return { ok: h.ok, text: h.ok ? "Covers expenses" : "Does not cover expenses" };
    const i = ieCheck(ctx, r);
    if (i) return { ok: i.ok, text: i.ok ? "Covers expenses" : "Hall rent above the limit", dup: true };   // dup: the details already show the limit chip with the same verdict
    return null;
  };

  // The staff Overview only needs a few columns, so it loads those. The lists load everything.
  const slim = staff && tab === "dash";
  const [full, setFull] = useState(false);
  const [showPast, setShowPast] = useState(false);   // Web updated shows recent programs only; the rest load when asked for
  const [assign, setAssign] = useState<Record<string, string>>({});
  const [adf, setAdf] = useState("all");
  const load = useCallback(async () => {
    const cols = slim
      ? "id, city_id, program_name, status, start_date, end_date, language, teacher_id, created_at, updated_at, sender:details->>sender, place:details->>place, otherName:details->>otherName, vc:details->venueChange, cc:details->contactChange, cxr:details->>cxReason, cities(name)"
      : REQUEST_COLS;
    // The three reads do not depend on each other, so they go out together. Program setup rarely changes, so it comes from the cache.
    let reqQ = supabase.from("requests").select(cols).order("start_date", { ascending: true, nullsFirst: false }).limit(1000);
    if (!showPast) {
      // Programs older than about four months are not loaded until asked for, so the list stays light. A request opened from a link is always loaded.
      const cut = isoAddDays(new Date(Date.now() + 19800000).toISOString().slice(0, 10), -120);
      const oid = new URLSearchParams(window.location.search).get("open") ?? "";
      reqQ = reqQ.or(`end_date.gte.${cut},start_date.gte.${cut},and(start_date.is.null,end_date.is.null)${/^[\w-]+$/.test(oid) ? `,id.eq.${oid}` : ""}`);
    }
    const setupQ = cached("ps-basic-v2", async () => {
      const r = await supabase.from("program_setup").select("*");
      if (r.error) throw new Error(r.error.message);
      return ((r.data ?? []) as { name: string; fee: string | null; audience?: string | null; internal_portal?: boolean | null; assignment: string | null; form_group?: string | null; capabilities?: string[] | null; centre_can_say_assigned?: boolean | null; ask_language?: boolean | null }[]).map((x) => ({ name: x.name, need: (x.capabilities ?? []).length > 0, say: !!x.centre_can_say_assigned, lang: (x as { ask_language?: boolean | null }).ask_language !== false, fee: x.fee, audience: x.audience ?? null, internal_portal: !!x.internal_portal, assignment: x.assignment, form_group: x.form_group ?? null }));
    }).catch(() => null);
    const actQ = admin && slim ? supabase.from("request_history").select("id, at, by_email, by_name, action").order("at", { ascending: false }).limit(6) : Promise.resolve(null);
    const [{ data, error }, setup, a] = await Promise.all([reqQ, setupQ, actQ]);
    if (setup) { PGOVR = {}; setup.forEach((x) => { if (x.form_group) { const i = PGROUPS.indexOf(x.form_group); PGOVR[x.name] = i >= 0 ? i : 5; } }); }
    if (error) setError(error.message);
    else {
      const list = (data ?? []) as unknown as (Row & { sender?: string | null; place?: string | null; vc?: unknown; cc?: unknown; cxr?: string | null })[];
      setRows(slim ? list.map((x) => ({ ...x, details: { ...(x.sender ? { sender: x.sender } : {}), ...(x.place ? { place: x.place } : {}), ...(x.vc ? { venueChange: x.vc } : {}), ...(x.cc ? { contactChange: x.cc } : {}), ...(x.cxr ? { cxReason: x.cxr } : {}) } })) : list);
      setFull(!slim);
    }
    if (setup) {
      const m: Record<string, string> = {}, au: Record<string, string> = {}, ip: Record<string, boolean> = {};
      setup.forEach((x) => { if (x.fee) m[x.name] = x.fee; if (x.audience) au[x.name] = x.audience; ip[x.name] = !!x.internal_portal; });
      setFees(m); setAud(au); setIpub(ip);
      const pi: Record<string, { assign: string; need: boolean; say: boolean; lang?: boolean }> = {};
      setup.forEach((x) => { pi[x.name] = { assign: x.assignment ?? "Optional", need: !!x.need, say: !!x.say, lang: x.lang }; });
      setPsi(pi);
    }
    if (admin && slim) {
      const am: Record<string, string> = {};
      (setup ?? []).forEach((x) => { am[x.name] = x.assignment ?? "Optional"; });
      setAssign(am);
      setActs(((a?.data ?? []) as Act[]));
    }
    setLoading(false);
  }, [admin, slim, showPast]);
  useEffect(() => { load(); }, [load]);
  // The Planned read: the Overview's Planned stage, and on every list the requests with no Ishanga for the whole program. Read again on the Overview.
  const onDash = tab === "dash";
  useEffect(() => {
    if (!seesPlanned) return;
    let live = true;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const res = await fetch("/api/ishanga-calendar/planned", { headers: { Authorization: `Bearer ${data.session?.access_token ?? ""}` } });
        if (!res.ok) return;
        const j = (await res.json()) as Planned;
        if (live && typeof j?.total === "number" && j.byProgram) setPlanned(j);
      } catch { /* the dashboard renders without the Planned stage */ }
    })();
    return () => { live = false; };
  }, [seesPlanned, onDash]);

  useEffect(() => { setSlot(document.getElementById("sch-tbar")); }, []);
  useEffect(() => {
    const f = () => { setWide(window.innerWidth >= 1280); setNarrow(window.innerWidth < 720); };
    f(); window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);

  // Deep link from a notification or after saving: /scheduling?open=<id>
  const openId = sp.get("open");
  const rowsRef = useRef(rows); rowsRef.current = rows;
  const selRef = useRef(""); 
  // On a phone a request opens as its own screen. It takes one history step, so the phone's Back button returns to the list.
  const closeSel = () => { if (typeof window !== "undefined" && window.history.state?.rq) window.history.back(); else setSel(""); };
  const pickRow = (id: string) => {
    if (sel === id && !wide) return closeSel();
    setSel(id);
    if (!wide) { try { window.history.pushState({ ...(window.history.state ?? {}), rq: 1 }, ""); } catch { /* the address is unchanged either way */ } }
  };
  // The open request starts just below the site bar, so the menu stays in reach.
  // On a phone the page behind is locked while a request is open, and its scroll position is put back on close.
  useEffect(() => {
    if (!sel || wide) return;
    const bar = document.querySelector(".sch .bar") as HTMLElement | null;
    const root = document.querySelector(".sch") as HTMLElement | null;
    if (bar && root) root.style.setProperty("--barh", `${bar.offsetHeight}px`);
    const y = window.scrollY;
    const html = document.documentElement, body = document.body;
    const was = [html.style.overflow, body.style.overflow];
    window.scrollTo(0, 0);
    html.style.overflow = "hidden"; body.style.overflow = "hidden";
    return () => {
      html.style.overflow = was[0]; body.style.overflow = was[1];
      window.scrollTo(0, y);
    };
  }, [sel, wide]);
  useEffect(() => { const h = () => { if (selRef.current) setSel(""); }; window.addEventListener("popstate", h); return () => window.removeEventListener("popstate", h); }, []);
  const handled = useRef("");
  const [pend, setPend] = useState("");
  // Open one request: clear the search and filters that could hide it, go to its stage, select it, then find its page.
  const openReq = useCallback((id: string) => {
    const r = rowsRef.current.find((x) => x.id === id);
    if (!r) return false;
    const k = (Object.keys(STG) as (keyof typeof STG)[]).find((s) => STG[s].includes(r.status)) ?? "req";
    setQ(""); setCentre(""); setMonth(""); setOlder(0); setFp([]); setFt("");
    setTab(k); setSel(r.id); setPend(r.id);
    return true;
  }, []);
  useEffect(() => {
    if (!openId || !rows.length || handled.current === openId) return;
    if (openReq(openId)) handled.current = openId;
  }, [openId, rows, openReq]);
  // A notification clicked while this page is already open.
  useEffect(() => {
    const h = (e: Event) => { const id = (e as CustomEvent<string>).detail; if (id) { handled.current = id; openReq(id); } };
    window.addEventListener("sch:open", h);
    return () => window.removeEventListener("sch:open", h);
  }, [openReq]);

  // Phone Filters sheet: Escape closes it, and the page behind does not scroll while it is open.
  useEffect(() => {
    if (!mfo) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setMfo(false); };
    document.addEventListener("keydown", k);
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", k); document.body.style.overflow = prev; };
  }, [mfo]);

  // The close-the-picker click, as in the sheets app.
  useEffect(() => {
    if (!ft) return;
    const h = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest?.(".ftool")) setFt(""); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setFt(""); };
    document.addEventListener("click", h, true); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("click", h, true); document.removeEventListener("keydown", k); };
  }, [ft]);

  const todayK = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  // A centre coordinator sees only upcoming programs.
  const live = useMemo(() => rows.filter((r) => r.status !== "Archived" && (staff || (r.end_date ?? r.start_date ?? todayK) >= todayK)), [rows, staff, todayK]);
  // Web updated lists programs from the last 14 days on. Older ones show when "Show past programs" is chosen.
  const recentCut = isoAddDays(todayK, -14);
  const inStage = useCallback((s: Exclude<Tab, "dash">) => live.filter((r) => STG[s].includes(r.status) && (s !== "live" || !staff || showPast || (r.end_date ?? r.start_date ?? todayK) >= recentCut)), [live, staff, showPast, recentCut, todayK]);
  const counts = { req: inStage("req").length, conf: inStage("conf").length, live: inStage("live").length, cx: inStage("cx").length };

  const stages: Exclude<Tab, "dash">[] = ["req", "conf", "live", "cx"];
  const lblOf = (s: Exclude<Tab, "dash">) => (!staff && s === "conf" ? "Awaiting web update" : STL[s]);
  const tabs: [Tab, string, number][] = [["dash", admin ? "Overview" : "Dashboard", 0] as [Tab, string, number], ...stages.map((s) => [s, lblOf(s), counts[s]] as [Tab, string, number])];
  const go = (t: Tab, f: Partial<{ q: string; centre: string; month: string; older: number; fp: string[]; nofull: boolean }> = {}) => {
    setTab(t); setNofull(!!f.nofull); setQ(f.q ?? ""); setCentre(f.centre ?? ""); setMonth(f.month ?? ""); setOlder(f.older ?? 0); setFp(f.fp ?? []); setFt(""); setPage(0); setSel("");
    if (typeof window !== "undefined") window.scrollTo(0, 0);
  };

  const stage = tab === "dash" ? null : tab;
  const base = stage ? inStage(stage) : [];
  const names = useMemo(() => Array.from(new Set(live.map((r) => baseName(r.program_name)))), [live]);
  // Confirmed requests with no Ishanga there for the whole program, worked out live by the Planned read.
  const noFullIds = useMemo(() => new Set(planned?.noFull?.ids ?? []), [planned]);
  const filtered = useMemo(() => {
    if (!stage) return [];
    const needle = q.toLowerCase();
    let rs = base.filter((r) => {
      if (nofull && !noFullIds.has(r.id)) return false;
      if (fp.length && !fp.includes(baseName(r.program_name))) return false;
      if (centre && r.cities?.name !== centre) return false;
      if (month && monthOf(r) !== month) return false;
      if (older && waitDays(r) <= older) return false;
      if (!needle) return true;
      const d = (r.details ?? {}) as Record<string, unknown>;
      return [r.id, r.cities?.name, d.place, r.program_name, d.otherName, r.teachers?.name, r.language, d.sender, r.start_date ? fmt(r.start_date) : "", r.end_date ? fmt(r.end_date) : ""].join(" ").toLowerCase().includes(needle);
    });
    rs = rs.slice();
    // Each choice sorts on its own field, with the raised time as the tie-break so the order never jumps.
    const tm = (v: string | null | undefined) => { const t = v ? new Date(v).getTime() : NaN; return Number.isNaN(t) ? null : t; };
    const raised = (r: Row) => tm(r.created_at) ?? 0;
    const changed = (r: Row) => tm(r.updated_at) ?? raised(r);
    if (sortBy === "date") rs.sort((a, b) => { const x = tm(a.start_date), y = tm(b.start_date); if (x === null && y === null) return raised(b) - raised(a); if (x === null) return 1; if (y === null) return -1; return x - y || raised(b) - raised(a); });
    else if (sortBy === "chg") rs.sort((a, b) => changed(b) - changed(a) || raised(b) - raised(a));
    else rs.sort((a, b) => raised(b) - raised(a));
    return rs;
  }, [base, stage, q, fp, centre, month, older, sortBy, nofull, noFullIds]);

  const per = wide ? 8 : 20;
  const pages = Math.max(1, Math.ceil(filtered.length / per));
  const pg = Math.min(page, pages - 1);
  const shown = filtered.slice(pg * per, pg * per + per);
  selRef.current = sel;
  const selRow = shown.find((r) => r.id === sel) ?? null;
  const anyF = !!(q || fp.length || centre || month || older || nofull);
  useEffect(() => {
    if (!pend) return;
    const i = filtered.findIndex((x) => x.id === pend);
    if (i >= 0) setPage(Math.floor(i / per));
    setPend("");
  }, [pend, filtered, per]);

  // The wide layout is switched on the page root, as the sheets app does on the body.
  useEffect(() => {
    const el = document.querySelector(".sch");
    const on = wide && tab !== "dash" && shown.length > 0;
    el?.classList.toggle("mdp", on);
    return () => el?.classList.remove("mdp");
  }, [wide, tab, shown.length]);

  const centres = useMemo(() => Array.from(new Set(base.map((r) => r.cities?.name).filter(Boolean) as string[])).sort((a, b) => Number(isKw(a)) - Number(isKw(b)) || a.localeCompare(b)), [base]);
  const centreOpts = centres.some(isKw) ? (
    <>
      <optgroup label="Centres">{centres.filter((c) => !isKw(c)).map((c) => <option key={c}>{c}</option>)}</optgroup>
      <optgroup label={KW}>{centres.filter(isKw).map((c) => <option key={c}>{c}</option>)}</optgroup>
    </>
  ) : centres.map((c) => <option key={c}>{c}</option>);
  const hint: Record<string, string> = {
    req: `${base.filter((r) => !r.teacher_id).length} to assign and confirm, ${base.filter((r) => r.teacher_id).length} to confirm. Oldest request first. Choosing the person and pressing Confirm is one step.`,
    conf: "Confirmed by the scheduler, waiting for the web update person. Ashram programs show Submitted for web update once entered in the portal, and stay here until marked web updated. Soonest program first.",
    live: "Live on the website. Soonest program first.",
    cx: "Cancelled programs, with the reason. They stay here; if a program happens later, the centre coordinator raises a new request.",
  };

  const tabBar = (
    <div className="inr" role="tablist">
      {tabs.map(([k, label, n]) => (
        <button key={k} className={`tb${tab === k ? " on" : ""}`} role="tab" aria-selected={tab === k} onClick={() => go(k)}>
          <Ic n={TABI[k]} />{label}{n ? <i>{n}</i> : null}
        </button>
      ))}
    </div>
  );

  // ---- Overview ----
  const dash = () => {
    const R = inStage("req"), C = inStage("conf"), L = inStage("live"), X = inStage("cx");
    const toAssign = R.filter((r) => !r.teacher_id).length;
    const P = planned?.total ?? 0;
    const total = R.length + C.length + L.length + P;
    const pct = (n: number) => (total ? (n / total) * 100 : 0);
    const stat = (n: number, t: string, sub: string, k: Exclude<Tab, "dash">, c: string) => (
      <button className={`ovs ${c}${n ? "" : " zero"}`} onClick={() => go(k)}><span className="ovn">{n}</span><span className="ovl">{t}</span><span className="ovsb">{sub}</span></button>
    );
    // Needs action: one row per request, in the order a person should deal with them.
    type Ai = { r: Row; k: "venue" | "contact" | "cx" | "soon" | "wait" | "unas"; tag: string; line: string; holder: string; pend?: string[] };
    const dTo = (r: Row) => (r.start_date ? Math.round((Date.parse(r.start_date) - Date.parse(todayK)) / 864e5) : null);
    const passed = (r: Row) => (r.end_date ?? r.start_date ?? todayK) < todayK;
    const TEAM: Record<string, string> = { web: "Web update", creative: "Creative", comm: "Communication" };
    const ai: Ai[] = [];
    if (admin) {
      live.forEach((r) => {
        if (r.status === "Archived" || passed(r)) return;
        const d = (r.details ?? {}) as Record<string, unknown>;
        const city = r.cities?.name ?? "";
        const n = dTo(r);
        const vc = venueChangeOf(r);
        if (vc) {
          const pend = (vc.needs ?? []).filter((t) => !vc.acks?.[t] && (t !== "web" || r.status === "Web updated")).map((t) => TEAM[t] ?? t);
          if (pend.length || !(vc.needs ?? []).length) { ai.push({ r, k: "venue", tag: "Venue changed", line: `${city} centre changed the venue · ${shortWhen(vc.at.slice(0, 10))}`, holder: pend.join(", ") || "Web update", pend }); return; }
        }
        const ccg = contactChangeOf(r);
        if (ccg) {
          const pend = (ccg.needs ?? []).filter((t) => !ccg.acks?.[t] && (t !== "web" || r.status === "Web updated")).map((t) => TEAM[t] ?? t);
          if (pend.length) { ai.push({ r, k: "contact", tag: "Contact changed", line: `${city} · ${ccg.from1 || "none"} to ${ccg.to1} · ${shortWhen(ccg.at.slice(0, 10))}`, holder: pend.join(", "), pend }); return; }
        }
        if (r.status === "Cancelled") {
          if (waitDays(r) <= 7) ai.push({ r, k: "cx", tag: "Cancelled", line: `Cancelled ${waitDays(r) <= 0 ? "today" : waitDays(r) === 1 ? "yesterday" : `${waitDays(r)} days ago`}${d.cxReason ? ` · "${String(d.cxReason)}"` : ""}`, holder: "Scheduling" });
          return;
        }
        const open = r.status === "Submitted" || r.status === "Awaiting Web Update";
        const holder = r.status === "Awaiting Web Update" ? "Web update" : "Program Scheduling";
        if (open && n !== null && n <= 7) { ai.push({ r, k: "soon", tag: n <= 0 ? "Starts today" : `Starts in ${n} day${n === 1 ? "" : "s"}`, line: `${d.sender ? `Sent by ${String(d.sender)} · ` : ""}not web updated yet`, holder }); return; }
        if (open && waitDays(r) > 3) { ai.push({ r, k: "wait", tag: `${waitDays(r)} days`, line: `${d.sender ? `Sent by ${String(d.sender)} · ` : ""}${shortWhen(r.start_date)}`, holder }); return; }
        // Only where the program's Assignment is Required. Hatha and optional programs never need one.
        if (open && !r.teacher_id && n !== null && n <= 14 && assign[r.program_name] === "Required" && !/hatha/i.test(baseName(r.program_name))) ai.push({ r, k: "unas", tag: "Unassigned", line: `Starts in ${n <= 0 ? 0 : n} days · no Ishanga assigned`, holder: "Program Scheduling" });
      });
    }
    const ORD = ["venue", "contact", "cx", "soon", "wait", "unas"];
    ai.sort((a, b) => ORD.indexOf(a.k) - ORD.indexOf(b.k) || (a.r.start_date ?? "9").localeCompare(b.r.start_date ?? "9"));
    const aiN = (k: string) => ai.filter((x) => k === "all" || x.k === k).length;
    const aiShown = ai.filter((x) => adf === "all" || x.k === adf);
    const SEP = ["Inner Engineering", "Hatha Yoga", "Monthly Satsang", "Ashram Visit"];
    const pl = planned;
    const plOf = (ns: string[]) => (pl ? ns.reduce((a, n) => a + (pl.byProgram[n] ?? 0), 0) : 0);
    const toCal = (ns: string[]) => nav.push(`/scheduling/ishangas?show=norequest${ns.map((n) => `&prog=${encodeURIComponent(n)}`).join("")}`);
    // Programs planned on the Ishanga Calendar but with no requests yet still get their row.
    const progs = Array.from(new Set([...names, ...Object.keys(pl?.byProgram ?? {})]));
    const inP = (ns: string[], s: Exclude<Tab, "dash">) => inStage(s).filter((r) => ns.includes(baseName(r.program_name))).length;
    const prow: React.ReactNode[] = [];
    const prog = (ns: string[], label: React.ReactNode, cls: string, key: string, name: string) => {
      const c = stages.map((s) => inP(ns, s));
      const pn = plOf(ns);
      const t = c.reduce((a, b) => a + b, 0) + pn;
      prow.push(
        <div key={key} className="ovp">
          <span className="ovpn"><i className={`ovdot ${cls}`} />{label}</span>
          <span className="ovbar">
            {pn > 0 && <button type="button" className="ovseg s0" style={{ width: `${(pn / t) * 100}%` }} title={`${name}: ${pn} planned, no request yet`} aria-label={`${name}: ${pn} planned, no request yet`} onClick={() => toCal(ns)}>{pn / t >= 0.1 ? <span className="ovsn">{pn}</span> : null}</button>}
            {stages.map((s, i) => c[i] > 0 && <button key={s} className={`ovseg s${i + 1}`} style={{ width: `${(c[i] / t) * 100}%` }} title={`${STL[s]}: ${c[i]}`} aria-label={`${STL[s]}: ${c[i]}`} onClick={() => go(s, { fp: ns })}>{c[i] / t >= 0.1 ? <span className="ovsn">{c[i]}</span> : null}</button>)}
          </span>
          <b className="ovt">{t}</b>
        </div>
      );
    };
    const CLS: Record<string, string> = { "Inner Engineering": "IE", "Hatha Yoga": "HY", "Monthly Satsang": "SA", "Ashram Visit": "AV" };
    SEP.forEach((p) => { if (progs.includes(p)) prog([p], p, CLS[p], p, p); });
    PGROUPS.forEach((g, gi) => {
      const ns = progs.filter((p) => pgOf(p) === gi && !SEP.includes(p));
      if (!ns.length) return;
      const gl = gi === 0 ? "Other regular programs" : gi === 5 ? "Other programs" : g;
      prog(ns, <span className="gx2">{gl}<span className="gn">{ns.length} program{ns.length === 1 ? "" : "s"}</span></span>, "GP", g, gl);
    });
    const hour = new Date(Date.now() + 19800000).getUTCHours();
    const first = (me?.full_name ?? "").split(" ")[0];
    const lg = (c: string, t: string) => <span className="ovlg"><i className={`ovdot ${c}`} />{t}</span>;
    return (
      <>
        <div className="pghd"><h1>{admin ? "Overview" : `Good ${hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"}${first ? `, ${first}` : ""}`}</h1>
          <div className="sub">{admin ? "Everything that is moving and who is holding it. " : ""}Select any number to see that list.</div></div>
        <div className="card ovc">
          <div className="cardh"><h2>Pipeline</h2><span className="sub">{R.length ? `${toAssign} to assign and confirm · ${R.length - toAssign} to confirm` : "Nothing waiting for Scheduling"}</span></div>
          <div className={`ovst${planned ? " five" : ""}`}>
            {planned && <button type="button" className={`ovs s0${P ? "" : " zero"}`} aria-label={`${P} planned, no request yet`} onClick={() => nav.push("/scheduling/ishangas?show=norequest&type=All")}><span className="ovn">{P}</span><span className="ovl">Planned</span><span className="ovsb">no request yet</span></button>}
            {stat(R.length, "New requests", "waiting for Scheduling", "req", "s1")}
            {stat(C.length, "Awaiting web update", "confirmed by Scheduling", "conf", "s2")}
            {stat(L.length, "Web updated", "live on the website", "live", "s3")}
            {stat(X.length, "Cancelled", "reason kept with each", "cx", "s4")}
          </div>
          {total > 0 && <div className="ovseg3" role="img" aria-label={`${planned ? `${P} planned, no request yet, ` : ""}${R.length} new, ${C.length} awaiting web update, ${L.length} web updated`}>
            {P > 0 && <i className="s0" style={{ width: `${pct(P)}%` }} />}<i className="s1" style={{ width: `${pct(R.length)}%` }} /><i className="s2" style={{ width: `${pct(C.length)}%` }} /><i className="s3" style={{ width: `${pct(L.length)}%` }} />
          </div>}
          <div className="ovleg">{planned && P > 0 ? lg("s0", "Planned, no request yet") : null}{lg("s1", "New requests")}{lg("s2", "Awaiting web update")}{lg("s3", "Web updated")}</div>
          {planned?.next && (() => { const n = planned.next; return (
            <div className="ovnext">Next plan with no request: {[n.program, n.teacher, n.start === n.end ? shortWhen(n.start) : `${shortWhen(n.start)} to ${shortWhen(n.end)}`, n.place].filter(Boolean).join(" · ")} · <Link href={`/scheduling/ishangas?date=${n.start}&to=${n.end}&teacher=${n.teacher_id}`}>View in Ishanga Calendar</Link></div>
          ); })()}
          {(planned?.noFull?.n ?? 0) > 0 && (() => {
            // Open the stage that holds most of them, with only those requests listed.
            const ids = noFullIds, inC = C.filter((x) => ids.has(x.id)).length, inL = L.filter((x) => ids.has(x.id)).length, n = planned!.noFull!.n;
            return <div className="ovnext"><a href="#" onClick={(e) => { e.preventDefault(); go(inL > inC ? "live" : "conf", { nofull: true }); }}>{n} {n === 1 ? "request has" : "requests have"} no Ishanga for the whole program</a></div>;
          })()}
        </div>
        <div className={`ovrow${admin && ai.length > 0 ? "" : " one"}`}>
        <div className="card ovc"><div className="cardh"><h2>Programs</h2><span className="sub">Requests by stage. Select a colour to open those requests.</span></div>
          {prow.length ? <>{prow}<div className="ovleg ovleg2">{planned && planned.total > 0 ? lg("s0", "Planned, no request yet") : null}{lg("s1", "New")}{lg("s2", "Awaiting web update")}{lg("s3", "Web updated")}{lg("s4", "Cancelled")}</div></> : <div className="sub">No requests yet.</div>}
        </div>
        {admin && ai.length > 0 && (
          <div className="card ovc"><div className="cardh"><h2>Needs action</h2><span className="sub">Select one to open it</span></div>
            <div className="ovf">
              {([["all", "All"], ["venue", "Venue changed"], ["contact", "Contact changed"], ["cx", "Cancelled"], ["soon", "Starting soon"], ["wait", "Waiting"], ["unas", "Unassigned"]] as [string, string][]).filter(([k]) => k === "all" || aiN(k) > 0).map(([k, l]) => (
                <button key={k} type="button" className={`ovfc${adf === k ? " on" : ""}`} aria-pressed={adf === k} onClick={() => setAdf(k)}>{l} {aiN(k)}</button>
              ))}
            </div>
            {aiShown.slice(0, 8).map((x) => (
              <button key={x.r.id} className={`ova k-${x.k}`} onClick={() => go(x.r.status === "Cancelled" ? "cx" : x.r.status === "Awaiting Web Update" ? "conf" : x.r.status === "Web updated" ? "live" : "req", { q: x.r.id })}>
                <span className="ovat"><b>{progTitle(baseName(x.r.program_name), x.r as never)} · {centreLabel(x.r)}</b><small>{x.line}</small>
                  {x.pend && x.pend.length > 0 && <span className="ovpl">{x.pend.map((t) => <em key={t}>{t} pending</em>)}</span>}</span>
                <span className="ovh">{x.holder}</span>
                <span className={`ovtg t-${x.k}`}>{x.tag}</span>
              </button>
            ))}
            {aiShown.length > 8 && <div className="sub">and {aiShown.length - 8} more.</div>}
          </div>
        )}
        </div>
        {admin && (
          <div className="card ovc"><div className="cardh"><h2>Recent activity</h2><span className="sub">Who did what</span></div>
            {acts.map((a) => (
              <div className="ovtl" key={a.id}>
                <span className="ovav" aria-hidden="true">{(a.by_name || plainName(a.by_email)).charAt(0).toUpperCase()}</span>
                <span><b>{a.by_name || plainName(a.by_email)}</b> {a.action}<small>{ago(a.at)}</small></span>
              </div>
            ))}
            {!acts.length && <div className="sub">Nothing yet. Confirming, cancelling and web updating will show here.</div>}
          </div>
        )}
      </>
    );
  };

  // ---- A stage list ----
  const stageView = (s: Exclude<Tab, "dash">) => {
    const items = names;
    const chips = PGROUPS.map((g, i) => {
      const ns = items.filter((n) => pgOf(n) === i);
      if (!ns.length) return null;
      const on = ns.filter((n) => fp.includes(n)).length;
      return <button key={g} className={`fch${ft === g ? " act" : ""}${on ? " on" : ""}`} onClick={() => { setFt(ft === g ? "" : g); setPage(0); }}>{g}{on ? <span className="fcn">{on}</span> : null}</button>;
    });
    const gi = PGROUPS.indexOf(ft);
    const grp = ft && gi >= 0 ? items.filter((n) => pgOf(n) === gi) : [];
    const allOn = grp.length > 0 && grp.every((n) => fp.includes(n));
    const togFp = (n: string) => { setFp(fp.includes(n) ? fp.filter((x) => x !== n) : [...fp, n]); setPage(0); };
    return (
      <>
        <div className="pghd pgrow"><div className="pgt"><h1>{lblOf(s)}</h1>
          <div className="sub">{!staff && s === "req" ? "View only. Scheduling assigns and confirms these." : !staff && s === "conf" ? "Scheduling has confirmed these. The web update is next, then they go live on the website." : hint[s]}</div></div>
          <label className="fsel fsort"><span>Sort by</span>
              <select aria-label="Sort by" value={sortBy} onChange={(e) => { setSortBy(e.target.value === "date" ? "date" : e.target.value === "chg" ? "chg" : "new"); setPage(0); setSel(""); }}>
                <option value="new">Newest request</option>
                <option value="chg">Recently changed</option>
                <option value="date">Program date</option>
              </select></label>
        </div>
        <div className="msum">{`${filtered.length} ${filtered.length === 1 ? "request" : "requests"} · ${sortBy === "date" ? "By program date" : sortBy === "chg" ? "Recently changed" : "Newest first"}`}</div>
        {staff && stage === "live" ? <div className="pastnote">{showPast ? "Showing all web updated programs." : "Showing programs from the last 14 days on."} <button type="button" className="pastbtn" onClick={() => setShowPast(!showPast)}>{showPast ? "Hide past programs" : "Show past programs"}</button></div> : null}
        <div className="ftool">
          <div className="fbar fb2">
            <div className="fbg">
              <div className="fsrch"><Ic n="search" /><input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder={narrow ? "Search" : "Search centre or program"} aria-label="Search" /></div>
              <button type="button" className="mfb" onClick={() => setMfo(true)} aria-haspopup="dialog"><Ic n="filter" />Filters{(centre ? 1 : 0) + fp.length > 0 && <span className="fcn">{(centre ? 1 : 0) + fp.length}</span>}</button>
              <label className="fsel"><span>Centre</span>
                <select aria-label="Centre" value={centre} onChange={(e) => { setCentre(e.target.value); setPage(0); }}>
                  <option value="">All</option>
                  {centreOpts}
                </select></label>
              <span className="fchs">{chips}</span>
            </div>
          </div>
          <div className="fx">
            {grp.length > 0 && (
              <div className="fxr fxs"><span className="fxsl">Pick from {ft}</span>
                <button className={`fsb${allOn ? " on" : ""}`} onClick={() => { setFp(allOn ? fp.filter((n) => !grp.includes(n)) : [...fp, ...grp.filter((n) => !fp.includes(n))]); setPage(0); }}>All {ft.toLowerCase()}</button>
                {grp.map((n) => <button key={n} className={`fsb${fp.includes(n) ? " on" : ""}`} onClick={() => togFp(n)}>{n}</button>)}
              </div>
            )}
          </div>
          {mfo && (
            <div className="mfs" role="dialog" aria-label="Filters">
              <div className="mfsb" onClick={() => setMfo(false)} />
              <div className="mfsp">
                <div className="mfsh"><b>Filters</b><button type="button" className="mfsx" onClick={() => setMfo(false)} aria-label="Close">&times;</button></div>
                <label className="mfl"><span>Centre</span>
                  <select aria-label="Centre" value={centre} onChange={(e) => { setCentre(e.target.value); setPage(0); }}>
                    <option value="">All centres</option>
                    {centreOpts}
                  </select></label>
                <label className="mfl"><span>Sort by</span>
                  <select aria-label="Sort by" value={sortBy} onChange={(e) => { setSortBy(e.target.value === "date" ? "date" : e.target.value === "chg" ? "chg" : "new"); setPage(0); setSel(""); }}>
                    <option value="new">Newest request</option>
                    <option value="chg">Recently changed</option>
                    <option value="date">Program date</option>
                  </select></label>
                <div className="mfl"><span>Type</span><span className="mfc">{chips}</span></div>
                {grp.length > 0 && (
                  <div className="mfl"><span>Pick from {ft}</span>
                    <span className="mfc">
                      <button className={`fsb${allOn ? " on" : ""}`} onClick={() => { setFp(allOn ? fp.filter((n) => !grp.includes(n)) : [...fp, ...grp.filter((n) => !fp.includes(n))]); setPage(0); }}>All {ft.toLowerCase()}</button>
                      {grp.map((n) => <button key={n} className={`fsb${fp.includes(n) ? " on" : ""}`} onClick={() => togFp(n)}>{n}</button>)}
                    </span>
                  </div>
                )}
                <div className="mfsf">
                  <button type="button" className="o" onClick={() => { go(s); setMfo(false); }}>Clear all</button>
                  <button type="button" className="mfdn" onClick={() => setMfo(false)}>Show {filtered.length} {filtered.length === 1 ? "request" : "requests"}</button>
                </div>
              </div>
            </div>
          )}
        </div>
        {error && <div className="card"><div className="why"><div>{error}</div></div></div>}
        <div className="card rql">
          {anyF && <div className="cardh">
            <span className="appl">
              {month && <button className="fch on" onClick={() => setMonth("")}>{monthLbl(month)} &times;</button>}
              {centre && <button className="fch on mctr" onClick={() => setCentre("")}>{centre} &times;</button>}
              {fp.map((n) => <button key={n} className="fch on" onClick={() => togFp(n)}>{n} &times;</button>)}
              {nofull && <button className="fch on" onClick={() => setNofull(false)}>No Ishanga for the whole program &times;</button>}
            </span>
            <a className="lk" href="#" onClick={(e) => { e.preventDefault(); go(s); }}>Clear filters</a>
          </div>}
          <div className="rqpg pgtop">
            <span className="sub">{filtered.length ? `Showing ${pg * per + 1} to ${Math.min(filtered.length, pg * per + per)} of ${filtered.length} ${filtered.length === 1 ? "request" : "requests"}${anyF ? " matching your filters" : ""}` : "No requests" + (anyF ? " match your filters" : "")}</span>
            <div className="acts pg">
              <button className="o" disabled={pg <= 0} onClick={() => setPage(pg - 1)}>Previous</button>
              <button className="o" disabled={pg >= pages - 1} onClick={() => setPage(pg + 1)}>Next</button>
            </div>
          </div>
          <div className="rqlist nst">
            {shown.map((r, i) => (
              <Fragment key={r.id}>
                {sortBy === "date" && (i === 0 || monthOf(r) !== monthOf(shown[i - 1])) && <div className="mh">{r.start_date ? monthLbl(monthOf(r)) : "Date to be decided"}</div>}
                <RowCard r={r} staff={staff} fees={fees} aud={aud} ipub={ipub} ps={psi} fs={fsOf(r)} noFull={noFullIds.has(r.id)} sel={sel === r.id} open={sel === r.id} onPick={() => pickRow(r.id)}>
                  {!wide && sel === r.id && <RequestPanel r={r} onChanged={load} />}
                </RowCard>
              </Fragment>
            ))}
            {!shown.length && <div className="card"><div className="sub">{loading ? "Loading…" : s === "req" && !anyF ? "Nothing waiting. Use “New request” to raise one." : "Nothing here."}</div></div>}
          </div>
          {filtered.length > per && (
            <div className="rqpg pgbot">
              <span className="sub">{`${pg * per + 1} to ${Math.min(filtered.length, pg * per + per)} of ${filtered.length}`}</span>
              <div className="acts pg">
                <button className="o" disabled={pg <= 0} onClick={() => { setPage(pg - 1); window.scrollTo({ top: 0 }); }}>Previous</button>
                <button className="o" disabled={pg >= pages - 1} onClick={() => { setPage(pg + 1); window.scrollTo({ top: 0 }); }}>Next</button>
              </div>
            </div>
          )}
          {wide && shown.length > 0 && (
            <div id="dtl" className={selRow ? "" : "empty"}>
              {selRow ? <RequestPanel r={selRow} onChanged={load} /> : <div className="ph">Select a request to see its details here.</div>}
            </div>
          )}
          
        </div>
        {s === "req" && staff && <div className="acts"><Link href="/scheduling/new" className="o" style={{ display: "inline-flex", alignItems: "center", minHeight: 38, padding: "0 14px", borderRadius: 10, border: "1.5px solid var(--ac)", color: "var(--ac)", fontWeight: 600, textDecoration: "none" }}>New request</Link></div>}
      </>
    );
  };

  const stageOf = (r: Row) => (Object.keys(STG) as (keyof typeof STG)[]).find((x) => STG[x].includes(r.status)) ?? "req";
  const reqDash = () => {
    const isCc = (r: Row) => (r.details as { kind?: string } | null)?.kind === "custom";
    const next = live.filter((r) => !isCc(r) && r.status !== "Cancelled" && r.status !== "Postponed").slice(0, 6);
    const ccs = rows.filter((r) => isCc(r) && r.status !== "Archived");
    const ccState = (r: Row) => {
      const d = (r.details ?? {}) as { creativeName?: string };
      if (r.status === "Cancelled") return "Cancelled";
      if (r.creative_state === "Shared") return d.creativeName ? `Delivered to ${d.creativeName}` : "Delivered";
      return r.creative_state ? "With the creative team" : "Requested";
    };
    const tl = (n: number, t: string, sub: string, to: Exclude<Tab, "dash">) => (
      <button key={t} className={`kpi cl${n ? "" : " zero"}`} onClick={() => go(to)}><Ic n={TABI[to]} /><b>{n}</b><span className="t">{t}</span><span className="sb">{sub}</span></button>
    );
    return (
      <>
        <div className="pghd"><h1>Your programs</h1>
          <div className="sub">The upcoming programs raised from your centre, and where each one stands. Scheduling assigns and confirms them. Select a number to see that list.</div></div>
        <div className="kpis">
          {tl(counts.req, "requests", "waiting for Scheduling", "req")}
          {tl(counts.conf, "awaiting web update", "confirmed by Scheduling", "conf")}
          {tl(counts.live, "web updated", "live on the website", "live")}
          {tl(counts.cx, "cancelled", "reason kept with each", "cx")}
        </div>
        {ccs.length > 0 && (
          <div className="card rql" style={{ marginTop: 14 }}>
            <div className="cardh"><h2>Custom creatives</h2></div>
            <div className="rqlist">
              {ccs.map((r) => {
                const d = (r.details ?? {}) as { items?: string[]; item?: string };
                const its = Array.isArray(d.items) ? d.items.join(", ") : d.item ?? "Custom creative";
                return (
                  <div key={r.id} className="ln" style={{ justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                    <div><b>{its}</b><div className="sub">{progTitle(r.program_name, r as never)} · {r.cities?.name ?? ""}{r.start_date ? ` · ${fmt(r.start_date)}` : ""}</div></div>
                    <span className="sub">{ccState(r)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <div className="card rql" style={{ marginTop: 14 }}>
          <div className="cardh"><h2>Coming up next</h2></div>
          <div className="rqlist">
            {next.map((r) => <RowCard key={r.id} r={r} staff={false} fees={fees} sel={false} open={false} onPick={() => { go(stageOf(r)); setSel(r.id); }} />)}
            {!next.length && <div className="sub">{loading ? "Loading…" : "No upcoming programs yet. Use “New request” to raise one."}</div>}
          </div>
        </div>
      </>
    );
  };

  return (
    <>
      {slot && createPortal(tabBar, slot)}
      {(loading && !rows.length) || (staff && tab !== "dash" && !full) ? <p className="sub">Loading…</p> : tab === "dash" ? (staff ? dash() : reqDash()) : stageView(tab)}
    </>
  );
}
