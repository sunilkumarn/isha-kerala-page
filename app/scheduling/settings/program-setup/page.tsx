"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import Pager, { usePageSize, useUrlState } from "../../Pager";
import { supabase } from "@/lib/supabase";
import { isAdmin, isCreativeCoordinator } from "@/lib/scheduling";
import { useMe } from "../../MeContext";
import { CardH, SetPage } from "../../SetPage";
import { invalidate } from "@/lib/refcache";

type P = { name: string; active: boolean; conducted_by: string | null; fee: string | null; assignment: string | null; internal_portal: boolean; program_id: string | number | null; form_group?: string | null; sort_order?: number | null; custom_creatives?: boolean; custom_items?: string[] };
type Pub = { id: string | number; name: string };

const base = (n: string) => n.replace(/ \(Private institution\)$/, "");
const web = (p: P) => (p.conducted_by === "Per request" ? "Per request" : p.conducted_by === "Ashram" ? "Ashram" : p.conducted_by === "Centre" ? "Centre" : "Per request");

/** The list only shows how each program is set up. Everything is changed on the edit page. */
export default function ProgramSetupList() {
  const me = useMe();
  const ed = isAdmin(me);
  const creativeOnly = !ed && isCreativeCoordinator(me);   // sees the program names and custom creatives only
  const router = useRouter();
  const [rows, setRows] = useState<P[]>([]);
  const [pub, setPub] = useState<Pub[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [u, setU, clearU, filtered] = useUrlState({ g: "", q: "", l: "", p: "0" });
  const [size, setSize] = usePageSize();
  const page = Number(u.p) || 0;

  const load = useCallback(async () => {
    invalidate("ps-");   // the other pages keep program setup in memory; opening this list refreshes them
    const [a, b] = await Promise.all([
      supabase.from("program_setup").select("*").order("name"),
      supabase.from("programs").select("id, name").order("name"),
    ]);
    const err = a.error ?? b.error;
    if (err) setMsg(err.message);
    setRows((a.data ?? []) as P[]);
    setPub((b.data ?? []) as Pub[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  const pubName = useMemo(() => Object.fromEntries(pub.map((x) => [String(x.id), x.name])), [pub]);
  const groupOf = (p: P) => (p.form_group === undefined ? "" : p.form_group ?? "Own tile");
  const groups = useMemo(() => Array.from(new Set(rows.filter((r) => !/\(Private institution\)$/.test(r.name)).map(groupOf).filter(Boolean))).sort(), [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const notLinked = (p: P) => !p.program_id;
  const list = useMemo(() => {
    const s = u.q.toLowerCase();
    return rows
      .filter((r) => (!u.g || groupOf(r) === u.g) && (u.l !== "none" || notLinked(r)) && (!s || r.name.toLowerCase().includes(s)))
      .sort((a, b) => (a.sort_order ?? 200) - (b.sort_order ?? 200) || base(a.name).localeCompare(base(b.name)) || Number(a.name !== base(a.name)) - Number(b.name !== base(b.name)));
  }, [rows, u.g, u.q, u.l]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (name: string) => router.push(`/scheduling/settings/program-setup/edit?n=${encodeURIComponent(name)}`);

  return (
    <SetPage title="Program setup" sub={creativeOnly ? "Which programs centre coordinators can request custom creatives for." : "How each program is handled. Open a program to change it, or add a new one."}>
      <div className="card tw">
        <CardH title="Programs" act={ed ? <button onClick={() => router.push("/scheduling/settings/program-setup/edit")}>New program</button> : undefined} />
        <div className="filt" style={{ margin: "0 0 8px" }}>
          {!creativeOnly && <div><label htmlFor="pg">Group</label>
            <select id="pg" value={u.g} onChange={(e) => setU({ g: e.target.value, p: "0" })}>
              <option value="">All groups</option>{groups.map((g) => <option key={g}>{g}</option>)}
            </select></div>}
          {!creativeOnly && <div><label htmlFor="pl">Public website</label>
            <select id="pl" value={u.l} onChange={(e) => setU({ l: e.target.value, p: "0" })}>
              <option value="">All programs</option><option value="none">Not linked ({rows.filter(notLinked).length})</option>
            </select></div>}
          <div><label htmlFor="pq">Search</label><input id="pq" value={u.q} placeholder="Search program" onChange={(e) => setU({ q: e.target.value, p: "0" })} /></div>
          {filtered && <div style={{ alignSelf: "end" }}><a className="lk" href="#" onClick={(e) => { e.preventDefault(); clearU(); }}>Clear filters</a></div>}
        </div>
        {msg && <div className="sub" role="status">{msg}</div>}
        {!ed && !creativeOnly && <div className="sub">You can see how each program is handled. Only an Admin can change it.</div>}
        {creativeOnly && <div className="sub">Choose a program to turn custom creatives on or off for it.</div>}
        <Pager total={list.length} page={page} size={size} onPage={(n) => setU({ p: String(n) })} onSize={setSize} label="programs" />
        {list.length ? (
          <table className="stt">
            <thead><tr><th>Program</th>{!creativeOnly && <><th>Group</th><th>Public website</th><th>Registration</th><th>Paid or free</th><th>Request form</th></>}<th>Custom creatives</th><th /></tr></thead>
            <tbody>
              {list.slice(page * size, page * size + size).map((p) => (
                <tr key={p.name}>
                  <td data-l="Program"><b>{p.name}</b></td>
                  {!creativeOnly && <><td data-l="Group">{groupOf(p) || <span className="sub">-</span>}</td>
                  <td data-l="Public website">{p.program_id ? (pubName[String(p.program_id)] ?? "Linked") : p.internal_portal ? <b>Not linked</b> : <span className="sub">Internal only</span>}</td>
                  <td data-l="Registration">{web(p)}</td>
                  <td data-l="Paid or free">{p.fee ?? <span className="sub">-</span>}</td>
                  <td data-l="Request form">{p.active ? "Shown" : <span className="sub">Hidden</span>}</td></>}
                  <td data-l="Custom creatives">{p.custom_creatives ? `Allowed (${(p.custom_items ?? []).length})` : <span className="sub">Not allowed</span>}</td>
                  <td style={{ textAlign: "right" }}><button className="o sm" onClick={() => open(p.name)}>{ed || creativeOnly ? "Edit" : "View"}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="sub">No programs found.</p>}
      </div>
    </SetPage>
  );
}
