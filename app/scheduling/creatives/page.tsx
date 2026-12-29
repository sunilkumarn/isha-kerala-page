"use client";

import Link from "next/link";
import { Who } from "../whoName";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Pager from "../Pager";
import { supabase } from "@/lib/supabase";
import { loadOnline } from "@/lib/onlinePrograms";
import { dateLabel, creativeReworking, liveCreativeLinks, cancelNoticeOf, centreLabel, creativeCentre, creativeChip, isoAddDays, markOnline, reqChip, venueChangeOf, type RequestRow } from "@/lib/scheduling";
import { useMe } from "../MeContext";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useNavBadges } from "../NavBadges";
import { Ic } from "../Icons";
import { DetailBack, useDetailScreen } from "../useDetailScreen";
import { HeadTop } from "../headBits";
import RequestPanel, { baseName } from "../RequestPanel";

type Link = { name: string; url: string; by?: string; added?: string };
type Change = { by: string; note: string; at: string; done: boolean; after_delivery?: boolean; delivered_at?: string | null; previous_links?: Link[] };
type Row = {
  id: string; city_id: string; venue_id: string | null; venues: { name: string; address: string | null; pincode?: string | null; google_maps_url?: string | null; name_ml: string | null; address_ml: string | null; ml_source: string | null } | null; program_name: string; status: string; start_date: string | null; end_date: string | null; language: string | null;
  details: Record<string, unknown> | null; created_at: string;
  creative_state: "Assigned" | "Review" | "Ready" | "Shared" | null; creative_assignee: string | null; creative_assignee_email: string | null; creative_links: Link[] | null;
  creative_changes: Change[] | null; creative_requested_at: string | null; creative_delivered_at: string | null; cities: { name: string } | null;
};
type Key = "make" | "assigned" | "review" | "ready" | "cx";
type View = "dash" | "list";

const KEYS: Key[] = ["make", "assigned", "review", "ready", "cx"];
const LABEL: Record<Key, string> = { make: "To make", assigned: "Assigned", review: "Under review", ready: "Approved", cx: "Cancelled" };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const COMM = ["Inner Engineering", "Monthly Satsang"];
const PK: Record<string, string> = {
  "Inner Engineering": "IE", "Monthly Satsang": "SA", "Isha Sangamam": "SA", "Guru Pooja": "GP", "Hatha Yoga": "HY", "Free Yoga": "FY", "Ashram Visit": "AV",
  "Samyama Satsang": "SA", "Bhairavi Sadhana": "SA", "Shivanga Sadhana": "SA", "Guru Purnima": "SA", "Enlightenment Day": "SA", "Sadhguru Satsang": "SA",
  "Free Inner Engineering Intro": "FY", "Temple offerings": "AV", "Temple visit": "AV", "Maha Shivaratri at Isha": "AV", Other: "FY",
};

// The same program groups as the Requests page, so the filter reads the same on both.
const PGROUPS = ["Programs", "Annual offerings", "Live streaming", "Free offerings", "Visits", "Other"];
const PGTYPE: Record<string, number> = {
  "Inner Engineering": 0, "Monthly Satsang": 0, "Guru Pooja": 0, "Hatha Yoga": 0,
  "Isha Sangamam": 3, "Samyama Satsang": 3, "Bhairavi Sadhana": 1, "Shivanga Sadhana": 1,
  "Guru Purnima": 2, "Enlightenment Day": 2, "Sadhguru Satsang": 2,
  "Free Yoga": 3, "Free Inner Engineering Intro": 3, "Temple offerings": 3, "Practice Correction Session": 3,
  "Ashram Visit": 4, "Temple visit": 4, "Maha Shivaratri at Isha": 4,
};
type Sort = "date" | "new";
const monthLbl = (ym: string) => { const [y, m] = ym.split("-").map(Number); return `${MON[m - 1]} ${y}`; };
const s = (v: unknown) => (v == null ? "" : String(v).trim());
const ymd = (d: string) => d.split("-").map(Number);
const wd = (d: string) => { const [y, m, dd] = ymd(d); return DAY[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]; };
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const isCustom = (r: Row) => r.status === "Central" && r.details?.kind === "custom";
const kindOf = (r: Row): "prog" | "custom" | "central" => (isCustom(r) ? "custom" : r.status === "Central" ? "central" : "prog");
const gone = (r: Row) => r.status === "Cancelled" || r.status === "Postponed";

function keyOf(r: Row): Key {
  if (gone(r)) return "cx";
  return r.creative_state === "Shared" || r.creative_state === "Ready" ? "ready" : r.creative_state === "Review" ? "review" : r.creative_state === "Assigned" ? "assigned" : "make";
}
function sinceText(r: Row) {
  if (gone(r)) return "";
  const t0 = new Date(r.creative_requested_at ?? r.created_at).getTime();
  if (Number.isNaN(t0)) return "";
  const days = (ms: number) => { const n = Math.max(0, Math.floor(ms / 864e5)); return n < 1 ? "less than a day" : n === 1 ? "1 day" : `${n} days`; };
  if (r.creative_state === "Shared") return r.creative_delivered_at ? `Delivered in ${days(new Date(r.creative_delivered_at).getTime() - t0)}` : "";
  const n = Math.floor((Date.now() - t0) / 864e5);
  return `Requested ${n < 1 ? "today" : n === 1 ? "1 day ago" : `${n} days ago`}`;
}
const openChanges = (r: Row) => (r.creative_changes ?? []).filter((x) => !x.done);

function Tile({ r }: { r: Row }) {
  const l = dateLabel(r.start_date, r.end_date);   // the one date label (lib/scheduling): one day is one date, never "3–3"
  return <div className="tile">{l.head && <b>{l.head}</b>}<div className={`d${l.cross ? " x" : ""}`}>{l.day}</div><div className="w">{l.wday || "\u00a0"}</div></div>;
}


type Cand = { id: string; online?: boolean; program_name: string; status: string; start_date: string | null; end_date: string | null; language: string | null; city_id?: string; details?: Record<string, unknown> | null; venues: { name: string; address: string | null } | null; cities?: { name: string } | null };
// For a custom creative asked from the public link: the open program requests of the same centre and program, so the creative team can tell which one it is for.
function MatchPanel({ r, canLink, onChanged }: { r: Row; canLink: boolean; onChanged: () => void }) {
  const [list, setList] = useState<Cand[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  useEffect(() => { if (!full) return; const k = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [full]);
  const forId = s(r.details?.forRequest);
  useEffect(() => {
    let live = true;
    (async () => {
      const q = supabase.from("requests").select("id, city_id, program_name, status, start_date, end_date, language, details, venues(name, address), cities(name)").eq("city_id", r.city_id).eq("program_name", r.program_name).in("status", ["Submitted", "Awaiting Web Update", "Web updated"]).order("start_date", { ascending: true }).limit(20);
      const { data } = forId ? await supabase.from("requests").select("id, city_id, venue_id, venues(name, address, pincode, google_maps_url, name_ml, address_ml, ml_source), program_name, status, start_date, end_date, language, details, created_at, creative_state, creative_assignee, creative_assignee_email, creative_links, creative_changes, creative_requested_at, creative_delivered_at, cities(name)").eq("id", forId) : await q;
      const on = await loadOnline();
      if (live) setList(markOnline((data as unknown as Cand[]) ?? [], on));
    })();
    return () => { live = false; };
  }, [r.city_id, r.program_name, forId]);
  const link = async (id: string) => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("link_custom_creative", { p_request: r.id, p_for: id });
    setBusy(false);
    if (error) return setErr(error.message);
    onChanged();
  };
  const when = (c: Cand) => c.start_date ? `${ymd(c.start_date)[2]} ${MON[ymd(c.start_date)[1] - 1]}${c.end_date && c.end_date !== c.start_date ? ` to ${ymd(c.end_date)[2]} ${MON[ymd(c.end_date)[1] - 1]}` : ""}` : "Date not set";
  if (list === null) return null;
  if (forId) return (
    <div className="xg"><div className="xh">Linked program request</div>
      {list.map((c) => (
        <div key={c.id} style={{ display: "grid", gap: 4 }}>
          <div><b>{c.cities?.name ?? ""} · {c.program_name}</b></div>
          <div className="sub">{when(c)}{c.language ? ` · ${c.language}` : ""} · {c.status}</div>
          {c.online ? <div className="sub">Online</div> : c.venues?.name && <div className="sub">{c.venues.name}{c.venues.address ? `, ${c.venues.address}` : ""}</div>}
          {s(c.details?.contact1) && <div className="sub">Inquiry: {s(c.details?.contact1)}{s(c.details?.contact2) ? `, ${s(c.details?.contact2)}` : ""}</div>}
          <div><button type="button" className="o sm" onClick={() => setFull(!full)}>Show the full request</button></div>
          {full && (
            <div className="slx-ov" role="dialog" aria-modal="true" aria-label="Program request" onClick={() => setFull(false)}>
              <div className="slx-dg" style={{ maxWidth: 560, width: "100%", maxHeight: "86vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
                <RequestPanel r={c as unknown as RequestRow} creative onChanged={onChanged} />
                <div className="acts"><button className="o" onClick={() => setFull(false)}>Close</button></div>
              </div>
            </div>
          )}
        </div>
      ))}</div>
  );
  return (
    <div className="xg"><div className="xh">Upcoming requests for this centre and program</div>
      {list.length === 0 ? <div className="sub">No open program request found. The asked date is {r.start_date ? when({ start_date: r.start_date, end_date: r.start_date } as Cand) : "not set"}.</div> : list.map((c) => (
        <div key={c.id} className="fi" style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
          <span>{when(c)}{c.online ? " · Online" : c.venues?.name ? ` · ${c.venues.name}` : ""}{c.language ? ` · ${c.language}` : ""}{c.start_date && c.start_date === r.start_date ? " · same date as asked" : ""}</span>
          <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {canLink && <button type="button" className="o" disabled={busy} onClick={() => link(c.id)}>Link</button>}
          </span>
        </div>
      ))}
      {err && <div className="err">{err}</div>}
    </div>
  );
}

function CreativesInner() {
  const me = useMe();
  const coord = !!me?.roles.some((r) => r === "creative_coordinator" || r === "admin");
  const vol = !coord && !!me?.roles.includes("creative_volunteer");
  const canDeliver = coord || !!me?.roles.includes("communication");
  const myEmail = (me?.email ?? "").toLowerCase();
  const canWork = (r: Row) => coord || (vol && (r.creative_assignee_email ?? "").toLowerCase() === myEmail);
  const [rows, setRows] = useState<Row[]>([]);
  const [team, setTeam] = useState<{ name: string; email: string }[]>([]);
  const [srcs, setSrcs] = useState<{ id: string; program: string; title: string; url: string; note: string | null }[]>([]);
  const [view, setView] = useState<View>("list");
  const [filter, setFilter] = useState<"all" | Key>("all");
  const [q, setQ] = useState("");
  const [kindF, setKindF] = useState<"all" | "prog" | "custom" | "central">("all");
  const [page, setPage] = useState(0);
  const [centreF, setCentreF] = useState("");
  const [fp, setFp] = useState<string[]>([]);
  const [ft, setFt] = useState("");
  const [sortBy, setSortBy] = useState<Sort>("date");
  const [ovr, setOvr] = useState<Record<string, number>>({});
  const [urlReady, setUrlReady] = useState(false);
  const [open, setOpen] = useState("");
  const closeDetail = useDetailScreen(open, setOpen);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [who, setWho] = useState("");
  const [ln, setLn] = useState({ name: "", url: "" });
  const [dtab, setDtab] = useState<"creative" | "source">("creative");
  const [chg, setChg] = useState<string | null>(null);
  const [more, setMore] = useState("");   // the creative whose "Add another creative" form is open
  const [note, setNote] = useState("");
  const [pick, setPick] = useState<string[]>([]);   // Request changes: the links of the files that need the change
  const [loading, setLoading] = useState(true);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const f = () => setWide(window.innerWidth >= 1280);
    f(); window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  const PAGE = wide ? 8 : 20;
  // The stage tabs are the menu's sub-bar (lib/navTree): the address says which one is open (?t=<stage>; none = Dashboard).
  const sp = useSearchParams();
  const tParam = sp.get("t") ?? "";   // the start of the area's sub-bar row when it has one

  const load = useCallback(async () => {
    await supabase.rpc("spawn_central_creatives");   // a repeating central creative gets this month's request the first time the page opens
    const [r, t, sf, ps, on] = await Promise.all([
      supabase.from("requests")
        .select("id, city_id, venue_id, venues(name, address, pincode, google_maps_url, name_ml, address_ml, ml_source), program_name, status, start_date, end_date, language, details, created_at, creative_state, creative_assignee, creative_assignee_email, creative_links, creative_changes, creative_requested_at, creative_delivered_at, cities(name)")
        .in("status", ["Awaiting Web Update", "Web updated", "Cancelled", "Postponed", "Central"])
        .order("start_date", { ascending: true }),
      supabase.rpc("creative_team"),
      supabase.from("creative_sources").select("id, program, title, url, note").eq("active", true).order("title").limit(500),
      supabase.from("program_setup").select("name, form_group"),   // programs added in Program setup carry their own group
      loadOnline(),
    ]);
    if (!ps.error) { const o: Record<string, number> = {}; ((ps.data ?? []) as { name: string; form_group: string | null }[]).forEach((x) => { if (x.form_group) { const i = PGROUPS.indexOf(x.form_group); o[x.name] = i >= 0 ? i : 5; } }); setOvr(o); }
    if (r.error) setErr(r.error.message);
    setRows(markOnline((r.data ?? []) as unknown as Row[], on));
    setTeam((t.data ?? []) as { name: string; email: string }[]);
    setSrcs((sf.data ?? []) as { id: string; program: string; title: string; url: string; note: string | null }[]);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const today = todayIso();
  const mine = useMemo(() => rows.filter((r) => {
    const k = keyOf(r);
    const end = r.end_date ?? r.start_date ?? today;
    if (k === "cx") return r.creative_state !== null || (r.creative_links ?? []).length > 0;
    if (k === "ready") return end >= isoAddDays(today, -30);
    if (creativeReworking(r)) return true;   // sent back after delivery: its maker still has to finish it, even when the program is over
    if (k === "review" && liveCreativeLinks(r, today).length) return true;   // another creative added once the program ended (sql/189): still to approve
    return end >= today;
  }), [rows, today]);
  const counts = useMemo(() => {
    const c: Record<Key, number> = { make: 0, assigned: 0, review: 0, ready: 0, cx: 0 };
    mine.forEach((r) => { c[keyOf(r)]++; });
    return c;
  }, [mine]);
  const live = mine.length - counts.cx;
  const people = useMemo(() => {
    const m = new Map<string, { making: number; review: number; done: number }>();
    mine.forEach((r) => {
      const k = keyOf(r);
      if (!r.creative_assignee || k === "cx") return;
      const o = m.get(r.creative_assignee) ?? { making: 0, review: 0, done: 0 };
      if (k === "review") o.review++; else if (k === "ready") o.done++; else o.making++;
      m.set(r.creative_assignee, o);
    });
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [mine]);

  // What needs the team's eye first: cancellations, venue changes, changes asked for, and programs about to start with no creative begun.
  const attn = useMemo(() => {
    const soon = isoAddDays(today, 7);
    const out: { r: Row; tag: "cx" | "venue" | "chg" | "start"; text: string }[] = [];
    mine.forEach((r) => {
      const k = keyOf(r);
      const d = (r.details ?? {}) as Record<string, unknown>;
      if (k === "cx") {
        const cc = cancelNoticeOf(r);
        if (cc && (!(cc.tell ?? []).includes("creative") || (r.end_date ?? r.start_date ?? today) < today)) return;
        out.push({ r, tag: "cx", text: s(d.cxReason) ? `The creative is stopped. Reason: ${s(d.cxReason)}` : "The creative is stopped." }); return; }
      const vc = r.status !== "Central" ? venueChangeOf(r) : null;
      if (vc && k !== "make" && !vc.acks?.creative) out.push({ r, tag: "venue", text: "Update the venue on the creative." });
      if (k === "assigned" && openChanges(r).length) out.push({ r, tag: "chg", text: `${openChanges(r).length} change${openChanges(r).length === 1 ? "" : "s"} requested` });
      if (k === "make" && r.start_date && r.start_date <= soon) out.push({ r, tag: "start", text: `Not started, begins ${r.start_date}` });
    });
    const rank = { cx: 0, venue: 1, chg: 2, start: 3 } as const;
    return out.sort((x, y) => rank[x.tag] - rank[y.tag] || (x.r.start_date ?? "").localeCompare(y.r.start_date ?? ""));
  }, [mine, today]);
  const TAG = { cx: "Cancelled", venue: "Venue changed", chg: "Changes requested", start: "Starting soon" } as const;
  const openRow = (r: Row) => { setFilter(coord ? keyOf(r) : "all"); setQ(r.program_name); setOpen(r.id); setView("list"); };

  const pgOf = useCallback((n: string) => (ovr[baseName(n)] !== undefined ? ovr[baseName(n)] : PGTYPE[baseName(n)] !== undefined ? PGTYPE[baseName(n)] : 5), [ovr]);
  // The programs and centres in this person's list, for the chips and the Centre box.
  const names = useMemo(() => Array.from(new Set(mine.map((r) => baseName(r.program_name)))).sort(), [mine]);
  const centres = useMemo(() => Array.from(new Set(mine.map((r) => r.cities?.name).filter(Boolean) as string[])).sort(), [mine]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const raised = (r: Row) => Date.parse(r.creative_requested_at ?? r.created_at) || 0;
    const out = mine.filter((r) => (filter === "all" || keyOf(r) === filter) && (kindF === "all" || kindOf(r) === kindF)
      && (!centreF || r.cities?.name === centreF) && (!fp.length || fp.includes(baseName(r.program_name)))
      && (!needle || `${centreLabel(r)} ${r.program_name} ${s(r.details?.title)}`.toLowerCase().includes(needle)));
    if (sortBy === "new") out.sort((a, b) => raised(b) - raised(a));
    else out.sort((a, b) => (a.start_date ? 0 : 1) - (b.start_date ? 0 : 1) || (a.start_date ?? "").localeCompare(b.start_date ?? "") || raised(b) - raised(a));
    return out;
  }, [mine, filter, q, kindF, centreF, fp, sortBy]);
  const kindCount = useMemo(() => { const c = { prog: 0, custom: 0, central: 0 }; mine.forEach((r) => { c[kindOf(r)]++; }); return c; }, [mine]);
  useEffect(() => { setPage(0); }, [filter, q, kindF, centreF, fp, sortBy]);
  // The filters are kept in the address, so coming back from a card or another page returns to the same list. Read once, then written without adding history.
  useEffect(() => {
    try {
      const u = new URLSearchParams(window.location.search);
      setQ(u.get("q") ?? ""); setCentreF(u.get("c") ?? ""); setFp((u.get("f") ?? "").split("|").filter(Boolean));
      setSortBy(u.get("s") === "new" ? "new" : "date");
      const k = u.get("k"); if (k === "prog" || k === "custom" || k === "central") setKindF(k);
      const t = u.get("t"); if (t && (KEYS as string[]).includes(t)) setFilter(t as Key);
    } catch { /* defaults */ }
    setUrlReady(true);
  }, []);
  useEffect(() => {
    if (!urlReady) return;
    try {
      const u = new URLSearchParams(window.location.search);
      const put = (k: string, v: string) => { if (v) u.set(k, v); else u.delete(k); };
      put("q", q); put("c", centreF); put("f", fp.join("|")); put("s", sortBy === "new" ? "new" : ""); put("k", kindF === "all" ? "" : kindF); put("t", coord && view === "dash" ? "" : filter === "all" ? (coord ? "all" : "") : filter);
      const qs = u.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
    } catch { /* the address is only a convenience */ }
  }, [urlReady, q, centreF, fp, sortBy, kindF, filter, view, coord]);
  // The wide layout is switched on the page root, as the Requests page does.
  useEffect(() => {
    const el = document.querySelector(".sch");
    const on = wide && view === "list" && list.length > 0;
    el?.classList.toggle("mdp", on);
    return () => el?.classList.remove("mdp");
  }, [wide, view, list.length]);
  const shown = list.slice(page * PAGE, page * PAGE + PAGE);

  const acting = useRef(false);   // one action at a time: a quick second click does nothing
  const act = async (id: string, action: string, extra: { text?: string; url?: string; idx?: number } = {}) => {
    if (acting.current) return false;
    acting.current = true;
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("creative_action", { p_request: id, p_action: action, p_text: extra.text ?? null, p_url: extra.url ?? null, p_idx: extra.idx ?? null });
    // Refused: usually someone else moved this creative on since the page was opened, so show where it stands now. What was typed is kept.
    if (error) { await load(); setErr(`${error.message}. The list has been refreshed.`); }
    else { setNote(""); setChg(null); setMore(""); setLn({ name: "", url: "" }); await load(); }
    acting.current = false;
    setBusy(false);
    return !error;
  };
  // A link that is typed but not added yet goes along, so "Send for review" never drops it.
  const sendForReview = async (id: string) => { if (ln.url.trim() && !(await act(id, "add_link", { text: ln.name, url: ln.url.trim() }))) return; await act(id, "review"); };
  const selRow = list.find((x) => x.id === open) ?? null;
  const detail = (r: Row) => isCustom(r) ? (
    <div className={`rq pdp ${PK[baseName(r.program_name)] ?? "IE"}`} style={{ display: "grid", gap: 10 }}>
      <div><h2 style={{ margin: 0 }}>{s(r.details?.title)}</h2>
        <div className="sub">{[r.cities?.name, `Custom creative for ${baseName(r.program_name)}`, r.start_date ? `${ymd(r.start_date)[2]} ${MON[ymd(r.start_date)[1] - 1]}` : ""].filter(Boolean).join(" · ")}</div></div>
      {r.language && <div className="ln"><Ic n="info" /><div>Language: {r.language}</div></div>}
      <div className="ln"><Ic n="person" /><div>Asked by {s(r.details?.sender) || "the centre"}{s(r.details?.senderPhone) ? `, ${s(r.details?.senderPhone)}` : ""}{r.details?.origin === "Public form" ? " · from the public request link" : ""}</div></div>
      <div className="ln"><Ic n="image" /><div>Creative contact: {s(r.details?.creativeName)}{s(r.details?.creativePhone) ? `, ${s(r.details?.creativePhone)}` : ""}</div></div>
      {s(r.details?.note) ? <div className="ln"><Ic n="info" /><div>{s(r.details?.note)}</div></div> : <div className="sub">No notes were added.</div>}
      <MatchPanel r={r} canLink={coord} onChanged={load} />
      <div className="rb xg" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}><div className="xh">Creative</div>{body(r)}</div>
    </div>
  ) : r.status === "Central" ? (
    <div className={`rq pdp ${PK[baseName(r.program_name)] ?? "IE"}`} style={{ display: "grid", gap: 10 }}>
      <div><h2 style={{ margin: 0 }}>{s(r.details?.title) || "Central creative"}</h2>
        <div className="sub">{[s(r.details?.program), r.start_date ? `${MON[ymd(r.start_date)[1] - 1]} ${ymd(r.start_date)[0]}` : ""].filter(Boolean).join(" · ")}</div></div>
      {s(r.details?.note) && <div className="ln"><Ic n="info" /><div>{s(r.details?.note)}</div></div>}
      <div className="rb xg" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}><div className="xh">Creative</div>{body(r)}</div>
    </div>
  ) : (
    <RequestPanel r={r as unknown as RequestRow} creative onChanged={load} extra={workTabs(r)} />
  );
  // The right-hand details stay short: the creative work and the source files sit in two tabs.
  const workTabs = (r: Row) => {
    if (keyOf(r) === "make") return <div className="rb xg" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>{body(r)}</div>;
    const prog = baseName(r.program_name);
    const f = srcs.filter((x) => x.program === "*" || x.program === prog || x.program === r.program_name);
    return (
      <div className="rb xg" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
        <div className="seg" role="tablist" style={{ margin: "10px 0" }}>
          <button role="tab" aria-selected={dtab === "creative"} className={dtab === "creative" ? "on" : ""} onClick={() => setDtab("creative")}>Creative</button>
          <button role="tab" aria-selected={dtab === "source"} className={dtab === "source" ? "on" : ""} onClick={() => setDtab("source")}>Source files{f.length ? ` (${f.length})` : ""}</button>
        </div>
        {dtab === "creative" ? body(r) : (
          f.length === 0
            ? <div className="sub">No source files have been added for {prog} yet.{coord ? <> Add them in <Link className="lk2" href="/scheduling/settings/source-files">Settings, Source files</Link>.</> : " Ask the creative coordinator."}</div>
            : <div className="fl">{f.map((x) => <div key={x.id} className="fi"><span className="fv"><a className="lk2" href={x.url} target="_blank" rel="noreferrer">{x.title}</a><span className="sub">{x.note || "Opens in a new tab"}</span></span></div>)}</div>
        )}
      </div>
    );
  };
  // A notification opens the request it is about (the id is handed over in this tab, so no extra address or call).
  const [want, setWant] = useState("");
  useEffect(() => {
    try { const v = sessionStorage.getItem("sch.openreq"); if (v) setWant(v); } catch { /* none waiting */ }
    const h = (e: Event) => { const v = (e as CustomEvent).detail; if (v) setWant(String(v)); };
    window.addEventListener("sch:open", h);
    return () => window.removeEventListener("sch:open", h);
  }, []);
  useEffect(() => {
    if (!want || loading) return;
    const r = rows.find((x) => x.id === want);
    if (r) openRow(r);
    try { sessionStorage.removeItem("sch.openreq"); } catch { /* nothing kept */ }
    setWant("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want, loading, rows]);
  const goList = (f: "all" | Key) => { setFilter(f); setView("list"); };

  useEffect(() => {
    if (!coord) return;
    if ((KEYS as string[]).includes(tParam)) { setFilter(tParam as Key); setView("list"); }
    else if (tParam === "all") { setFilter("all"); setView("list"); }
    else setView("dash");
  }, [coord, tParam]);
  useNavBadges(coord ? Object.fromEntries(KEYS.map((k) => [`/scheduling/creatives?t=${k}`, counts[k]])) : {});

  if (!coord && !vol && !canDeliver) return <div className="card"><p className="sub">The Creatives page is for the creative and communication teams.</p></div>;

  const withChanges = mine.filter((r) => keyOf(r) === "assigned" && openChanges(r).length).length;

  const stat = (v: number, t: string, sub: string, f: Key, cls: string) => (
    <button key={t} type="button" className={`ovs ${cls}${v ? "" : " zero"}`} onClick={() => goList(f)}><span className="ovn">{v}</span><span className="ovl">{t}</span><span className="ovsb">{sub}</span></button>
  );
  const seg = ([["make", "s1"], ["assigned", "s2"], ["review", "s3"], ["ready", "s4"]] as [Key, string][]);
  const total = seg.reduce((n, [k]) => n + counts[k], 0);
  const stripe = { cx: "#E24B4A", venue: "#EF9F27", chg: "#EF9F27", start: "var(--line)" } as const;
  const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

  const dash = (
    <>
      <div className="pghd"><h1>Dashboard</h1><div className="sub">Creatives requested, and who is making them. Select any number to see that list.</div></div>
      <div className="card ovc">
        <div className="cardh"><h2>Creative pipeline</h2><span className="sub">{live} requested</span></div>
        <div className="ovst">
          {stat(counts.make, "To make", "nobody assigned yet", "make", "s1")}
          {stat(counts.assigned, "Assigned", withChanges ? `${withChanges} with changes requested` : "being made", "assigned", "s2")}
          {stat(counts.review, "Under review", "waiting for approval", "review", "s3")}
          {stat(counts.ready, "Approved", "ready for use", "ready", "s4")}
        </div>
        {total > 0 && <div className="ovseg3">{seg.map(([k, c]) => counts[k] > 0 && <i key={k} className={c} style={{ width: `${(counts[k] / total) * 100}%` }} />)}</div>}
        {counts.cx > 0 && <div className="sub"><a className="lk" href="#" onClick={(e) => { e.preventDefault(); goList("cx"); }}>{counts.cx} cancelled</a> that you had started.</div>}
      </div>
      <div className="ovrow">
        <div className="card ovc">
          <div className="cardh"><h2>Needs attention</h2><span className="sub">{attn.length ? `${attn.length} to look at` : ""}</span></div>
          {attn.length === 0 ? <div className="sub">Nothing needs attention right now.</div> : attn.slice(0, 8).map((a, i) => {
            const sty = { boxShadow: `inset 3px 0 0 ${stripe[a.tag]}`, borderRadius: 0, paddingLeft: 12 };
            const head = <span style={{ flex: 1, minWidth: 0 }}><b>{TAG[a.tag]}</b> · {baseName(a.r.program_name)}, {creativeCentre(a.r)}<span className="sub" style={{ display: "block" }}>{a.text}</span></span>;
            return a.tag === "cx"
              ? <div key={`${a.r.id}${a.tag}${i}`} className="ova" style={{ ...sty, cursor: "default" }}>{head}</div>
              : <button key={`${a.r.id}${a.tag}${i}`} type="button" className="ova" onClick={() => openRow(a.r)} style={sty}>{head}</button>;
          })}
          {attn.length > 8 && <div className="sub" style={{ marginTop: 8 }}>And {attn.length - 8} more in the Creatives list.</div>}
        </div>
        <div className="card ovc">
          <div className="cardh"><h2>Assigned to</h2></div>
          {people.length === 0 ? <div className="sub">Nobody has been assigned yet.</div> : people.map(([n, c]) => (
            <div key={n} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: "1px solid var(--line)" }}>
              <span className="av" style={{ width: 32, height: 32, borderRadius: "50%", background: "var(--chip)", color: "var(--ac)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 12, flex: "0 0 auto" }}>{initials(n)}</span>
              <span style={{ flex: 1, minWidth: 0 }}><b>{n}</b><span className="sub" style={{ display: "block" }}>{c.making} being made · {c.review} under review · {c.done} approved</span></span>
            </div>
          ))}
          {counts.make > 0 && <div className="sub" style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid var(--line)" }}>{counts.make} program{counts.make === 1 ? "" : "s"} not assigned yet.</div>}
        </div>
      </div>
    </>
  );

  const body = (r: Row) => {
    const k = keyOf(r);
    const d = r.details ?? {};
    const prog = baseName(r.program_name);
    const links = liveCreativeLinks(r, today);
    // a creative being reworked after delivery always takes new links; the expired ones are only under the note
    const expired = isoAddDays(r.end_date ?? r.start_date ?? today, 1) < today && !links.length && !creativeReworking(r);
    const editable = canWork(r) && k === "assigned";
    // Creatives can be added at every stage (sql/189): once the first ones have gone for review, behind "Add another creative".
    const canAdd = canWork(r) && k !== "make" && k !== "cx" && !expired;
    const adding = canAdd && (editable || more === r.id);
    const canRemove = editable || (canAdd && links.length > 1 && (k === "review" || coord));
    const again = !coord && k === "ready";   // the maker's addition after approval is reviewed first
    const viaComm = !isCustom(r) && COMM.includes(prog);
    const to = viaComm ? { name: "", phone: s(d.contact1) } : { name: s(d.creativeName), phone: s(d.creativePhone) };
    const notes = (r.creative_changes ?? []).slice().reverse();
    return (
      <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
        {notes.map((c, i) => (
          <div key={i} className="chg" style={c.done ? { opacity: 0.6 } : undefined}><b>{c.done ? "Changes requested earlier" : "Changes requested"}{c.after_delivery ? " after delivery" : ""} · <Who email={c.by} /></b>{c.note}
            {/* the files the change is about (sql/189; after delivery, the previous delivered version): out of the list until they are added again */}
            {(c.previous_links ?? []).length > 0 && (
              <span className="sub chgprev">{c.after_delivery ? "Previous version" : c.done ? "Files changed" : "Files to change"}{c.delivered_at ? `, delivered ${new Date(c.delivered_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}: {(c.previous_links ?? []).map((l, j) => <Fragment key={j}>{j ? ", " : ""}<a className="lk2" href={l.url} target="_blank" rel="noreferrer">{l.name || "Creative"}</a></Fragment>)}</span>
            )}
            {!c.done && editable && (c.previous_links ?? []).filter((l) => !links.some((x) => x.url === l.url)).map((l, j) => (
              <span key={j} className="acts" style={{ marginTop: 6 }}><button type="button" className="o s" disabled={busy} title="The Drive file itself was updated, so its link is the same" onClick={() => act(r.id, "add_link", { text: l.name, url: l.url })}>Same link, file updated: {l.name || "Creative"}</button></span>
            ))}
          </div>
        ))}
        {k !== "make" && (
        <div className={editable || adding ? "pn" : ""}>
          {expired ? <div className="sub">The creative links have expired.</div> : links.length === 0 ? <div className="sub">No delivery links yet.</div> : (
            <div className="fl">
              {links.map((l, i) => (
                <div key={i} className="fi">
                  <span className="fv"><a className="lk2" href={l.url} target="_blank" rel="noreferrer">{l.name || "Creative"}</a><span className="sub">Opens in a new tab</span></span>
                  {canRemove && <button className="o s" disabled={busy} onClick={() => act(r.id, "remove_link", { idx: (r.creative_links ?? []).indexOf(l) })}>Remove</button>}
                </div>
              ))}
            </div>
          )}
          {canAdd && !adding && <div className="acts" style={{ marginTop: 8 }}><button type="button" className="o" disabled={busy} onClick={() => { setLn({ name: "", url: "" }); setMore(r.id); }}>Add another creative</button></div>}
          {adding && (
            <>
              <div className="f">
                <div><label className="lb" htmlFor={`lu_${r.id}`}>Delivery link: paste the Google Drive link of the finished creative (share it as “anyone with the link”)</label>
                  <input id={`lu_${r.id}`} value={ln.url} onChange={(e) => setLn({ ...ln, url: e.target.value })} placeholder="https://…" inputMode="url" /></div>
                <div><label className="lb" htmlFor={`ln_${r.id}`}>What is this link? (the requester sees this name)</label>
                  <input id={`ln_${r.id}`} value={ln.name} onChange={(e) => setLn({ ...ln, name: e.target.value })} placeholder="e.g. Reel video, Poster" maxLength={100} /></div>
              </div>
              <div className="acts">
                <button className="o" disabled={busy || !ln.url.trim()} onClick={() => act(r.id, "add_link", { text: ln.name, url: ln.url.trim() })}>{again ? "Add and send for review" : links.length ? "Add another link" : "Add delivery link"}</button>
                {editable ? <button disabled={busy || (links.length === 0 && !ln.url.trim())} onClick={() => sendForReview(r.id)}>Send for review</button> : <button type="button" className="o" disabled={busy} onClick={() => setMore("")}>Close</button>}
              </div>
              <div className="sub">{again ? "The creative coordinator approves it before it is delivered. Until then the links above are not shown to the centre either." : "Add as many as you need, one link at a time."} Links you paste are not removed automatically. They are hidden here the day after the program ends.</div>
            </>
          )}
        </div>
        )}
        {coord && k !== "cx" && k !== "ready" && !expired && (
          <div className="pn">
            <label className="lb" htmlFor={`who_${r.id}`}>{r.creative_assignee ? "Assigned to" : "Which creative volunteer will make this?"}</label>
            <div className="acts">
              <select id={`who_${r.id}`} value={who} onChange={(e) => setWho(e.target.value)} disabled={busy}>
                <option value="">Select a person</option>
                {team.map((t) => <option key={t.email} value={t.email}>{t.name}</option>)}
              </select>
              <button className={r.creative_assignee ? "o" : ""} disabled={busy || !who || who.toLowerCase() === (r.creative_assignee_email ?? "").toLowerCase()} onClick={() => act(r.id, "assign", { text: who })}>{r.creative_assignee ? "Change person" : "Assign"}</button>
            </div>
          </div>
        )}
        {k !== "make" && k !== "cx" && r.creative_assignee && !editable && <div className="sub">Made by {r.creative_assignee}</div>}
        {k !== "cx" && viaComm && <div className="ln"><Ic n="person" /><div className="sub">Creative goes to the centre coordinator through the Communication coordinator.</div></div>}
        {k !== "cx" && !viaComm && !to.phone && <div className="sub">No creative delivery contact was given.</div>}

        <div className="acts">
          {coord && k === "review" && <button disabled={busy} onClick={() => act(r.id, "ready")}>Confirm</button>}
          {coord && (k === "review" || k === "ready") && <button className="o" disabled={busy} onClick={() => { setPick(links.length === 1 ? [links[0].url] : []); setChg(chg === r.id ? null : r.id); }}>Request changes</button>}
          {canWork(r) && r.creative_state === "Ready" && <button disabled={busy} onClick={() => act(r.id, "shared")}>{viaComm || (r.status === "Central" && !isCustom(r)) ? "Mark delivered to communication team" : "Mark delivered to creative contact"}</button>}
          {r.creative_state === "Shared" && <span className="sub">{viaComm || (r.status === "Central" && !isCustom(r)) ? "Delivered to the communication team." : "Delivered to the creative contact."}</span>}
        </div>
        {err && open === r.id && <div className="why" style={{ marginTop: 8 }}><div>{err}</div></div>}
        {chg === r.id && (
          <div className="cxp">
            {links.length > 0 && (
              <div role="group" aria-label="Which files need the change?">
                <div className="sub" style={{ fontWeight: 700 }}>{links.length === 1 ? "File that needs the change" : "Which files need the change? The others stay as they are."}</div>
                {links.map((l, i) => (
                  <label key={i} style={{ display: "flex", gap: 10, alignItems: "center", minHeight: 40, fontSize: 14, fontWeight: 400, color: "var(--ink)", cursor: links.length === 1 ? "default" : "pointer" }}>
                    <input type="checkbox" style={{ width: 18, height: 18, minHeight: 0, flex: "none" }} checked={pick.includes(l.url)} disabled={links.length === 1 || busy}
                      onChange={(e) => setPick(e.target.checked ? [...pick, l.url] : pick.filter((u) => u !== l.url))} />{l.name || "Creative"}</label>
                ))}
              </div>
            )}
            <label htmlFor={`cn_${r.id}`}>What needs to change? (the person making it will see this)</label>
            <textarea id={`cn_${r.id}`} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="acts">
              <button disabled={busy || !note.trim() || (links.length > 0 && !pick.length)} onClick={() => act(r.id, "changes", { text: note.trim(), url: pick.join("\n") || undefined })}>Request changes</button>
              <button className="o" onClick={() => setChg(null)}>Close</button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const listView = (
    <>
      <div className="pghd pgrow"><div className="pgt"><h1>{coord && filter !== "all" ? LABEL[filter] : "Creatives"}</h1><div className="sub">{coord ? "Confirmed and web updated programs. Tap a program to assign it, add links, review or deliver it." : vol ? "The programs assigned to you. Tap one to add your Drive links, then send it for review." : "Programs that are ready to deliver."}</div></div>
        <label className="fsel fsort"><span>Sort by</span>
          <select aria-label="Sort by" value={sortBy} onChange={(e) => setSortBy(e.target.value === "new" ? "new" : "date")}>
            <option value="date">Program date</option>
            <option value="new">Newest request</option>
          </select></label>
      </div>
      {!coord && <div className="seg" role="tablist" style={{ flexWrap: "wrap", marginBottom: 10 }}>
        {([["all", "All", mine.length], ...KEYS.filter((k) => !vol || (k !== "make" && k !== "cx")).map((k) => [k, LABEL[k], counts[k]])] as [string, string, number][]).map(([k, label, n]) => (
          <button key={k} role="tab" className={filter === k ? "on" : ""} onClick={() => setFilter(k as "all" | Key)}>{label} {n}</button>
        ))}
      </div>}
      <div className="ftool">
        <div className="fbar fb2">
          <div className="fbg">
            <div className="fsrch"><Ic n="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search centre or program" aria-label="Search" /></div>
            {centres.length > 1 && <label className="fsel"><span>Centre</span>
              <select aria-label="Centre" value={centreF} onChange={(e) => setCentreF(e.target.value)}>
                <option value="">All</option>
                {centres.map((c) => <option key={c}>{c}</option>)}
              </select></label>}
            <span className="fchs">{PGROUPS.map((g, i) => {
              const ns = names.filter((n) => pgOf(n) === i);
              if (!ns.length) return null;
              const on = ns.filter((n) => fp.includes(n)).length;
              return <button key={g} type="button" className={`fch${ft === g ? " act" : ""}${on ? " on" : ""}`} onClick={() => setFt(ft === g ? "" : g)}>{g}{on ? <span className="fcn">{on}</span> : null}</button>;
            })}</span>
          </div>
        </div>
        <div className="fx">
          {(() => {
            const gi = PGROUPS.indexOf(ft);
            const grp = ft && gi >= 0 ? names.filter((n) => pgOf(n) === gi) : [];
            if (!grp.length) return null;
            const allOn = grp.every((n) => fp.includes(n));
            const tog = (n: string) => setFp(fp.includes(n) ? fp.filter((x) => x !== n) : [...fp, n]);
            return (
              <div className="fxr fxs"><span className="fxsl">Pick from {ft}</span>
                <button type="button" className={`fsb${allOn ? " on" : ""}`} onClick={() => setFp(allOn ? fp.filter((n) => !grp.includes(n)) : [...fp, ...grp.filter((n) => !fp.includes(n))])}>All {ft.toLowerCase()}</button>
                {grp.map((n) => <button key={n} type="button" className={`fsb${fp.includes(n) ? " on" : ""}`} onClick={() => tog(n)}>{n}</button>)}
              </div>
            );
          })()}
        </div>
      </div>
      {(kindCount.custom > 0 || kindCount.central > 0) && <div className="fxr" style={{ display: "flex", gap: 6, margin: "0 0 10px", flexWrap: "wrap", alignItems: "center" }}>
        <span className="fxsl">Type</span>
        {([["all", "All", mine.length], ["prog", "Programs", kindCount.prog], ["central", "Central creatives", kindCount.central], ["custom", "Custom creatives", kindCount.custom]] as const).filter(([k, , n]) => k === "all" || n > 0).map(([k, l, n]) => <button key={k} type="button" className={`o s${kindF === k ? " on" : ""}`} aria-pressed={kindF === k} onClick={() => setKindF(k)}>{l} {n}</button>)}
      </div>}
      {err && <div className="why" style={{ marginBottom: 8 }}><div>{err}</div></div>}
      <div className="card rql">
        {(fp.length > 0 || centreF || q || kindF !== "all") && <div className="cardh">
          <span className="appl">
            {centreF && <button type="button" className="fch on" onClick={() => setCentreF("")}>{centreF} &times;</button>}
            {fp.map((n) => <button key={n} type="button" className="fch on" onClick={() => setFp(fp.filter((x) => x !== n))}>{n} &times;</button>)}
          </span>
          <a className="lk" href="#" onClick={(e) => { e.preventDefault(); setQ(""); setCentreF(""); setFp([]); setFt(""); setKindF("all"); }}>Clear filters</a>
        </div>}
        <Pager total={list.length} page={page} size={PAGE} onPage={setPage} label="programs" />
        <div className="rqlist">
          {shown.map((r, ri) => {
            const k = keyOf(r);
            const prog = baseName(r.program_name);
            const isOpen = open === r.id;
            const pm = [r.language, r.start_date && r.end_date && r.end_date !== r.start_date ? `${Math.round((Date.parse(r.end_date) - Date.parse(r.start_date)) / 864e5) + 1} days` : ""].filter(Boolean).join(" · ");
            const cc = creativeChip(k === "ready" ? "Ready" : k === "review" ? "Review" : k === "assigned" ? "Assigned" : null);
            const sc = cc.tone;
            const since = sinceText(r);
            const mk = (x: Row) => (x.start_date ?? "").slice(0, 7);
            return (
              <Fragment key={r.id}>
              {sortBy === "date" && (ri === 0 || mk(r) !== mk(shown[ri - 1])) && <div className="mh">{r.start_date ? monthLbl(mk(r)) : "Date to be decided"}</div>}
              <div className={`rq ${PK[prog] ?? "IE"}${gone(r) ? " cx" : ""} crv cmp${isOpen ? " sel" : ""}`}>
                <div className="top tg" role="button" tabIndex={0} title={isOpen ? "Tap to close" : "Tap for details"}
                  onClick={() => { setOpen(isOpen && !wide ? "" : r.id); setWho(r.creative_assignee_email ?? ""); setErr(null); setChg(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter") { setOpen(isOpen && !wide ? "" : r.id); setWho(r.creative_assignee_email ?? ""); setChg(null); } }}>
                  {isOpen ? <DetailBack onBack={closeDetail} /> : null}
                  <Tile r={r} />
                  <div className="mid">
                                        <div className="cen">{isCustom(r) ? `${s(r.details?.title)} · ${creativeCentre(r)}` : r.status === "Central" ? s(r.details?.title) || "Central creative" : creativeCentre(r)}</div>
                    <div className="prog"><span className="pb" style={{ whiteSpace: "nowrap" }}><i />{prog}</span>{isCustom(r) ? <span className="pm" style={{ display: "block" }}>Custom creative{s(r.details?.sender) ? ` · asked by ${s(r.details?.sender)}` : ""}</span> : pm && <span className="pm">{pm}</span>}</div>
                    <div className="cwho" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                      {since && <span className="snc">{since}</span>}
                      {r.creative_assignee && k !== "ready" && k !== "cx" && <span className="snc"><Ic n="person" />{r.creative_assignee}</span>}
                      {(r.creative_links ?? []).length > 0 && <span className="snc">{(r.creative_links ?? []).length} link{(r.creative_links ?? []).length === 1 ? "" : "s"}</span>}
                    </div>
                  </div>
                  {isOpen ? <HeadTop r={r} staff={false} creative /> : null}
                  <div className="rt2">
                    
                    
                    {r.status !== "Central" && (() => { const c = reqChip(r.status, !!r.details?.webSubmittedAt); return <span className={`stc par ${c.tone}`}><Ic n={c.icon} />{c.label}</span>; })()}
                    {!gone(r) && k !== "assigned" && !(coord && filter === k && k !== "ready") && <span className={`stc ${sc}`}><Ic n={cc.icon} />{r.creative_state === "Shared" ? (!isCustom(r) && (COMM.includes(baseName(r.program_name)) || r.status === "Central") ? "Delivered to communication" : "Delivered to creative contact") : LABEL[k]}</span>}
                    {openChanges(r).length > 0 && k === "assigned" ? <div className="vcn"><Ic n="alert" />Changes requested</div> : null}
                    {!gone(r) && r.status !== "Central" && venueChangeOf(r) && !venueChangeOf(r)?.acks?.creative ? <div className="vcn"><Ic n="alert" />Venue changed</div> : null}
                  </div>
                </div>
                {!wide && isOpen && detail(r)}
              </div>
              </Fragment>
            );
          })}
          {!shown.length && <div className="card"><div className="sub">{loading ? "Loading…" : "Nothing here."}</div></div>}
        </div>
        {wide && shown.length > 0 && (
          <div id="dtl" className={selRow ? "" : "empty"}>
            {selRow ? detail(selRow) : <div className="ph">Select a program to see its details here.</div>}
          </div>
        )}
        
      </div>
    </>
  );

  return (
    <>
      {loading && !rows.length ? <p className="sub">Loading…</p> : view === "dash" ? dash : listView}
    </>
  );
}

export default function CreativesPage() {
  return <Suspense fallback={null}><CreativesInner /></Suspense>;
}
