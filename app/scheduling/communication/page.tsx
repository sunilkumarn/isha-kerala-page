"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useNavBadges } from "../NavBadges";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { loadOnline } from "@/lib/onlinePrograms";
import { dateLabel, creativeReworking, isoAddDays, liveCreativeLinks } from "@/lib/scheduling";
import { fillMessage, messageContext, type MsgRequest, type Variant } from "@/lib/messageTags";
import { commItem, commList, type CardRequest, type CommItem, type MsgTemplate, type MsgVersion } from "@/lib/messageVersions";
import WaText from "../WaText";
import CommRow from "./CommRow";
import { useMe } from "../MeContext";
import { Ic } from "../Icons";
import { baseName } from "../RequestPanel";
import { DetailBack, useDetailScreen } from "../useDetailScreen";
import VenueChange from "../VenueChange";
import ContactChange from "../ContactChange";
import Pager, { usePageSize } from "../Pager";
import { cancelNoticeOf, centreLabel, creativeChip, markOnline, reqChip, venueChangeOf, type RequestRow } from "@/lib/scheduling";
import { persons, nums, waNum } from "../Contact";

type Link2 = { name: string; url: string };
type City = { name: string; med_name: string | null; med_phone: string | null; pot_name: string | null; pot_phone: string | null };
type Row = {
  id: string; city_id?: string; program_name: string; status: string; start_date: string | null; end_date: string | null; language: string | null;
  details: Record<string, unknown> | null; created_at: string; creative_state: "Assigned" | "Review" | "Ready" | "Shared" | null;
  creative_links: Link2[] | null; creative_requested_at: string | null; creative_delivered_at: string | null; message_delivered_at: string | null; message_delivered_by_name?: string | null; creative_changes?: { after_delivery?: boolean }[] | null; creative_assignee: string | null; message_version_id?: string | null; message_detached?: boolean | null;
  cities: City | null; venues: { name: string; name_ml: string | null; address: string | null; address_ml: string | null; pincode?: string | null; google_maps_url?: string | null } | null;
};
type Series = { id: string; title: string; program: string | null; note: string | null; send_to: string | null; send_phone: string | null; last_month: string | null };
type CityRow = { id: string; name: string; med_name: string | null; med_phone: string | null; pot_name: string | null; pot_phone: string | null };
type Tab = "share" | "wait" | "delivered" | "central";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const s = (v: unknown) => (v == null ? "" : String(v).trim());
const ymd = (d: string) => d.split("-").map(Number);
const wd = (d: string) => { const [y, m, dd] = ymd(d); return DAY[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]; };
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const monthLbl = (ym: string) => `${MONTH[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const isCentral = (r: Row) => r.status === "Central" && r.details?.kind !== "custom";   // a custom creative request from a centre is not a central creative
const liveLinks = (r: Row) => liveCreativeLinks(r, todayIso());

function Tile({ r }: { r: Row }) {
  if (r.start_date && isCentral(r)) { const a = ymd(r.start_date); return <div className="tile"><b>{MON[a[1] - 1]}</b><div className="d"><Ic n="image" /></div><div className="w">{a[0]}</div></div>; }
  const l = dateLabel(r.start_date, r.end_date);   // the one date label (lib/scheduling): one day is one date, never "3–3"
  return <div className="tile">{l.head && <b>{l.head}</b>}<div className={`d${l.cross ? " x" : ""}`}>{l.day}</div><div className="w">{l.wday || "\u00a0"}</div></div>;
}

/** A request's filled message (lib/messageTags), for Copy and the preview. */
const filledText = (r: Row, body: string, language: string) => fillMessage(body, messageContext(r as unknown as MsgRequest), language).text;

/** Central creatives: send the creative links and a short line to the person who asked, then mark it delivered. */
function ShareCard({ r, busy, onShared }: { r: Row; busy: boolean; onShared: (id: string) => void }) {
  const links = liveLinks(r);
  const central = isCentral(r);
  const base = `${s(r.details?.title)} (${monthLbl(s(r.details?.month) || (r.start_date ?? "").slice(0, 7))}):`;
  const [text, setText] = useState(base);
  const [sent, setSent] = useState<Record<string, boolean>>({});
  const [who, setWho] = useState(0);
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
  return (
    <div className="pn shr">
      <>
      {links.length === 0 && <div className="why"><div>The creative links have expired, so only the message is sent.</div></div>}

      <div className="shh"><b>Send to</b>
        {people.length === 0
          ? <span className="sub">No WhatsApp number is set. {central ? "" : "Add the centre or meditators coordinator under People, Centre communication."}</span>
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
      {!central && !c?.med_phone && !direct && <div className="sub">No contacts are set for {c?.name ?? "this centre"}. Add them under People, Centre communication.</div>}
      </>
    </div>
  );
}

function CommunicationInner() {
  const me = useMe();
  const can = !!me?.roles.some((r) => r === "communication" || r === "admin");
  const [tab, setTab] = useState<Tab>("share");
  // Dashboard and Central creatives are the menu's sub-bar (lib/navTree): the address says which one is open (?tab=central).
  const router = useRouter();
  const sp = useSearchParams();
  const centralOpen = sp.get("tab") === "central";
  useEffect(() => { setTab((t) => (centralOpen ? "central" : t === "central" ? "share" : t)); }, [centralOpen]);   // the start of the area's sub-bar row when it has one
  const [rows, setRows] = useState<Row[]>([]);
  const [tpls, setTpls] = useState<MsgTemplate[]>([]);
  const [mvers, setMvers] = useState<MsgVersion[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [tracked, setTracked] = useState<Set<string>>(new Set());   // programs whose message delivery is marked
  const [coords, setCoords] = useState<{ city_id: string; name: string | null; phone: string | null }[]>([]);   // centre coordinators (Settings, Centres)
  const [phone, setPhone] = useState(false);   // below 720px: card rows, and the Creative menu as a bottom sheet
  useEffect(() => { const m = window.matchMedia("(max-width:719px)"); const f = () => setPhone(m.matches); f(); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  const [series, setSeries] = useState<Series[]>([]);
  const [cities, setCities] = useState<CityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState("");
  const closeDetail = useDetailScreen(open, setOpen);
  const [page, setPage] = useState(0);
  const [q, setQ] = useState("");
  const [cEdit, setCEdit] = useState<string | null>(null);
  const [cf, setCf] = useState({ mn: "", mp: "", pn: "", pp: "" });
  const [nf, setNf] = useState<{ title: string; program: string; note: string; to: string; phone: string; month: string; repeat: boolean } | null>(null);
  const [size, setSize] = usePageSize();

  const load = useCallback(async () => {
    await supabase.rpc("spawn_central_creatives");
    const [r, t, sr, c, mt, ps, cp, on] = await Promise.all([
      supabase.from("requests")
        .select("id, city_id, program_name, status, start_date, end_date, language, details, created_at, creative_state, creative_links, creative_requested_at, creative_delivered_at, message_delivered_at, creative_assignee, creative_changes, message_version_id, message_detached, message_delivered_by_name, cities(name, name_ml, med_name, med_phone, pot_name, pot_phone), venues(name, name_ml, address, address_ml, pincode, google_maps_url)")
        .in("status", ["Awaiting Web Update", "Web updated", "Central", "Cancelled", "Postponed"]).order("start_date", { ascending: true }).limit(1500),
      supabase.from("message_templates").select("id, program_name, label_id, language, versioning, active_version, active").eq("active", true),
      supabase.from("central_series").select("id, title, program, note, send_to, send_phone, last_month").eq("active", true).order("title"),
      supabase.from("cities").select("id, name, med_name, med_phone, pot_name, pot_phone").order("name").limit(500),
      supabase.from("plan_labels").select("id, program_name, days, language, label").not("program_name", "is", null),
      supabase.from("program_setup").select("name, track_delivery"),   // which programs track delivery of their message (sql/180)
      supabase.from("centre_people").select("city_id, name, phone").eq("kind", "coordinator"),   // each centre's coordinator(s), for Send message (sql/184)
      loadOnline(),
    ]);
    const e = r.error ?? t.error ?? sr.error ?? c.error ?? mt.error ?? ps.error ?? cp.error;
    setCoords((cp.data ?? []) as { city_id: string; name: string | null; phone: string | null }[]);
    setTracked(new Set(((ps.data ?? []) as { name: string; track_delivery: boolean }[]).filter((x) => x.track_delivery).map((x) => x.name)));
    if (e) setErr(e.message);
    setRows(markOnline(((r.data ?? []) as unknown as Row[]).filter((x) => x.details?.kind !== "custom"), on));
    // One store of messages (Settings, Messages): per program, variant and language.
    const ts = (t.data ?? []) as MsgTemplate[];
    setTpls(ts);
    // Every version: only approved ones are ever used, the others say why a message is not ready yet.
    const mv = ts.length ? await supabase.from("message_versions").select("id, template_id, version, period, body, status").in("template_id", ts.map((x) => x.id)) : { data: [] };
    setMvers((mv.data ?? []) as MsgVersion[]);
    setVariants((mt.data ?? []) as Variant[]);
    setSeries((sr.data ?? []) as Series[]);
    setCities((c.data ?? []) as CityRow[]);
    setLoading(false);
  }, []);
  useEffect(() => { if (can) load(); else setLoading(false); }, [can, load]);

  const today = todayIso();
  const cur = today.slice(0, 7);
  // Each request's MESSAGE item (lib/messageVersions commItem): the creative never holds it back; a ready message stays until the event ends.
  const items = useMemo(() => {
    const m = new Map<string, CommItem>();
    const store = { templates: tpls, versions: mvers };
    rows.forEach((r) => {
      if (isCentral(r) || r.status === "Cancelled" || r.status === "Postponed") return;
      const it = commItem(r as unknown as CardRequest, store, variants, today, (body, lang) => fillMessage(body, messageContext(r as unknown as MsgRequest), lang).ready);
      if (it) m.set(r.id, it);
    });
    return m;
  }, [rows, tpls, mvers, variants, today]);
  const lists = useMemo(() => {
    const live = rows.filter((r) => r.status !== "Cancelled" && r.status !== "Postponed");
    const soonest = (a: Row, b: Row) => (a.start_date ?? "9999").localeCompare(b.start_date ?? "9999");
    const where = (r: Row) => { const it = items.get(r.id); return it ? commList(it, tracked.has(baseName(r.program_name)), !!r.message_delivered_at) : null; };
    const of = (k: ReturnType<typeof commList>) => live.filter((r) => where(r) === k).sort(soonest);
    return { share: of("ready"), wait: of("wait"), delivered: of("delivered").sort((a, b) => (b.message_delivered_at ?? "").localeCompare(a.message_delivered_at ?? "")),
      past: of("past").reverse(), central: live.filter(isCentral) };
  }, [rows, items, tracked]);
  useNavBadges({ "/scheduling/communication?tab=central": lists.central.filter((r) => !r.message_delivered_at).length });   // the Central creatives tab's count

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
        if (cc) { if ((cc.tell ?? []).includes("comm") && (r.end_date ?? r.start_date ?? today) >= today) out.push({ r, tag: "cx", text: `Tell the centre and groups it is cancelled.${why ? ` Reason: ${why}` : ""}`, to: "share" }); return; }
        // its message was ready, so the centre and groups may have it: tell them (the card rule, as if it were still Web updated)
        if ((r.end_date ?? r.start_date ?? today) >= since && commItem({ ...(r as unknown as CardRequest), status: "Web updated" }, { templates: tpls, versions: mvers }, variants, today, () => true)?.list === "ready")
          out.push({ r, tag: "cx", text: `Tell the centre and groups it is cancelled.${why ? ` Reason: ${why}` : ""}`, to: "share" });
        return;
      }
      const vch = venueChangeOf(r as unknown as RequestRow);
      if ((r.end_date ?? r.start_date ?? today) < today || !vch || vch.acks?.comm) return;
      if (!items.has(r.id)) return;
      const sent = !!r.message_delivered_at && tracked.has(baseName(r.program_name));
      out.push({ r, tag: "venue", text: sent ? "The venue changed after the message was delivered. Copy it again and send it." : items.get(r.id)?.list === "ready" ? "The message now has the new venue. Copy it again and tell the centre and groups." : "The message will use the new venue.",
        to: sent ? "delivered" : items.get(r.id)?.list === "ready" ? "share" : "wait" });
    });
    return out.sort((a, b) => (a.tag === b.tag ? (a.r.start_date ?? "").localeCompare(b.r.start_date ?? "") : a.tag === "cx" ? -1 : 1));
  }, [rows, today, items, tpls, mvers, variants, tracked]);

  const shareList = lists.share;
  const needle = q.trim().toLowerCase();
  const [fc, setFc] = useState("");   // centre filter
  const [fp, setFp] = useState("");   // program filter
  const [past, setPast] = useState(false);
  const pick = (r: Row) => (!needle || `${r.cities?.name ?? ""} ${r.program_name}`.toLowerCase().includes(needle)) && (!fc || r.cities?.name === fc) && (!fp || baseName(r.program_name) === fp);
  const cur_list = (past ? lists.past : tab === "share" ? shareList : tab === "wait" ? lists.wait : tab === "delivered" ? lists.delivered : []).filter(pick);
  const inList = [...lists.share, ...lists.wait, ...lists.delivered, ...lists.past];
  const centreOpts = [...new Set(inList.map((r) => r.cities?.name ?? "").filter(Boolean))].sort();
  const progOpts = [...new Set(inList.map((r) => baseName(r.program_name)))].sort();
  const pend = useRef("");
  useEffect(() => { setPage(0); setOpen(pend.current); pend.current = ""; }, [tab, q, fc, fp, past]);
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
      setTab(lists.delivered.includes(r) ? "delivered" : gone || lists.share.includes(r) ? "share" : "wait");
      setQ(r.cities?.name ?? "");
    }
    try { sessionStorage.removeItem("sch.openreq"); } catch { /* nothing kept */ }
    setWant("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want, loading, rows]);
  const shown = cur_list.slice(page * size, page * size + size);

  // Mark as delivered / Undo (programs that track delivery): one call, who and when kept with the request.
  const setDelivered = async (id: string, on: boolean) => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("set_message_delivered", { p_request: id, p_on: on });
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

  // The numbers card, as on Overview and Creatives.
  const stat = (v: number, t: string, sub: string, to: Tab, cls: string) => (
    <button key={t} type="button" className={`ovs ${cls}${v ? "" : " zero"}`} onClick={() => (to === "central" ? router.push("/scheduling/communication?tab=central") : setTab(to))}><span className="ovn">{v}</span><span className="ovl">{t}</span><span className="ovsb">{sub}</span></button>
  );
  const bar = ([[shareList.length, "s1"], [lists.wait.length, "s2"], [lists.delivered.length, "s3"]] as [number, string][]).filter(([n]) => n > 0);
  const barTotal = bar.reduce((n, [v]) => n + v, 0);
  const tabs: [Tab, string, number][] = [["share", "To deliver", shareList.length], ["wait", "Not ready yet", lists.wait.length], ["delivered", "Delivered", lists.delivered.length]];
  const inMsgs = tab === "share" || tab === "wait" || tab === "delivered";
  const chips = (r: Row) => {
    const k = r.creative_state;
    return (
      <div className="rt2">
        {r.status !== "Central" && (() => { const c = reqChip(r.status, !!r.details?.webSubmittedAt); return <span className={`stc ${c.tone}`}><Ic n={c.icon} />{c.label}</span>; })()}
        {(() => { const c = creativeChip(k, "Being made"); return <span className={`stc ${c.tone}`}><Ic n={c.icon} />{c.label}</span>; })()}
      </div>
    );
  };
  // One row per request (CommRow): one quiet status line, and Copy message / Creative / Mark delivered on the right.
  const card = (r: Row) => {
    const prog = baseName(r.program_name);
    const isOpen = open === r.id;
    const it = items.get(r.id);
    const days = r.start_date && r.end_date && r.end_date !== r.start_date ? `${Math.round((Date.parse(r.end_date) - Date.parse(r.start_date)) / 864e5) + 1} days` : "";
    const text = it?.list === "ready" && it.version ? filledText(r, it.version.body, it.language) : "";
    const links = (r.creative_state === "Ready" || r.creative_state === "Shared") ? liveLinks(r) : [];
    const track = tracked.has(prog);
    const done = track && !!r.message_delivered_at;
    const when = r.message_delivered_at ? new Date(r.message_delivered_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "";
    const status: (string | { clock: true; text: string })[] = [];
    // Phones: one short line. What the open tab already says is left out: every message to deliver (or delivered) is Web updated and
    // ready, and one still waiting for the web update gives that as its reason.
    const inTab = phone && !past;
    const known = inTab && (tab === "share" || tab === "delivered" || (!!it?.why && r.status !== "Web updated"));
    if (r.status !== "Central" && !known) status.push(reqChip(r.status, !!r.details?.webSubmittedAt).label);
    // Who the message goes to: always the centre's coordinator(s) from Settings, Centres, whoever raised the request.
    const people = coords.filter((x) => x.city_id === r.city_id).flatMap((x) => persons(x.name, x.phone));
    const contacts = people.filter((x) => x.name || x.phones.length).map((x) => ({ name: x.name || "Coordinator", phone: x.phones[0] ?? "" }));
    if (done && inTab) status.push([r.message_delivered_by_name ? `By ${r.message_delivered_by_name}` : "", when].filter(Boolean).join(" · "));
    else if (done) status.push(`Delivered${r.message_delivered_by_name ? ` by ${r.message_delivered_by_name}` : ""}${when ? ` · ${when}` : ""}`);
    else if (it?.list === "ready" && !inTab) status.push(track ? "Message ready" : "Approved");
    if (track && it?.list === "ready" && contacts.length) status.push(`Coordinator: ${contacts.map((x) => x.name).join(", ")}`);
    else if (it?.list === "past") status.push("Event ended");
    else if (it?.why) status.push({ clock: true, text: it.why });
    // a delivered creative sent back for changes is not ready again until it is approved again; the message keeps its own status
    if (creativeReworking(r)) status.push({ clock: true, text: "Creative not ready yet" }, "Being reworked");
    else if (r.creative_state === "Shared") status.push("Creative delivered");
    else if (r.creative_state === "Ready") status.push("Creative ready");
    else if (r.creative_state || track) status.push({ clock: true, text: "Creative pending" });
    if (r.creative_assignee && !phone) status.push(r.creative_assignee);   // phones: who makes it is on the Creatives page
    return (
      <CommRow key={r.id} id={r.id} stripe={prog === "Monthly Satsang" ? "SA" : "IE"} centre={centreLabel(r)} program={prog} meta={[r.language, days].filter(Boolean).join(" · ")}
        start={r.start_date} end={r.end_date} status={status} links={links} text={text} tracked={track} contacts={contacts} delivered={done} busy={busy} open={isOpen} phone={phone}
        onToggle={() => setOpen(isOpen ? "" : r.id)} onDeliver={() => void setDelivered(r.id, true)} onUndo={() => void setDelivered(r.id, false)}>
        {r.status !== "Central" && <VenueChange r={r as unknown as RequestRow} canChange={false} needs={[]} onDone={() => { void load(); }} />}
        {r.status !== "Central" && <ContactChange r={r as unknown as RequestRow} canChange={false} onDone={() => { void load(); }} />}
        {isOpen && (
          <div className="pn cmpv">
            {isOpen && <DetailBack onBack={closeDetail} />}
            {text ? <div className="anmt" lang={it?.language === "Malayalam" ? "ml" : undefined}><WaText text={text} /></div>
              : <div className="sub">{it?.why ?? (it?.list === "past" ? "The event has ended." : "No message for this program.")}</div>}
          </div>
        )}
      </CommRow>
    );
  };
  const pager = <Pager total={cur_list.length} page={page} size={size} onPage={setPage} onSize={setSize} label="programs" />;
  const listCard = (empty: string) => (
    <div className="card rql">
      <div className="cardh cmflt">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search centre or program" aria-label="Search" />
        <select value={fc} onChange={(e) => setFc(e.target.value)} aria-label="Centre"><option value="">All centres</option>{centreOpts.map((c) => <option key={c}>{c}</option>)}</select>
        <select value={fp} onChange={(e) => setFp(e.target.value)} aria-label="Program"><option value="">All programs</option>{progOpts.map((c) => <option key={c}>{c}</option>)}</select>
        <label className="cmpast"><input type="checkbox" checked={past} onChange={(e) => setPast(e.target.checked)} />Show past</label>
        {(q || fc || fp) ? <a className="lk" href="#" onClick={(e) => { e.preventDefault(); setQ(""); setFc(""); setFp(""); }}>Clear filters</a> : null}
      </div>
      {pager}
      <div className="rqlist">{shown.map((r) => card(r))}{!shown.length && <div className="sub" style={{ padding: 12 }}>{loading ? "Loading…" : empty}</div>}</div>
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
                  {isOpen ? <DetailBack onBack={closeDetail} /> : null}
                  <Tile r={r} />
                  <div className="mid">
                    <div className="cen">{s(r.details?.title) || "Central creative"}</div>
                    <div className="prog">{s(r.details?.program) && <span className="pb"><i />{s(r.details?.program)}</span>}<span className="pm">{monthLbl((r.start_date ?? "").slice(0, 7))}</span></div>
                    {s(r.details?.note) && <div className="sub">{s(r.details?.note)}</div>}
                  </div>
                  {chips(r)}
                </div>
                {isOpen && (r.creative_state === "Ready" || r.creative_state === "Shared" ? <ShareCard r={r} busy={busy} onShared={markShared} /> : <div className="pn"><div className="sub">The creative is {r.creative_state ? (r.creative_state === "Review" ? "under review" : "being made") : "not started"}. It can be shared once it is approved. <Link className="lk2" href="/scheduling/creatives">Open the Creatives page</Link></div></div>)}
              </div>
            );
          })}
          {!lists.central.some((r) => !r.message_delivered_at) && <div className="sub">No central creatives are waiting.</div>}
        </div>
      </div>
    </>
  );

  return (
    <>
      <div className="pghd"><h1>Communication</h1><div className="sub">Copy each program&apos;s announcement message once it is ready, and the creative links when the creative is ready.</div></div>
      {inMsgs && (
        <>
          <div className="card ovc cmk" style={{ marginBottom: 12 }}>
            <div className="cardh"><h2>Announcements</h2><span className="sub">Select a number to see that list</span></div>
            <div className="ovst">
              {stat(shareList.length, "To deliver", "web updated, approved message", "share", "s1")}
              {stat(lists.wait.length, "Not ready yet", "the reason is on each one", "wait", "s2")}
              {stat(lists.delivered.length, "Delivered", "marked by the team", "delivered", "s3")}
              {stat(lists.central.filter((r) => !r.message_delivered_at).length, "Central creatives", "made by the team", "central", "s4")}
            </div>
            {barTotal > 0 && <div className="ovseg3" aria-hidden="true">{bar.map(([n, c]) => <i key={c} className={c} style={{ width: `${(n / barTotal) * 100}%` }} />)}</div>}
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
          <div className="seg cmtabs" role="tablist" style={{ flexWrap: "wrap", marginBottom: 10 }}>
            {tabs.map(([k, label, n]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{label}{n != null ? ` ${n}` : ""}</button>)}
          </div>
        </>
      )}
      {err && <div className="why" style={{ marginBottom: 8 }}><div>{err}</div></div>}
      {tab === "share" && listCard(past ? "No past programs." : "No message is ready. A program shows here once it is Web updated and its message is approved.")}
      {tab === "wait" && listCard(past ? "No past programs." : "Every message is ready.")}
      {tab === "delivered" && listCard(past ? "No past programs." : "No message is marked delivered yet.")}
      {tab === "central" && centralView}
    </>
  );
}

export default function CommunicationPage() {
  return <Suspense fallback={null}><CommunicationInner /></Suspense>;
}
