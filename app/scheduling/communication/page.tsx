"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { isoAddDays } from "@/lib/scheduling";
import { useMe } from "../MeContext";
import { Ic } from "../Icons";
import { baseName } from "../RequestPanel";
import VenueChange from "../VenueChange";
import ContactChange from "../ContactChange";
import Pager, { usePageSize } from "../Pager";
import { cancelNoticeOf, centreLabel, creativeChip, reqChip, venueChangeOf, type RequestRow } from "@/lib/scheduling";
import { persons, nums, waNum } from "../Contact";

type Link2 = { name: string; url: string };
type City = { name: string; med_name: string | null; med_phone: string | null; pot_name: string | null; pot_phone: string | null };
type Row = {
  id: string; program_name: string; status: string; start_date: string | null; end_date: string | null; language: string | null;
  details: Record<string, unknown> | null; created_at: string; creative_state: "Assigned" | "Review" | "Ready" | "Shared" | null;
  creative_links: Link2[] | null; creative_requested_at: string | null; creative_delivered_at: string | null; message_delivered_at: string | null; creative_assignee: string | null;
  cities: City | null; venues: { name: string; name_ml: string | null; address: string | null; address_ml: string | null } | null;
};
type Tpl = { program: string; language: string; body: string };
type Series = { id: string; title: string; program: string | null; note: string | null; send_to: string | null; send_phone: string | null; last_month: string | null };
type CityRow = { id: string; name: string; med_name: string | null; med_phone: string | null; pot_name: string | null; pot_phone: string | null };
type Tab = "dash" | "share" | "wait" | "shared" | "central" | "contacts";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const COMM = ["Inner Engineering", "Monthly Satsang"];
const s = (v: unknown) => (v == null ? "" : String(v).trim());
const ymd = (d: string) => d.split("-").map(Number);
const wd = (d: string) => { const [y, m, dd] = ymd(d); return DAY[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]; };
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const fmtLong = (d: string) => { const [y, m, dd] = ymd(d); return `${wd(d)}, ${dd} ${MON[m - 1]} ${y}`; };
const monthLbl = (ym: string) => `${MONTH[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const isCentral = (r: Row) => r.status === "Central" && r.details?.kind !== "custom";   // a custom creative request from a centre is not a central creative
const liveLinks = (r: Row) => (isoAddDays(r.end_date ?? r.start_date ?? todayIso(), 1) >= todayIso() ? r.creative_links ?? [] : []);

function Tile({ r }: { r: Row }) {
  if (!r.start_date) return <div className="tile"><b>TBD</b><div className="d">–</div><div className="w">&nbsp;</div></div>;
  const e = r.end_date ?? r.start_date, a = ymd(r.start_date), b = ymd(e);
  if (isCentral(r)) return <div className="tile"><b>{MON[a[1] - 1]}</b><div className="d"><Ic n="image" /></div><div className="w">{a[0]}</div></div>;
  const same = r.start_date === e;
  const mm = a[1] === b[1] ? MON[a[1] - 1] : `${b[2]} ${MON[b[1] - 1]}`;
  return <div className="tile"><b>{mm}</b><div className={`d${a[1] !== b[1] ? " x" : ""}`}>{same ? a[2] : a[1] !== b[1] ? `${a[2]} ${MON[a[1] - 1]} –` : `${a[2]}–${b[2]}`}</div><div className="w">{same ? wd(r.start_date) : `${wd(r.start_date)}–${wd(e)}`}</div></div>;
}

function fill(r: Row, body: string): string {
  const d = r.details ?? {};
  const ml = r.language === "Malayalam";
  const prog = baseName(r.program_name);
  const time = prog === "Monthly Satsang" ? "7:30 am to 9:30 am" : Array.isArray(d.batches) ? (d.batches as unknown[]).map(String).join(", ") : s(d.time);
  const n = r.start_date && r.end_date ? Math.round((Date.parse(r.end_date) - Date.parse(r.start_date)) / 864e5) + 1 : 1;
  const v: Record<string, string> = {
    centre: centreLabel(r), program: prog, language: r.language ?? "", days: String(n),
    date: r.start_date ? (r.start_date === (r.end_date ?? r.start_date) ? fmtLong(r.start_date) : `${fmtLong(r.start_date)} to ${fmtLong(r.end_date as string)}`) : "",
    venue: (ml ? r.venues?.name_ml || s(d.venueMl) : "") || r.venues?.name || s(d.venueText), map: s(d.map), pincode: s(d.pincode), contact: s(d.contact1),
    fee: prog === "Monthly Satsang" ? (ml ? "സൗജന്യം" : "Free") : s(d.fee), time, programs: "", schedule: "",
  };
  return body.replace(/\{(\w+)\}/g, (m, k) => (v[k] !== undefined ? v[k] : m));
}

function ShareCard({ r, tpl, busy, onShared }: { r: Row; tpl: Tpl | undefined; busy: boolean; onShared: (id: string) => void }) {
  const links = liveLinks(r);
  const central = isCentral(r);
  const base = central ? `${s(r.details?.title)} (${monthLbl(s(r.details?.month) || (r.start_date ?? "").slice(0, 7))}):` : tpl?.body.trim() ? fill(r, tpl.body) : `Creative for ${baseName(r.program_name)} at ${r.cities?.name ?? ""}:`;
  const [text, setText] = useState(base);
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const [who, setWho] = useState(0);
  const [tab, setTab] = useState<"send" | "tpl">("send");
  const [copied, setCopied] = useState("");
  useEffect(() => { setText(base); }, [base]);
  const d = r.details ?? {};
  const c = r.cities;
  // Every message goes on its own: the text first, then each creative link.
  const msgs = [...links.map((l, i) => ({ key: `l${i}`, label: l.name || "Creative", body: `${l.name ? `${l.name}: ` : ""}${l.url}`, url: l.url })), { key: "text", label: "Message", body: text, url: "" }];
  const direct = central ? s(d.creativePhone) : s(d.contact1);
  const people: { id: string; label: string; num: string }[] = [];
  if (direct) people.push({ id: "c", label: central ? s(d.creativeName) || direct : "Centre coordinator", num: waNum(direct) });
  if (!central) {
    persons(c?.med_name ?? null, c?.med_phone ?? null).filter((p) => p.phones.length).forEach((p, i) => people.push({ id: `m${i}`, label: `Meditators${p.name ? `: ${p.name}` : ""}`, num: waNum(p.phones[0]) }));
  }
  const cur = people[Math.min(who, people.length - 1)];
  const mark = (k: string) => setSent((o) => ({ ...o, [`${cur?.id ?? "x"}|${k}`]: true }));
  const isSent = (k: string) => !!sent[`${cur?.id ?? "x"}|${k}`];
  const send = (k: string, body: string) => { window.open(`https://wa.me/${cur ? cur.num : ""}?text=${encodeURIComponent(body)}`, "_blank", "noopener"); if (cur) mark(k); };
  const next = msgs.find((m) => !isSent(m.key));
  const copy = (k: string, body: string) => { try { navigator.clipboard.writeText(body).then(() => { setCopied(k); setTimeout(() => setCopied(""), 1500); }, () => {}); } catch { /* ignore */ } };
  const open = (id: string) => { setWho(people.findIndex((x) => x.id === id)); };
  const left = Array.from(new Set(text.match(/\{\w+\}/g) ?? []));
  return (
    <div className="pn shr">
      {!central && (
        <div className="seg" role="tablist" style={{ alignSelf: "flex-start" }}>
          <button role="tab" aria-selected={tab === "send"} className={tab === "send" ? "on" : ""} onClick={() => setTab("send")}>Send</button>
          <button role="tab" aria-selected={tab === "tpl"} className={tab === "tpl" ? "on" : ""} onClick={() => setTab("tpl")}>Message template</button>
        </div>
      )}
      {tab === "tpl" && !central ? (
        <>
          <div className="sub">The standard {baseName(r.program_name)} message in {r.language ?? "English"}. The placeholders in braces are filled in for each program.</div>
          {tpl?.body.trim()
            ? <pre className="shu" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", margin: 0, fontFamily: "inherit" }} lang={r.language === "Malayalam" ? "ml" : undefined}>{tpl.body}</pre>
            : <div className="why"><div>There is no approved message for {baseName(r.program_name)} in {r.language ?? "English"} yet.</div></div>}
          <div className="acts shf"><Link className="lk2" href="/scheduling/settings/templates">Edit in Settings, Templates</Link></div>
        </>
      ) : (<>
      {links.length === 0 && <div className="why"><div>The creative links have expired, so only the message is sent.</div></div>}
      {left.length > 0 && <div className="why"><div>The message still has {left.join(" ")} to fill in. Edit it before sending.</div></div>}
      {!central && !tpl?.body.trim() && <div className="why"><div>There is no approved message for {baseName(r.program_name)} in {r.language ?? "English"} yet. Add or approve one in <Link className="lk2" href="/scheduling/settings/templates">Settings, Templates</Link> and it fills in automatically.</div></div>}

      <div className="shh"><b>Send to</b>
        {people.length === 0
          ? <span className="sub">No WhatsApp number is set. {central ? "" : "Add the centre or meditators coordinator under Communication coordinators."}</span>
          : <span className="shw">{people.map((p) => <button key={p.id} className={`shc${p.id === cur?.id ? " on" : ""}`} aria-pressed={p.id === cur?.id} onClick={() => open(p.id)}>{p.label}</button>)}</span>}
      </div>

      <div className="shl">
        {msgs.map((m, i) => (
          <div key={m.key} className={`shm${isSent(m.key) ? " done" : ""}`}>
            <span className="shn">{isSent(m.key) ? <Ic n="check" /> : i + 1}</span>
            <div className="shb">
              <div className="shk">{m.label}</div>
              {m.key === "text"
                ? <textarea id={`sm_${r.id}`} aria-label="Message" rows={7} value={text} onChange={(e) => setText(e.target.value)} lang={r.language === "Malayalam" ? "ml" : undefined} />
                : <div className="shu">{m.url}</div>}
            </div>
            <span className="cbs">
              <button className="o sm" onClick={() => copy(m.key, m.body)} aria-label={`Copy ${m.label}`}>{copied === m.key ? "Copied" : "Copy"}</button>
              {cur && <button className="sm" onClick={() => send(m.key, m.body)}><Ic n="chat" />{isSent(m.key) ? "Again" : "Send"}</button>}
            </span>
          </div>
        ))}
      </div>
      <div className="acts shf">
        {cur && next && <button onClick={() => send(next.key, next.body)}><Ic n="chat" />Send next{next.key === "text" ? "" : `: ${next.label}`}</button>}
        {cur && !next && <span className="stc ok"><Ic n="check" />All sent to {cur.label}</span>}
        <button className="o" disabled={busy} onClick={() => onShared(r.id)}><Ic n="check" />Mark delivered</button>
      </div>
      {!central && !c?.med_phone && !direct && <div className="sub">No contacts are set for {c?.name ?? "this centre"}. Add them under Communication coordinators.</div>}
      </>)}
    </div>
  );
}

export default function CommunicationPage() {
  const me = useMe();
  const can = !!me?.roles.some((r) => r === "communication" || r === "admin");
  const [tab, setTab] = useState<Tab>("share");
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setSlot(document.getElementById("sch-tbar")); }, []);
  const [rows, setRows] = useState<Row[]>([]);
  const [tpls, setTpls] = useState<Tpl[]>([]);
  const [series, setSeries] = useState<Series[]>([]);
  const [cities, setCities] = useState<CityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState("");
  const [page, setPage] = useState(0);
  const [q, setQ] = useState("");
  const [cEdit, setCEdit] = useState<string | null>(null);
  const [cf, setCf] = useState({ mn: "", mp: "", pn: "", pp: "" });
  const [nf, setNf] = useState<{ title: string; program: string; note: string; to: string; phone: string; month: string; repeat: boolean } | null>(null);
  const [size, setSize] = usePageSize();

  const load = useCallback(async () => {
    await supabase.rpc("spawn_central_creatives");
    const [r, t, sr, c, mt] = await Promise.all([
      supabase.from("requests")
        .select("id, program_name, status, start_date, end_date, language, details, created_at, creative_state, creative_links, creative_requested_at, creative_delivered_at, message_delivered_at, creative_assignee, cities(name, med_name, med_phone, pot_name, pot_phone), venues(name, name_ml, address, address_ml)")
        .in("status", ["Awaiting Web Update", "Web updated", "Central", "Cancelled", "Postponed"]).order("start_date", { ascending: true }).limit(1500),
      supabase.from("communication_templates").select("program, language, body").order("program").order("language"),
      supabase.from("central_series").select("id, title, program, note, send_to, send_phone, last_month").eq("active", true).order("title"),
      supabase.from("cities").select("id, name, med_name, med_phone, pot_name, pot_phone").order("name").limit(500),
      supabase.from("message_templates").select("program_name, language, body, status, approved_at").in("program_name", COMM).order("approved_at", { ascending: false, nullsFirst: false }),
    ]);
    const e = r.error ?? t.error ?? sr.error ?? c.error ?? mt.error;
    if (e) setErr(e.message);
    setRows(((r.data ?? []) as unknown as Row[]).filter((x) => x.details?.kind !== "custom" && (isCentral(x) || COMM.includes(baseName(x.program_name)))));
    // One list of messages: the creative sharing messages first, then any approved volunteer message for the same program and language (newest first).
    const main = (t.data ?? []) as Tpl[];
    const extra = ((mt.data ?? []) as { program_name: string | null; language: string | null; body: string; status: string }[])
      .filter((x) => x.status === "Approved" && x.program_name && (x.body ?? "").trim())
      .map((x) => ({ program: x.program_name as string, language: x.language || "English", body: x.body }));
    setTpls([...main.filter((x) => x.body.trim()), ...extra]);
    setSeries((sr.data ?? []) as Series[]);
    setCities((c.data ?? []) as CityRow[]);
    setLoading(false);
  }, []);
  useEffect(() => { if (can) load(); else setLoading(false); }, [can, load]);

  const today = todayIso();
  const cur = today.slice(0, 7);
  const tplOf = useCallback((r: Row) => tpls.find((t) => t.program === baseName(r.program_name) && t.language === (r.language || "English") && t.body.trim()), [tpls]);
  const lists = useMemo(() => {
    const upcoming = (r: Row) => (r.end_date ?? r.start_date ?? today) >= today;
    const live = rows.filter((r) => r.status !== "Cancelled" && r.status !== "Postponed");
    const regular = live.filter((r) => !isCentral(r));
    const confirmed = (r: Row) => r.creative_state === "Ready" || r.creative_state === "Shared";
    const share = regular.filter((r) => upcoming(r) && confirmed(r) && r.status === "Web updated" && !r.message_delivered_at);
    const wait = regular.filter((r) => upcoming(r) && !r.message_delivered_at && !(confirmed(r) && r.status === "Web updated"));
    const shared = live.filter((r) => !!r.message_delivered_at).sort((a, b) => (b.message_delivered_at ?? "").localeCompare(a.message_delivered_at ?? ""));
    const central = live.filter(isCentral);
    return { share, wait, shared, central };
  }, [rows, today]);

  // What needs the coordinator's eye first: a cancellation or venue change after people were already told, or before the message goes out.
  const attn = useMemo(() => {
    const since = isoAddDays(today, -14);
    const out: { r: Row; tag: "cx" | "venue"; text: string; to: Tab }[] = [];
    rows.forEach((r) => {
      if (isCentral(r)) return;
      const gone = r.status === "Cancelled" || r.status === "Postponed";
      const why = String((r.details ?? {}).cxReason ?? "").trim();
      if (gone) {
        const cc = cancelNoticeOf(r);
        if (cc) { if ((cc.tell ?? []).includes("comm") && (r.end_date ?? r.start_date ?? today) >= today) out.push({ r, tag: "cx", text: `The message was already delivered. Tell the centre and groups it is cancelled.${why ? ` Reason: ${why}` : ""}`, to: "shared" }); return; }
        if (r.message_delivered_at && (r.end_date ?? r.start_date ?? today) >= since)
          out.push({ r, tag: "cx", text: `Tell the centre and groups it is cancelled.${why ? ` Reason: ${why}` : ""}`, to: "shared" });
        return;
      }
      const vch = venueChangeOf(r as unknown as RequestRow);
      if ((r.end_date ?? r.start_date ?? today) < today || !vch || vch.acks?.comm) return;
      out.push({ r, tag: "venue", text: r.message_delivered_at ? "The delivered message has the old venue. Send the new venue." : "Use the new venue in the message.", to: r.message_delivered_at ? "shared" : "share" });
    });
    return out.sort((a, b) => (a.tag === b.tag ? (a.r.start_date ?? "").localeCompare(b.r.start_date ?? "") : a.tag === "cx" ? -1 : 1));
  }, [rows, today]);

  const shareList = lists.share;
  const needle = q.trim().toLowerCase();
  const cur_list = (tab === "share" ? shareList : tab === "wait" ? lists.wait : tab === "shared" ? lists.shared : []).filter((r) => !needle || `${r.cities?.name ?? ""} ${r.program_name}`.toLowerCase().includes(needle));
  const pend = useRef("");
  useEffect(() => { setPage(0); setOpen(pend.current); pend.current = ""; }, [tab, q]);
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
    if (r) {
      const gone = r.status === "Cancelled" || r.status === "Postponed";
      pend.current = r.id; setOpen(r.id);
      setTab(gone || r.message_delivered_at ? "shared" : lists.share.includes(r) ? "share" : "wait");
      setQ(r.cities?.name ?? "");
    }
    try { sessionStorage.removeItem("sch.openreq"); } catch { /* nothing kept */ }
    setWant("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want, loading, rows]);
  const shown = cur_list.slice(page * size, page * size + size);

  const unshare = async (id: string) => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("creative_action", { p_request: id, p_action: "msg_undo", p_text: null, p_url: null, p_idx: null });
    if (error) setErr(error.message); else await load();
    setBusy(false);
  };
  const markShared = async (id: string) => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("creative_action", { p_request: id, p_action: "msg_delivered", p_text: null, p_url: null, p_idx: null });
    if (error) setErr(error.message); else await load();
    setBusy(false);
  };
  const saveContacts = async (id: string) => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("save_centre_contacts", { p_city: id, p_med_name: cf.mn, p_med_phone: cf.mp, p_pot_name: cf.pn, p_pot_phone: cf.pp });
    if (error) setErr(error.message); else { setCEdit(null); await load(); }
    setBusy(false);
  };
  const months = useMemo(() => {
    const out: { v: string; l: string }[] = []; const [y, m] = [Number(cur.slice(0, 4)), Number(cur.slice(5, 7))];
    for (let i = 0; i < 7; i++) { const t = new Date(Date.UTC(y, m - 1 + i, 1)); const v = `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`; out.push({ v, l: monthLbl(v) }); }
    return out;
  }, [cur]);
  const createCentral = async () => {
    if (!nf) return;
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("new_central_creative", { p_title: nf.title, p_program: nf.program, p_note: nf.note, p_send_to: nf.to, p_phone: nf.phone, p_month: nf.month, p_repeat: nf.repeat });
    if (error) setErr(error.message); else { setNf(null); await load(); }
    setBusy(false);
  };
  const stopSeries = async (id: string) => {
    if (!confirm("Stop repeating this every month? Requests already made stay.")) return;
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("stop_central_series", { p_id: id });
    if (error) setErr(error.message); else await load();
    setBusy(false);
  };

  if (!can) return <div className="card"><p className="sub">The Communication page is for the communication coordinator.</p></div>;

  const kpi = (v: number, t: string, sub: string, to: Tab, icon: string) => (
    <button key={t} className={`kpi cl${v ? "" : " zero"}${tab === to ? " on" : ""}`} onClick={() => setTab(to)}><Ic n={icon} /><b>{v}</b><span className="t">{t}</span><span className="sb">{sub}</span></button>
  );
  const tabs: [Tab, string, number | null][] = [["share", "Messages to deliver", shareList.length], ["wait", "Waiting for creatives", lists.wait.length], ["shared", "Messages delivered", lists.shared.length],
    ["central", "Central creatives", lists.central.filter((r) => !r.message_delivered_at).length], ["contacts", "Communication coordinators", null]];
  const msgTabs = tabs.filter(([k]) => k === "share" || k === "wait" || k === "shared");
  const inMsgs = tab === "share" || tab === "wait" || tab === "shared" || tab === "dash";
  const chips = (r: Row) => {
    const k = r.creative_state;
    return (
      <div className="rt2">
        {r.status !== "Central" && (() => { const c = reqChip(r.status, !!r.details?.webSubmittedAt); return <span className={`stc ${c.tone}`}><Ic n={c.icon} />{c.label}</span>; })()}
        {(() => { const c = creativeChip(k, "Being made"); return <span className={`stc ${c.tone}`}><Ic n={c.icon} />{c.label}</span>; })()}
      </div>
    );
  };
  const card = (r: Row, mode: Tab) => {
    const prog = baseName(r.program_name);
    const isOpen = open === r.id;
    const pm = [r.language, r.start_date && r.end_date && r.end_date !== r.start_date ? `${Math.round((Date.parse(r.end_date) - Date.parse(r.start_date)) / 864e5) + 1} days` : ""].filter(Boolean).join(" · ");
    const dt = r.message_delivered_at ? new Date(r.message_delivered_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";
    return (
      <div key={r.id} className={`rq ${prog === "Monthly Satsang" ? "SA" : "IE"} cmp${isOpen ? " sel" : ""}`}>
        <div className="top tg" role={mode === "share" ? "button" : undefined} tabIndex={mode === "share" ? 0 : undefined} onClick={() => mode === "share" && setOpen(isOpen ? "" : r.id)}>
          <Tile r={r} />
          <div className="mid">
            <div className="cen">{centreLabel(r)}</div>
            <div className="prog"><span className="pb"><i />{prog}</span>{pm && <span className="pm">{pm}</span>}</div>
            <div className="cwho" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
              {r.creative_assignee && mode !== "shared" && <span className="stc mu"><Ic n="person" />{r.creative_assignee}</span>}
              {mode === "shared" && dt && <span className="stc mu"><Ic n="check" />Message delivered {dt}</span>}
              {mode === "shared" && <button className="o sm" disabled={busy} onClick={() => unshare(r.id)}>Not delivered yet</button>}
              {mode === "wait" && r.creative_state === "Ready" && <span className="stc mu"><Ic n="clock" />Delivery after the web update</span>}
            </div>
          </div>
          {chips(r)}
        </div>
        {r.status !== "Central" && <VenueChange r={r as unknown as RequestRow} canChange={false} needs={[]} onDone={() => { void load(); }} />}
        {r.status !== "Central" && <ContactChange r={r as unknown as RequestRow} canChange={false} onDone={() => { void load(); }} />}
        {mode === "share" && isOpen && <ShareCard r={r} tpl={tplOf(r)} busy={busy} onShared={markShared} />}
      </div>
    );
  };
  const pager = <Pager total={cur_list.length} page={page} size={size} onPage={setPage} onSize={setSize} label="programs" />;
  const listCard = (empty: string) => (
    <div className="card rql">
      <div className="cardh" style={{ display: "block" }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search centre or program" aria-label="Search" style={{ width: "100%" }} />
        {q ? <div style={{ marginTop: 6 }}><a className="lk" href="#" onClick={(e) => { e.preventDefault(); setQ(""); }}>Clear filters</a></div> : null}
      </div>
      {pager}
      <div className="rqlist">{shown.map((r) => card(r, tab))}{!shown.length && <div className="sub" style={{ padding: 12 }}>{loading ? "Loading…" : empty}</div>}</div>
    </div>
  );

  const centralView = (
    <>
      <div className="card">
        <div className="cardh"><h2>Central creatives</h2><span className="sub">Creatives the team makes that no centre asked for, such as the upcoming Inner Engineering programs of the month.</span>
          {!nf && <button onClick={() => setNf({ title: "", program: "", note: "", to: "", phone: "", month: cur, repeat: false })}><Ic n="plus" />New central creative</button>}</div>
        {nf && (
          <div className="pn">
            <div className="f">
              <div><label className="lb" htmlFor="nc_t">Title</label><input id="nc_t" maxLength={80} value={nf.title} onChange={(e) => setNf({ ...nf, title: e.target.value })} placeholder="e.g. Upcoming Inner Engineering programs" /></div>
              <div><label className="lb" htmlFor="nc_m">Month</label><select id="nc_m" value={nf.month} onChange={(e) => setNf({ ...nf, month: e.target.value })}>{months.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}</select></div>
              <div><label className="lb" htmlFor="nc_p">Program (optional)</label><select id="nc_p" value={nf.program} onChange={(e) => setNf({ ...nf, program: e.target.value })}><option value="">None</option>{["Inner Engineering", "Monthly Satsang", "Hatha Yoga", "Guru Pooja", "Ashram Visit"].map((p) => <option key={p}>{p}</option>)}</select></div>
              <div><label className="lb" htmlFor="nc_to">Send to (name)</label><input id="nc_to" maxLength={60} value={nf.to} onChange={(e) => setNf({ ...nf, to: e.target.value })} /></div>
              <div><label className="lb" htmlFor="nc_ph">Send to (10-digit phone)</label><input id="nc_ph" inputMode="numeric" maxLength={10} value={nf.phone} onChange={(e) => setNf({ ...nf, phone: e.target.value })} /></div>
            </div>
            <label className="lb" htmlFor="nc_n">Note for the creative team (optional)</label>
            <textarea id="nc_n" rows={3} maxLength={500} value={nf.note} onChange={(e) => setNf({ ...nf, note: e.target.value })} />
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}><input type="checkbox" style={{ width: 18, height: 18, minHeight: 0 }} checked={nf.repeat} onChange={(e) => setNf({ ...nf, repeat: e.target.checked })} />Repeat every month</label>
            <div className="acts"><button disabled={busy || !nf.title.trim()} onClick={createCentral}>Create</button><button className="o" onClick={() => setNf(null)}>Cancel</button></div>
          </div>
        )}
      </div>
      <div className="card">
        <div className="cardh"><h2>Repeating every month</h2></div>
        {series.length === 0 ? <div className="sub">Nothing repeats yet. Tick “Repeat every month” when creating one.</div> : series.map((t) => (
          <div key={t.id} className="row" style={{ padding: "10px 0", borderTop: "1px solid var(--line)", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ minWidth: 0, flex: "1 1 220px" }}><b>{t.title}</b><div className="sub">{[t.program, t.send_to, t.last_month ? `last made ${monthLbl(t.last_month)}` : ""].filter(Boolean).join(" · ")}</div></div>
            {can && <button className="o s" disabled={busy} onClick={() => stopSeries(t.id)}>Stop repeating</button>}
          </div>
        ))}
      </div>
      <div className="card">
        <div className="cardh"><h2>This and coming months</h2><span className="sub">The creative team works on these from the Creatives page. When one is ready, share it from here.</span></div>
        <div className="rqlist">
          {lists.central.filter((r) => !r.message_delivered_at).map((r) => {
            const isOpen = open === r.id;
            return (
              <div key={r.id} className={`rq IE cmp${isOpen ? " sel" : ""}`}>
                <div className="top tg" role="button" tabIndex={0} onClick={() => setOpen(isOpen ? "" : r.id)}>
                  <Tile r={r} />
                  <div className="mid">
                    <div className="cen">{s(r.details?.title) || "Central creative"}</div>
                    <div className="prog">{s(r.details?.program) && <span className="pb"><i />{s(r.details?.program)}</span>}<span className="pm">{monthLbl((r.start_date ?? "").slice(0, 7))}</span></div>
                    {s(r.details?.note) && <div className="sub">{s(r.details?.note)}</div>}
                  </div>
                  {chips(r)}
                </div>
                {isOpen && (r.creative_state === "Ready" || r.creative_state === "Shared" ? <ShareCard r={r} tpl={undefined} busy={busy} onShared={markShared} /> : <div className="pn"><div className="sub">The creative is {r.creative_state ? (r.creative_state === "Review" ? "under review" : "being made") : "not started"}. It can be shared once it is approved. <Link className="lk2" href="/scheduling/creatives">Open the Creatives page</Link></div></div>)}
              </div>
            );
          })}
          {!lists.central.some((r) => !r.message_delivered_at) && <div className="sub">No central creatives are waiting.</div>}
        </div>
      </div>
    </>
  );

  const cl = cities.filter((c) => !needle || `${c.name} ${c.med_name ?? ""} ${c.pot_name ?? ""}`.toLowerCase().includes(needle));
  const contactsView = (
    <div className="card tw">
      <div className="cardh" style={{ display: "block" }}><h2>Communication coordinators</h2>
        <div className="sub">The two WhatsApp contacts for each centre. The share screen shows one button for each person.</div>
        <input style={{ width: "100%", marginTop: 8 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search centre or name" aria-label="Search" /></div>
      <Pager total={cl.length} page={page} size={size} onPage={setPage} onSize={setSize} label="centres" />
      <table className="stt"><thead><tr><th>Centre</th><th>Meditators</th><th>Potential meditators</th><th /></tr></thead>
        <tbody>
          {cl.slice(page * size, page * size + size).map((c) => (
            <Fragment key={c.id}>
              <tr>
                <td data-l="Centre"><b>{c.name}</b></td>
                <td data-l="Meditators">{c.med_name || c.med_phone ? <>{c.med_name}<div className="sub">{c.med_phone}</div></> : <span className="sub">not set</span>}</td>
                <td data-l="Potential meditators">{c.pot_name || c.pot_phone ? <>{c.pot_name}<div className="sub">{c.pot_phone}</div></> : <span className="sub">not set</span>}</td>
                <td style={{ textAlign: "right" }}><button className="o sm" onClick={() => { if (cEdit === c.id) setCEdit(null); else { setCEdit(c.id); setCf({ mn: c.med_name ?? "", mp: c.med_phone ?? "", pn: c.pot_name ?? "", pp: c.pot_phone ?? "" }); } }}>{cEdit === c.id ? "Close" : "Edit"}</button></td>
              </tr>
              {cEdit === c.id && (
                <tr className="xrow"><td colSpan={4}>
                  <div className="f">
                    <div><label className="lb" htmlFor="cf_mn">Meditators coordinator</label><input id="cf_mn" maxLength={60} value={cf.mn} onChange={(e) => setCf({ ...cf, mn: e.target.value })} /></div>
                    <div><label className="lb" htmlFor="cf_mp">Phone(s)</label><input id="cf_mp" inputMode="tel" maxLength={40} value={cf.mp} onChange={(e) => setCf({ ...cf, mp: e.target.value })} /></div>
                    <div><label className="lb" htmlFor="cf_pn">Potential meditators coordinator</label><input id="cf_pn" maxLength={60} value={cf.pn} onChange={(e) => setCf({ ...cf, pn: e.target.value })} /></div>
                    <div><label className="lb" htmlFor="cf_pp">Phone(s)</label><input id="cf_pp" inputMode="tel" maxLength={40} value={cf.pp} onChange={(e) => setCf({ ...cf, pp: e.target.value })} /></div>
                  </div>
                  <div className="sub">Two people can share a field: “Aparna / Manu” with “9526789699 / 9207918703”.</div>
                  <div className="acts"><button disabled={busy} onClick={() => saveContacts(c.id)}>Save contacts</button><button className="o" onClick={() => setCEdit(null)}>Cancel</button></div>
                </td></tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <div className="pghd"><h1>Communication</h1><div className="sub">Deliver the finished creatives and messages for Inner Engineering and Monthly Satsang to the centres and the meditator groups.</div></div>
      {slot && createPortal(
        <div className="inr" role="tablist">
          <button className={`tb${inMsgs ? " on" : ""}`} role="tab" aria-selected={inMsgs} onClick={() => setTab("share")}><Ic n="chart" />Dashboard</button>
          <button className={`tb${tab === "central" ? " on" : ""}`} role="tab" aria-selected={tab === "central"} onClick={() => setTab("central")}><Ic n="image" />Central creatives{lists.central.filter((r) => !r.message_delivered_at).length ? <i>{lists.central.filter((r) => !r.message_delivered_at).length}</i> : null}</button>
          <button className={`tb${tab === "contacts" ? " on" : ""}`} role="tab" aria-selected={tab === "contacts"} onClick={() => setTab("contacts")}><Ic n="person" />Communication coordinators</button>
        </div>, slot)}
      {inMsgs && (
        <>
          <div className="kpis" style={{ marginBottom: 12 }}>
            {kpi(shareList.length, "messages to deliver", "creative approved, web updated", "share", "chat")}
            {kpi(lists.wait.length, "waiting for creatives", "not ready to send yet", "wait", "clock")}
            {kpi(lists.shared.length, "messages delivered", "sent to centres and groups", "shared", "checkc")}
            {kpi(lists.central.filter((r) => !r.message_delivered_at).length, "central creatives", "made by the team", "central", "image")}
          </div>
          {attn.length > 0 && (
            <div className="card" style={{ marginBottom: 12 }}>
              <div className="cardh"><h2>Needs attention</h2><span className="sub">{attn.length} to look at</span></div>
              {attn.slice(0, 6).map((a, i) => {
                const head = <><b>{a.tag === "cx" ? "Cancelled" : "Venue changed"}</b> · {baseName(a.r.program_name)}, {centreLabel(a.r)}<span className="sub" style={{ display: "block" }}>{a.text}</span></>;
                const rowStyle = { display: "block", width: "100%", textAlign: "left" as const, height: "auto", minHeight: 0, padding: "8px 0", border: 0, borderTop: "1px solid var(--line)", borderRadius: 0, background: "transparent", color: "inherit" };
                // A cancellation is only a notice here: the request is no longer in the lists, so there is nothing to open.
                return a.tag === "cx"
                  ? <div key={`${a.r.id}${a.tag}${i}`} style={{ ...rowStyle, cursor: "default" }}>{head}</div>
                  : <button key={`${a.r.id}${a.tag}${i}`} type="button" onClick={() => { setTab(a.to); setQ(a.r.cities?.name ?? ""); }} style={rowStyle}>{head}</button>;
              })}
              {attn.length > 6 && <div className="sub" style={{ marginTop: 8 }}>And {attn.length - 6} more.</div>}
            </div>
          )}
          <div className="seg" role="tablist" style={{ flexWrap: "wrap", marginBottom: 10 }}>
            {msgTabs.map(([k, label, n]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{label}{n != null ? ` ${n}` : ""}</button>)}
          </div>
        </>
      )}
      {err && <div className="why" style={{ marginBottom: 8 }}><div>{err}</div></div>}
      {tab === "share" && listCard("No messages are waiting. A program shows here once its creative is approved and the web update is done.")}
      {tab === "wait" && listCard("Nothing is waiting for a creative.")}
      {tab === "shared" && listCard("No message has been delivered yet.")}
      {tab === "central" && centralView}
      {tab === "contacts" && contactsView}
    </>
  );
}
