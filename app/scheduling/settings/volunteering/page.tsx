"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { csvCell } from "@/lib/website";
import Pager, { usePageSize, useUrlState } from "../../Pager";
import { CardH, SetPage } from "../../SetPage";

type V = { id: string; full_name: string; mobile_number: string; whatsapp_number: string | null; email: string | null; local_center: string | null; areas_of_interest: string[] | null; availability: string | null; notes: string | null; status: string; created_at: string };
const STATUS = ["New", "Contacted", "Active", "Archived"];
const day = (t: string) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function VolunteeringPage() {
  const [all, setAll] = useState<V[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [u, setU, clearU, filtered] = useUrlState({ q: "", c: "", s: "", p: "0" });
  const [size, setSize] = usePageSize();
  const page = Number(u.p) || 0;

  const load = useCallback(async () => {
    const out: V[] = [];
    for (let from = 0; ; from += 1000) {   // the database returns at most 1000 rows at a time
      const r = await supabase.from("volunteering_interests").select("id, full_name, mobile_number, whatsapp_number, email, local_center, areas_of_interest, availability, notes, status, created_at").order("created_at", { ascending: false }).order("id").range(from, from + 999);
      if (r.error) { setMsg(r.error.message); break; }
      out.push(...((r.data ?? []) as V[]));
      if ((r.data ?? []).length < 1000) break;
    }
    setAll(out);
  }, []);
  useEffect(() => { load(); }, [load]);

  const centres = useMemo(() => [...new Set((all ?? []).map((v) => v.local_center).filter((x): x is string => !!x))].sort(), [all]);
  const rows = useMemo(() => {
    const t = u.q.trim().toLowerCase();
    return (all ?? []).filter((v) => (!u.c || v.local_center === u.c) && (!u.s || v.status === u.s) && (!t || `${v.full_name} ${v.mobile_number} ${v.email ?? ""} ${v.local_center ?? ""}`.toLowerCase().includes(t)));
  }, [all, u.q, u.c, u.s]);

  const mark = async (v: V, status: string) => {
    setBusy(v.id);
    const r = await supabase.from("volunteering_interests").update({ status }).eq("id", v.id).select("id");
    setBusy(null);
    if (r.error || !(r.data ?? []).length) return setMsg(r.error?.message ?? "Nothing was saved.");
    setMsg(null); setAll((x) => (x ?? []).map((y) => (y.id === v.id ? { ...y, status } : y)));
  };
  const csv = () => {
    const head = ["Name", "Mobile", "WhatsApp", "Email", "Centre", "Areas of interest", "Availability", "Notes", "Status", "Sent on"];
    const body = rows.map((v) => [v.full_name, v.mobile_number, v.whatsapp_number, v.email, v.local_center, (v.areas_of_interest ?? []).join("; "), v.availability, v.notes, v.status, new Date(v.created_at).toLocaleString("en-IN")]);
    const url = URL.createObjectURL(new Blob(["\ufeff" + [head, ...body].map((r) => r.map((c) => csvCell(c ?? "")).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "volunteering-interest.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <SetPage title="Volunteering interest" sub="People who filled in the volunteering form on the public website.">
      <div className="card tw">
        <CardH title="People" act={rows.length ? <button className="o" onClick={csv}>Download list</button> : undefined} />
        <div className="filt" style={{ margin: "0 0 8px" }}>
          <div><label htmlFor="viq">Search</label><input id="viq" value={u.q} placeholder="Search name, phone, email or centre" onChange={(e) => setU({ q: e.target.value, p: "0" })} /></div>
          <div><label htmlFor="vic">Centre</label><select id="vic" value={u.c} onChange={(e) => setU({ c: e.target.value, p: "0" })}><option value="">All centres</option>{centres.map((c) => <option key={c}>{c}</option>)}</select></div>
          <div><label htmlFor="vis">Status</label><select id="vis" value={u.s} onChange={(e) => setU({ s: e.target.value, p: "0" })}><option value="">All</option>{STATUS.map((s) => <option key={s}>{s}</option>)}</select></div>
          {filtered && <div style={{ alignSelf: "end" }}><a className="lk" href="#" onClick={(e) => { e.preventDefault(); clearU(); }}>Clear filters</a></div>}
        </div>
        {msg && <div className="sub" role="alert">{msg}</div>}
        {all && <Pager total={rows.length} page={page} size={size} onPage={(n) => setU({ p: String(n) })} onSize={setSize} label="people" />}
        {all === null ? <p className="sub">Loading…</p> : rows.length === 0 ? <p className="sub">{all.length ? "No one matches." : "No one has filled in the form yet."}</p> : (
          <table className="stt">
            <thead><tr><th>Name</th><th>Phone</th><th>Centre</th><th>Interested in</th><th>Status</th></tr></thead>
            <tbody>
              {rows.slice(page * size, page * size + size).map((v) => (
                <tr key={v.id}>
                  <td data-l="Name">{v.full_name}<div className="sub">{day(v.created_at)}</div></td>
                  <td data-l="Phone">{v.mobile_number}{v.whatsapp_number && v.whatsapp_number !== v.mobile_number ? <div className="sub">WhatsApp {v.whatsapp_number}</div> : null}{v.email ? <div className="sub">{v.email}</div> : null}</td>
                  <td data-l="Centre">{v.local_center}</td>
                  <td data-l="Interested in">{(v.areas_of_interest ?? []).join(", ") || <span className="sub">not said</span>}{v.availability ? <div className="sub">{v.availability}</div> : null}{v.notes ? <div className="sub">{v.notes}</div> : null}</td>
                  <td data-l="Status"><select aria-label={`Status for ${v.full_name}`} disabled={busy === v.id} value={v.status} onChange={(e) => mark(v, e.target.value)}>{STATUS.map((s) => <option key={s}>{s}</option>)}</select></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </SetPage>
  );
}
