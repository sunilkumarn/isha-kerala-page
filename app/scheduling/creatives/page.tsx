"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabase";
import { isoAddDays, type RequestRow } from "@/lib/scheduling";
import { useMe } from "../MeContext";
import { Ic } from "../Icons";
import RequestPanel, { baseName } from "../RequestPanel";
import { CallBtns } from "../Contact";
import { googleTranslateUrl } from "@/lib/venueMl";

type Link = { name: string; url: string; by?: string; added?: string };
type Change = { by: string; note: string; at: string; done: boolean };
type Row = {
  id: string; city_id: string; venue_id: string | null; venues: { name: string; address: string | null; name_ml: string | null; address_ml: string | null } | null; program_name: string; status: string; start_date: string | null; end_date: string | null; language: string | null;
  details: Record<string, unknown> | null; created_at: string;
  creative_state: "Assigned" | "Review" | "Ready" | "Shared" | null; creative_assignee: string | null; creative_assignee_email: string | null; creative_links: Link[] | null;
  creative_changes: Change[] | null; creative_requested_at: string | null; creative_delivered_at: string | null; cities: { name: string } | null;
};
type Key = "make" | "assigned" | "review" | "ready" | "shared" | "cx";
type View = "dash" | "list";

const KEYS: Key[] = ["make", "assigned", "review", "ready", "shared", "cx"];
const LABEL: Record<Key, string> = { make: "To make", assigned: "Assigned", review: "Under review", ready: "Ready to deliver", shared: "Delivered", cx: "Cancelled / Postponed" };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const COMM = ["Inner Engineering", "Monthly Satsang"];
const PK: Record<string, string> = {
  "Inner Engineering": "IE", "Monthly Satsang": "SA", "Isha Sangamam": "SA", "Guru Pooja": "GP", "Hatha Yoga": "HY", "Free Yoga": "FY", "Ashram Visit": "AV",
  "Samyama Satsang": "SA", "Bhairavi Sadhana": "SA", "Shivanga Sadhana": "SA", "Guru Purnima": "SA", "Enlightenment Day": "SA", "Sadhguru Satsang": "SA",
  "Free Inner Engineering Intro": "FY", "Temple offerings": "AV", "Temple visit": "AV", "Maha Shivaratri at Isha": "AV", Other: "FY",
};

const s = (v: unknown) => (v == null ? "" : String(v).trim());
const ymd = (d: string) => d.split("-").map(Number);
const wd = (d: string) => { const [y, m, dd] = ymd(d); return DAY[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]; };
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const gone = (r: Row) => r.status === "Cancelled" || r.status === "Postponed";

function keyOf(r: Row): Key {
  if (gone(r)) return "cx";
  return r.creative_state === "Shared" ? "shared" : r.creative_state === "Ready" ? "ready" : r.creative_state === "Review" ? "review" : r.creative_state === "Assigned" ? "assigned" : "make";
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
  if (!r.start_date) return <div className="tile"><b>TBD</b><div className="d">–</div><div className="w">&nbsp;</div></div>;
  const e = r.end_date ?? r.start_date, a = ymd(r.start_date), b = ymd(e), same = r.start_date === e;
  const mm = MON[a[1] - 1].toUpperCase() + (a[1] === b[1] ? "" : `–${MON[b[1] - 1].toUpperCase()}`);
  return <div className="tile"><b>{mm}</b><div className="d">{same ? a[2] : `${a[2]}–${b[2]}`}</div><div className="w">{same ? wd(r.start_date) : `${wd(r.start_date)}–${wd(e)}`}</div></div>;
}

function VenueMl({ r, canEdit, onSaved }: { r: Row; canEdit: boolean; onSaved: () => void }) {
  const v = r.venues;
  const [edit, setEdit] = useState(false);
  const [n, setN] = useState(v?.name_ml ?? "");
  const [a, setA] = useState(v?.address_ml ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState("");
  const [sug, setSug] = useState(false);
  const [suggested, setSuggested] = useState(false);
  useEffect(() => { setN(v?.name_ml ?? ""); setA(v?.address_ml ?? ""); setEdit(false); setErr(null); setSuggested(false); }, [r.id, v?.name_ml, v?.address_ml]);
  if (!r.venue_id || !v) return <div className="sub">Venue in Malayalam: the venue is not in the venue list yet. It appears here once the request is confirmed.</div>;
  const copy = (t: string, k: string) => { try { navigator.clipboard.writeText(t).then(() => { setCopied(k); setTimeout(() => setCopied(""), 1500); }, () => {}); } catch { /* ignore */ } };
  const save = async () => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("set_venue_ml", { p_venue: r.venue_id, p_name: n, p_address: a });
    setBusy(false);
    if (error) setErr(error.message); else { setEdit(false); onSaved(); }
  };
  const suggest = async () => {
    if (!v) return;
    setSug(true); setErr(null);
    try {
      const { data } = await supabase.auth.getSession();
      const res = await fetch("/api/suggest-ml", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` }, body: JSON.stringify({ name: v.name, address: v.address ?? "" }) });
      const j = await res.json();
      if (!res.ok) setErr(j.error ?? "Could not get a suggestion.");
      else { setN(j.name_ml ?? ""); setA(j.address_ml ?? ""); setSuggested(true); }
    } catch { setErr("Could not reach the translation service. Type the Malayalam by hand."); }
    setSug(false);
  };
  const line = (label: string, en: string | null, ml: string | null, k: string) => (
    <div style={{ display: "grid", gap: 2 }}>
      <span className="xk">{label}</span>
      {en ? <span>{en}</span> : null}
      {ml ? <span lang="ml" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><b>{ml}</b><button className="o s" onClick={() => copy(ml, k)}>{copied === k ? "Copied" : "Copy"}</button></span> : <span className="sub">Malayalam not added yet</span>}
    </div>
  );
  return (
    <div className="pn" style={{ display: "grid", gap: 8 }}>
      <div className="xh">Venue in Malayalam</div>
      {line("Venue name", v.name, v.name_ml, "n")}
      {line("Address", v.address, v.address_ml, "a")}
      {canEdit && !edit && <div className="acts"><button className="o" onClick={() => setEdit(true)}>{v.name_ml || v.address_ml ? "Edit Malayalam" : "Add Malayalam"}</button></div>}
      {edit && (
        <>
          <div className="f">
            <div><label className="lb" htmlFor={`vn_${r.id}`}>Venue name in Malayalam</label><input id={`vn_${r.id}`} lang="ml" value={n} maxLength={200} onChange={(e) => setN(e.target.value)} />
              <a className="lk2" href={googleTranslateUrl(v.name)} target="_blank" rel="noopener noreferrer">Open the name in Google Translate</a></div>
            <div><label className="lb" htmlFor={`va_${r.id}`}>Address in Malayalam</label><textarea id={`va_${r.id}`} lang="ml" rows={2} value={a} maxLength={400} onChange={(e) => setA(e.target.value)} />
              {v.address ? <a className="lk2" href={googleTranslateUrl(v.address)} target="_blank" rel="noopener noreferrer">Open the address in Google Translate</a> : null}</div>
          </div>
          <div className="acts"><button disabled={busy || sug} onClick={save}>Save Malayalam</button><button className="o" disabled={sug} onClick={suggest}>{sug ? "Suggesting…" : "Suggest Malayalam"}</button><button className="o" onClick={() => setEdit(false)}>Cancel</button></div>
          <div className="sub">{suggested ? "This is an automatic suggestion. Check the spelling, edit it if needed, then save. " : ""}Google Translate opens in a new tab: copy the Malayalam from there and paste it into the box. Saved on the venue, so every program held there uses it.</div>
        </>
      )}
      {err && <div className="why"><div>{err}</div></div>}
    </div>
  );
}

export default function CreativesPage() {
  const me = useMe();
  const coord = !!me?.roles.some((r) => r === "creative_coordinator" || r === "admin");
  const vol = !coord && !!me?.roles.includes("creative_volunteer");
  const canDeliver = coord || !!me?.roles.includes("communication");
  const myEmail = (me?.email ?? "").toLowerCase();
  const canWork = (r: Row) => coord || (vol && (r.creative_assignee_email ?? "").toLowerCase() === myEmail);
  const [rows, setRows] = useState<Row[]>([]);
  const [team, setTeam] = useState<{ name: string; email: string }[]>([]);
  const [view, setView] = useState<View>("list");
  const [filter, setFilter] = useState<"all" | Key>("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [who, setWho] = useState("");
  const [ln, setLn] = useState({ name: "", url: "" });
  const [chg, setChg] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const f = () => setWide(window.innerWidth >= 1280);
    f(); window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  const PAGE = wide ? 8 : 20;
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setSlot(document.getElementById("sch-tbar")); }, []);

  const load = useCallback(async () => {
    const [r, t] = await Promise.all([
      supabase.from("requests")
        .select("id, city_id, venue_id, venues(name, address, name_ml, address_ml), program_name, status, start_date, end_date, language, details, created_at, creative_state, creative_assignee, creative_assignee_email, creative_links, creative_changes, creative_requested_at, creative_delivered_at, cities(name)")
        .in("status", ["Awaiting Web Update", "Web updated", "Cancelled", "Postponed"])
        .order("start_date", { ascending: true }),
      supabase.rpc("creative_team"),
    ]);
    if (r.error) setErr(r.error.message);
    setRows((r.data ?? []) as unknown as Row[]);
    setTeam((t.data ?? []) as { name: string; email: string }[]);
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const today = todayIso();
  const mine = useMemo(() => rows.filter((r) => {
    const k = keyOf(r);
    const end = r.end_date ?? r.start_date ?? today;
    if (k === "cx") return r.creative_state !== null || (r.creative_links ?? []).length > 0;
    if (k === "shared") return end >= isoAddDays(today, -30);
    return end >= today;
  }), [rows, today]);
  const counts = useMemo(() => {
    const c: Record<Key, number> = { make: 0, assigned: 0, review: 0, ready: 0, shared: 0, cx: 0 };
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
      if (k === "review") o.review++; else if (k === "ready" || k === "shared") o.done++; else o.making++;
      m.set(r.creative_assignee, o);
    });
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [mine]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return mine.filter((r) => (filter === "all" || keyOf(r) === filter) && (!needle || `${r.cities?.name ?? ""} ${r.program_name}`.toLowerCase().includes(needle)));
  }, [mine, filter, q]);
  useEffect(() => { setPage(0); }, [filter, q]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  // The wide layout is switched on the page root, as the Requests page does.
  useEffect(() => {
    const el = document.querySelector(".sch");
    const on = wide && view === "list" && list.length > 0;
    el?.classList.toggle("mdp", on);
    return () => el?.classList.remove("mdp");
  }, [wide, view, list.length]);
  const shown = list.slice(page * PAGE, page * PAGE + PAGE);

  const act = async (id: string, action: string, extra: { text?: string; url?: string; idx?: number } = {}) => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("creative_action", { p_request: id, p_action: action, p_text: extra.text ?? null, p_url: extra.url ?? null, p_idx: extra.idx ?? null });
    if (error) setErr(error.message);
    else { setNote(""); setChg(null); setLn({ name: "", url: "" }); await load(); }
    setBusy(false);
  };
  const selRow = list.find((x) => x.id === open) ?? null;
  const detail = (r: Row) => (
    <RequestPanel r={r as unknown as RequestRow} creative onChanged={load} extra={<div className="rb xg" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}><div className="xh">Creative</div>{body(r)}</div>} />
  );
  const goList = (f: "all" | Key) => { setFilter(f); setView("list"); };

  useEffect(() => { if (coord) setView("dash"); }, [coord]);
  const tabBar = (
    <div className="inr" role="tablist">
      <button className={`tb${view === "dash" ? " on" : ""}`} role="tab" aria-selected={view === "dash"} onClick={() => setView("dash")}><Ic n="chart" />Dashboard</button>
      <button className={`tb${view === "list" ? " on" : ""}`} role="tab" aria-selected={view === "list"} onClick={() => setView("list")}><Ic n="image" />Creatives{counts.make ? <i>{counts.make}</i> : null}</button>
    </div>
  );

  if (!coord && !vol && !canDeliver) return <div className="card"><p className="sub">The Creatives page is for the creative and communication teams.</p></div>;

  const tile = (v: number, t: string, sub: string, f: "all" | Key, icon: string) => (
    <button key={t} className={`kpi cl${v ? "" : " zero"}`} onClick={() => goList(f)}><Ic n={icon} /><b>{v}</b><span className="t">{t}</span><span className="sb">{sub}</span></button>
  );
  const withChanges = mine.filter((r) => keyOf(r) === "assigned" && openChanges(r).length).length;

  const dash = (
    <>
      <div className="pghd"><h1>Dashboard</h1><div className="sub">Creatives requested, and who is making them. Select any number to see that list.</div></div>
      <div className="kpis">
        {tile(live, "creatives requested", "confirmed or web updated", "all", "image")}
        {tile(counts.make, "to make", "nobody assigned yet", "make", "inbox")}
        {tile(counts.assigned, "assigned", withChanges ? `${withChanges} with changes requested` : "being made", "assigned", "person")}
        {tile(counts.review, "under review", "waiting for approval", "review", "info")}
        {tile(counts.ready, "ready to deliver", "waiting to be sent", "ready", "checkc")}
        {tile(counts.shared, "delivered", "sent to the requester", "shared", "globe")}
        {tile(counts.cx, "cancelled or postponed", "that you had started", "cx", "xc")}
      </div>
      <div className="card">
        <div className="cardh"><h2>Assigned to</h2><span className="sub">Creatives by the person making them.</span></div>
        {people.length === 0 ? <div className="sub">Nobody has been assigned yet.</div> : people.map(([n, c]) => (
          <div key={n} className="row" style={{ padding: "8px 0", borderTop: "1px solid var(--line)" }}>
            <b>{n}</b><span className="sub">{c.making} being made · {c.review} under review · {c.done} ready or delivered</span>
          </div>
        ))}
        {counts.make > 0 && <div className="sub" style={{ marginTop: 8 }}>{counts.make} program{counts.make === 1 ? "" : "s"} not assigned yet.</div>}
      </div>
    </>
  );

  const body = (r: Row) => {
    const k = keyOf(r);
    const d = r.details ?? {};
    const prog = baseName(r.program_name);
    const links = r.creative_links ?? [];
    const expired = isoAddDays(r.end_date ?? r.start_date ?? today, 1) < today;
    const editable = canWork(r) && (k === "make" || k === "assigned");
    const viaComm = COMM.includes(prog);
    const to = viaComm ? { name: "", phone: s(d.contact1) } : { name: s(d.creativeName), phone: s(d.creativePhone) };
    const notes = (r.creative_changes ?? []).slice().reverse();
    return (
      <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
        {notes.map((c, i) => (
          <div key={i} className="chg" style={c.done ? { opacity: 0.6 } : undefined}><b>{c.done ? "Changes requested earlier" : "Changes requested"} · {c.by}</b>{c.note}</div>
        ))}
        {k !== "cx" && <VenueMl r={r} canEdit={coord} onSaved={load} />}
        {coord && k !== "cx" && k !== "shared" && !expired && (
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

        <div className={editable ? "pn" : ""}>
          {expired ? <div className="sub">The creative links have expired.</div> : links.length === 0 ? <div className="sub">No links yet.</div> : (
            <div className="fl">
              {links.map((l, i) => (
                <div key={i} className="fi">
                  <span className="fv"><a className="lk2" href={l.url} target="_blank" rel="noreferrer">{l.name || "Creative"}</a><span className="sub">Opens in a new tab</span></span>
                  {editable && <button className="o s" disabled={busy} onClick={() => act(r.id, "remove_link", { idx: i })}>Remove</button>}
                </div>
              ))}
            </div>
          )}
          {editable && !expired && links.length < 12 && (
            <>
              <div className="f">
                <div><label className="lb" htmlFor={`lu_${r.id}`}>Paste a Google Drive link (share it as “anyone with the link”)</label>
                  <input id={`lu_${r.id}`} value={ln.url} onChange={(e) => setLn({ ...ln, url: e.target.value })} placeholder="https://…" inputMode="url" /></div>
                <div><label className="lb" htmlFor={`ln_${r.id}`}>Name for the link</label>
                  <input id={`ln_${r.id}`} value={ln.name} onChange={(e) => setLn({ ...ln, name: e.target.value })} placeholder="e.g. Reel video" maxLength={100} /></div>
              </div>
              <div className="acts">
                <button className="o" disabled={busy || !ln.url.trim()} onClick={() => act(r.id, "add_link", { text: ln.name, url: ln.url.trim() })}>Add link</button>
                <button disabled={busy || links.length === 0} onClick={() => act(r.id, "review")}>Send for review</button>
              </div>
              <div className="sub">Links you paste are not removed automatically. They are hidden here the day after the program ends.</div>
            </>
          )}
        </div>

        {k !== "cx" && viaComm && (to.phone
          ? <div className="ln"><Ic n="image" /><div><span className="xk">Delivered by the communication coordinator to the centre contact:</span> <b>{to.phone}</b> <CallBtns n={to.phone} /></div></div>
          : <div className="sub">No contact was given for delivery.</div>)}
        {k !== "cx" && !viaComm && !to.phone && <div className="sub">No creative delivery contact was given.</div>}

        <div className="acts">
          {coord && k === "review" && <button disabled={busy} onClick={() => act(r.id, "ready")}>Approve, ready to deliver</button>}
          {coord && (k === "review" || k === "ready") && <button className="o" disabled={busy} onClick={() => setChg(chg === r.id ? null : r.id)}>Request changes</button>}
          {canDeliver && k === "ready" && <button disabled={busy} onClick={() => act(r.id, "shared")}>Mark delivered</button>}
        </div>
        {chg === r.id && (
          <div className="cxp">
            <label htmlFor={`cn_${r.id}`}>What needs to change? (the person making it will see this)</label>
            <textarea id={`cn_${r.id}`} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="acts">
              <button disabled={busy || !note.trim()} onClick={() => act(r.id, "changes", { text: note.trim() })}>Request changes</button>
              <button className="o" onClick={() => setChg(null)}>Close</button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const listView = (
    <>
      <div className="pghd"><h1>Creatives</h1><div className="sub">{coord ? "Confirmed and web updated programs. Tap a program to assign it, add links, review or deliver it." : vol ? "The programs assigned to you. Tap one to add your Drive links, then send it for review." : "Programs that are ready to deliver."}</div></div>
      <div className="seg" role="tablist" style={{ flexWrap: "wrap", marginBottom: 10 }}>
        {([["all", "All", mine.length], ...KEYS.filter((k) => !vol || (k !== "make" && k !== "cx")).map((k) => [k, LABEL[k], counts[k]])] as [string, string, number][]).map(([k, label, n]) => (
          <button key={k} role="tab" className={filter === k ? "on" : ""} onClick={() => setFilter(k as "all" | Key)}>{label} {n}</button>
        ))}
      </div>
      <div className="card rql">
        <div className="cardh" style={{ display: "block" }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by centre or program" aria-label="Search" style={{ width: "100%" }} />
          <div className="sub" style={{ marginTop: 6 }}>{list.length} {list.length === 1 ? "program" : "programs"}</div>
          {err && <div className="why" style={{ marginTop: 8 }}><div>{err}</div></div>}
        </div>
        <div className="rqlist">
          {shown.map((r) => {
            const k = keyOf(r);
            const prog = baseName(r.program_name);
            const isOpen = open === r.id;
            const pm = [r.language, r.start_date && r.end_date && r.end_date !== r.start_date ? `${Math.round((Date.parse(r.end_date) - Date.parse(r.start_date)) / 864e5) + 1} days` : ""].filter(Boolean).join(" · ");
            const sc = k === "shared" ? "ok" : k === "ready" || k === "review" ? "in" : "wa";
            const since = sinceText(r);
            return (
              <div key={r.id} className={`rq ${PK[prog] ?? "IE"}${gone(r) ? " cx" : ""} cmp${isOpen ? " sel" : ""}`}>
                <div className="top tg" role="button" tabIndex={0} title={isOpen ? "Tap to close" : "Tap for details"}
                  onClick={() => { setOpen(isOpen && !wide ? "" : r.id); setWho(r.creative_assignee_email ?? ""); setErr(null); setChg(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter") { setOpen(isOpen && !wide ? "" : r.id); setWho(r.creative_assignee_email ?? ""); setChg(null); } }}>
                  <Tile r={r} />
                  <div className="mid">
                    <div className="cen">{r.cities?.name}</div>
                    <div className="prog"><span className="pb"><i />{prog}</span>{pm && <span className="pm">{pm}</span>}</div>
                    <div className="cwho" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                      {since && <span className="stc mu"><Ic n="clock" />{since}</span>}
                      {r.creative_assignee && k !== "shared" && k !== "cx" && <span className="stc mu"><Ic n="person" />{r.creative_assignee}</span>}
                      {(r.creative_links ?? []).length > 0 && <span className="stc mu">{(r.creative_links ?? []).length} link{(r.creative_links ?? []).length === 1 ? "" : "s"}</span>}
                      {openChanges(r).length > 0 && k === "assigned" && <span className="stc wa"><Ic n="alert" />Changes requested</span>}
                    </div>
                  </div>
                  <div className="rt2">
                    <span className={`stc ${gone(r) ? "mu" : r.status === "Web updated" ? "ok" : "wa"}`}>{gone(r) ? <Ic n="archive" /> : r.status === "Web updated" ? <Ic n="check" /> : <Ic n="clock" />}{r.status === "Awaiting Web Update" ? "Confirmed" : r.status}</span>
                    {!gone(r) && <span className={`stc ${sc}`}><Ic n="image" />{LABEL[k]}</span>}
                  </div>
                </div>
                {!wide && isOpen && detail(r)}
              </div>
            );
          })}
          {!shown.length && <div className="card"><div className="sub">{loading ? "Loading…" : "Nothing here."}</div></div>}
        </div>
        {wide && shown.length > 0 && (
          <div id="dtl" className={selRow ? "" : "empty"}>
            {selRow ? detail(selRow) : <div className="ph">Select a program to see its details here.</div>}
          </div>
        )}
        <div className="rqpg">
          <span className="sub">{list.length ? `Showing ${page * PAGE + 1} to ${Math.min(list.length, page * PAGE + PAGE)} of ${list.length}` : "Showing 0 of 0"}</span>
          <div className="acts pg">
            <button className="o" disabled={page <= 0} onClick={() => setPage(page - 1)}>Previous</button>
            <button className="o" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <>
      {slot && coord && createPortal(tabBar, slot)}
      {loading && !rows.length ? <p className="sub">Loading…</p> : view === "dash" ? dash : listView}
    </>
  );
}
