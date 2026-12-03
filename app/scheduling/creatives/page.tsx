"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isoAddDays } from "@/lib/scheduling";
import { useMe } from "../MeContext";
import { Ic } from "../Icons";

type Link = { name: string; url: string; by?: string; added?: string };
type Row = {
  id: string; program_name: string; status: string; start_date: string | null; end_date: string | null; language: string | null;
  details: Record<string, unknown> | null; created_at: string;
  creative_state: "Assigned" | "Review" | "Ready" | "Shared" | null; creative_assignee: string | null; creative_links: Link[] | null;
  creative_requested_at: string | null; creative_delivered_at: string | null; cities: { name: string } | null;
};
type Key = "make" | "assigned" | "review" | "ready" | "shared" | "cx";

const KEYS: Key[] = ["make", "assigned", "review", "ready", "shared", "cx"];
const LABEL: Record<Key, string> = { make: "To make", assigned: "Assigned", review: "Under review", ready: "Ready to deliver", shared: "Delivered", cx: "Cancelled or postponed" };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PAGE = 10;
const COMM = ["Inner Engineering", "Monthly Satsang"];

const base = (n: string) => n.replace(/\s*\(Private institution\)\s*$/i, "");
const s = (v: unknown) => (v == null ? "" : String(v).trim());
const dm = (d: string | null) => { if (!d) return "Date to be decided"; const p = d.split("-"); return `${+p[2]} ${MON[+p[1] - 1]} ${p[0]}`; };
const range = (a: string | null, b: string | null) => (!a ? "Date to be decided" : !b || b === a ? dm(a) : `${dm(a)} to ${dm(b)}`);
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

function keyOf(r: Row): Key {
  if (r.status === "Cancelled" || r.status === "Postponed") return "cx";
  return r.creative_state === "Shared" ? "shared" : r.creative_state === "Ready" ? "ready" : r.creative_state === "Review" ? "review" : r.creative_state === "Assigned" ? "assigned" : "make";
}
function since(r: Row) {
  const from = r.creative_requested_at ?? r.created_at;
  const t0 = new Date(from).getTime();
  if (Number.isNaN(t0) || keyOf(r) === "cx") return "";
  const days = (ms: number) => { const n = Math.max(0, Math.floor(ms / 864e5)); return n < 1 ? "less than a day" : n === 1 ? "1 day" : `${n} days`; };
  if (r.creative_state === "Shared") return r.creative_delivered_at ? `Delivered in ${days(new Date(r.creative_delivered_at).getTime() - t0)}` : "";
  const n = Math.floor((Date.now() - t0) / 864e5);
  return `Requested ${n < 1 ? "today" : n === 1 ? "1 day ago" : `${n} days ago`}`;
}

export default function CreativesPage() {
  const me = useMe();
  const canMake = !!me?.roles.some((r) => r === "creative" || r === "admin");
  const canDeliver = canMake || !!me?.roles.includes("communication");
  const [rows, setRows] = useState<Row[]>([]);
  const [team, setTeam] = useState<string[]>([]);
  const [filter, setFilter] = useState<"all" | Key>("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [who, setWho] = useState("");
  const [ln, setLn] = useState({ name: "", url: "" });
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const [r, t] = await Promise.all([
      supabase.from("requests")
        .select("id, program_name, status, start_date, end_date, language, details, created_at, creative_state, creative_assignee, creative_links, creative_requested_at, creative_delivered_at, cities(name)")
        .in("status", ["Awaiting Web Update", "Web updated", "Cancelled", "Postponed"])
        .order("start_date", { ascending: true }),
      supabase.rpc("creative_team"),
    ]);
    if (r.error) setErr(r.error.message);
    setRows((r.data ?? []) as unknown as Row[]);
    setTeam(((t.data ?? []) as { name: string }[]).map((x) => x.name));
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
  const byPerson = useMemo(() => {
    const m = new Map<string, number>();
    mine.forEach((r) => { const k = keyOf(r); if (r.creative_assignee && (k === "assigned" || k === "review")) m.set(r.creative_assignee, (m.get(r.creative_assignee) ?? 0) + 1); });
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  }, [mine]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return mine.filter((r) => (filter === "all" || keyOf(r) === filter) && (!needle || `${r.cities?.name ?? ""} ${r.program_name}`.toLowerCase().includes(needle)));
  }, [mine, filter, q]);
  useEffect(() => { setPage(0); }, [filter, q]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const shown = list.slice(page * PAGE, page * PAGE + PAGE);

  const act = async (id: string, action: string, extra: { text?: string; url?: string; idx?: number } = {}) => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("creative_action", { p_request: id, p_action: action, p_text: extra.text ?? null, p_url: extra.url ?? null, p_idx: extra.idx ?? null });
    if (error) setErr(error.message);
    else { setNote(""); setLn({ name: "", url: "" }); await load(); }
    setBusy(false);
  };

  if (!canDeliver) return <div className="card"><p className="sub">The Creatives page is for the creative and communication teams.</p></div>;

  return (
    <div className="spg">
      <div className="pghd"><h1>Creatives</h1><div className="sub">Programs that are confirmed or web updated. Tap a program to assign it, add links, review it or mark it delivered.</div></div>

      <div className="kpis" style={{ marginBottom: 12 }}>
        <button className={`kpi cl${filter === "all" ? " on" : ""}`} onClick={() => setFilter("all")}><b>{mine.length}</b><small>All</small></button>
        {KEYS.map((k) => (
          <button key={k} className={`kpi cl${counts[k] ? "" : " zero"}${filter === k ? " on" : ""}`} onClick={() => setFilter(filter === k ? "all" : k)}><b>{counts[k]}</b><small>{LABEL[k]}</small></button>
        ))}
      </div>

      {byPerson.length > 0 && (
        <div className="card" style={{ marginBottom: 12 }}>
          <div className="sub" style={{ marginBottom: 6 }}>In progress, by person</div>
          <div className="chs">{byPerson.map(([n, c]) => <span key={n} className="chip">{n}: {c}</span>)}</div>
        </div>
      )}

      <div className="card" style={{ marginBottom: 12 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by centre or program" aria-label="Search" style={{ width: "100%" }} />
      </div>

      {err && <div className="card"><div className="why"><div>{err}</div></div></div>}
      {loading && <div className="card"><p className="sub">Loading…</p></div>}
      {!loading && shown.length === 0 && <div className="card"><p className="sub">Nothing here right now.</p></div>}

      {shown.map((r) => {
        const k = keyOf(r);
        const d = r.details ?? {};
        const prog = base(r.program_name);
        const links = r.creative_links ?? [];
        const isOpen = open === r.id;
        const end = r.end_date ?? r.start_date ?? today;
        const expired = isoAddDays(end, 1) < today;
        const editable = canMake && (k === "make" || k === "assigned");
        const viaComm = COMM.includes(prog);
        const to = viaComm ? { name: "", phone: s(d.contact1) } : { name: s(d.creativeName), phone: s(d.creativePhone) };
        const sc = k === "shared" ? "ok" : k === "ready" ? "in" : k === "cx" ? "mu" : "wa";
        return (
          <div className="card" key={r.id} style={{ marginBottom: 10 }}>
            <button className="o" style={{ all: "unset", cursor: "pointer", display: "block", width: "100%" }} onClick={() => { setOpen(isOpen ? null : r.id); setWho(r.creative_assignee ?? ""); setErr(null); }} aria-expanded={isOpen}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                <b>{r.cities?.name ?? ""}</b><span>·</span><span>{prog}{r.language ? ` · ${r.language}` : ""}</span>
                <span className={`stc ${sc}`}><Ic n="image" />{LABEL[k]}</span>
                {r.creative_assignee && k !== "shared" && k !== "cx" && <span className="stc mu"><Ic n="person" />{r.creative_assignee}</span>}
                {links.length > 0 && <span className="stc mu">{links.length} link{links.length === 1 ? "" : "s"}</span>}
              </div>
              <div className="sub" style={{ marginTop: 4 }}>{range(r.start_date, r.end_date)}{since(r) ? ` · ${since(r)}` : ""}</div>
            </button>

            {isOpen && (
              <div style={{ marginTop: 12, display: "grid", gap: 12 }}>
                <div className="ln"><Ic n="phone" /><div>
                  {to.phone ? <><span className="xk">{viaComm ? "The communication coordinator delivers this to the centre contact:" : "Send the finished creative to:"}</span> {to.name ? <b>{to.name} </b> : null}<b>{to.phone}</b></> : <span className="sub">No contact was given for delivery.</span>}
                </div></div>
                {s(d.note) && <div className="sub">Centre note: {s(d.note)}</div>}

                {canMake && !expired && k !== "cx" && k !== "shared" && (
                  <div>
                    <label className="lb" htmlFor={`who_${r.id}`}>{r.creative_assignee ? "Assigned to" : "Who will make this creative?"}</label>
                    <div className="acts" style={{ marginTop: 4 }}>
                      <select id={`who_${r.id}`} value={who} onChange={(e) => setWho(e.target.value)} disabled={busy}>
                        <option value="">Select a person</option>
                        {team.map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                      <button disabled={busy || !who || who === r.creative_assignee} onClick={() => act(r.id, "assign", { text: who })}>{r.creative_assignee ? "Reassign" : "Assign"}</button>
                    </div>
                  </div>
                )}

                <div>
                  <div className="lb">Links</div>
                  {expired ? <div className="sub">The creative links have expired.</div> : links.length === 0 ? <div className="sub">No links yet.</div> : (
                    <div style={{ display: "grid", gap: 6, marginTop: 4 }}>
                      {links.map((l, i) => (
                        <div key={i} className="ln"><Ic n="ext" /><div>
                          <a className="lk" href={l.url} target="_blank" rel="noreferrer">{l.name || "Creative"}</a>
                          {editable && <button className="o sm" style={{ marginLeft: 8 }} disabled={busy} onClick={() => act(r.id, "remove_link", { idx: i })}>Remove</button>}
                        </div></div>
                      ))}
                    </div>
                  )}
                  {editable && !expired && links.length < 12 && (
                    <div className="acts" style={{ marginTop: 8 }}>
                      <input value={ln.name} onChange={(e) => setLn({ ...ln, name: e.target.value })} placeholder="Name (optional)" aria-label="Link name" maxLength={100} />
                      <input value={ln.url} onChange={(e) => setLn({ ...ln, url: e.target.value })} placeholder="Paste the Google Drive link" aria-label="Link" />
                      <button disabled={busy || !ln.url.trim()} onClick={() => act(r.id, "add_link", { text: ln.name, url: ln.url.trim() })}>Add link</button>
                    </div>
                  )}
                </div>

                <div className="acts">
                  {editable && <button disabled={busy || links.length === 0} onClick={() => act(r.id, "review")}>Send for review</button>}
                  {canMake && k === "review" && <button disabled={busy} onClick={() => act(r.id, "ready")}>Approve, ready to deliver</button>}
                  {canMake && (k === "review" || k === "ready") && <button className="o" disabled={busy} onClick={() => act(r.id, "reopen")}>Reopen</button>}
                  {canDeliver && k === "ready" && <button disabled={busy} onClick={() => act(r.id, "shared")}>Mark delivered</button>}
                </div>
                {canMake && k === "review" && (
                  <div>
                    <label className="lb" htmlFor={`n_${r.id}`}>Ask for changes</label>
                    <div className="acts" style={{ marginTop: 4 }}>
                      <input id={`n_${r.id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What needs to change?" maxLength={300} />
                      <button className="o" disabled={busy || !note.trim()} onClick={() => act(r.id, "changes", { text: note.trim() })}>Send back</button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}

      {list.length > PAGE && (
        <div className="acts" style={{ justifyContent: "center", marginTop: 8 }}>
          <button className="o" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="sub">Page {page + 1} of {pages}</span>
          <button className="o" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}
