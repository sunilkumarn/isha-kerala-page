"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isAdmin } from "@/lib/scheduling";
import { useMe } from "../../MeContext";

type L = { id: string; label: string; colour: string | null; kind: string | null; default_days: number | null; program_name: string | null; days: number | null; language: string | null };
const KINDS: Record<string, string> = { c: "Centre asked", r: "Regional or central", o: "Other" };
const PAGE = 10;

export default function PlanLabelsPage() {
  const me = useMe();
  const admin = isAdmin(me);
  const [rows, setRows] = useState<L[]>([]);
  const [programs, setPrograms] = useState<string[]>([]);
  const [edit, setEdit] = useState<Partial<L> | null>(null);
  const [page, setPage] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const [l, p] = await Promise.all([
      supabase.from("plan_labels").select("id, label, colour, kind, default_days, program_name, days, language").order("kind").order("label"),
      supabase.from("program_setup").select("name").order("name"),
    ]);
    const err = l.error ?? p.error;
    if (err) setMsg({ ok: false, text: err.message });
    setRows((l.data ?? []) as L[]);
    setPrograms(((p.data ?? []) as { name: string }[]).map((x) => x.name));
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!edit?.label?.trim()) return setMsg({ ok: false, text: "Give the label a name." });
    const body = {
      label: edit.label.trim(), colour: edit.colour || "#E5E7EB", kind: edit.kind || "c", default_days: edit.default_days || 1,
      program_name: edit.program_name || null, days: edit.days || null, language: edit.language || null,
    };
    const res = edit.id ? await supabase.from("plan_labels").update(body).eq("id", edit.id) : await supabase.from("plan_labels").insert(body);
    if (res.error) return setMsg({ ok: false, text: res.error.message });
    setMsg({ ok: true, text: "Saved." }); setEdit(null); load();
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from("plan_labels").delete().eq("id", id);
    if (error) return setMsg({ ok: false, text: error.message.includes("foreign key") ? "This label is used on the calendar, so it cannot be removed." : error.message });
    setEdit(null); setMsg({ ok: true, text: "Removed." }); load();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="bar">
        <div style={{ marginRight: "auto" }}>
          <h2 style={{ fontSize: 20, color: "var(--ink)" }}>Plan labels</h2>
          <p className="sub">The labels used when planning Ishangas on the calendar. A label ties to a program, and for Inner Engineering also to days and language.</p>
        </div>
        {admin && <button className="btn" onClick={() => { setEdit({ colour: "#E5E7EB", kind: "c", default_days: 1 }); setMsg(null); }}>New label</button>}
      </div>
      {!admin && <p className="info">Only the admin can change plan labels.</p>}
      {msg && <p className={msg.ok ? "ok-msg" : "err"}>{msg.text}</p>}

      {edit && admin && (
        <div className="card">
          <h2>{edit.id ? "Edit label" : "New label"}</h2>
          <div className="grid2">
            <label className="fld">Label<input type="text" value={edit.label ?? ""} onChange={(e) => setEdit({ ...edit, label: e.target.value })} /></label>
            <label className="fld">Colour<input type="color" value={edit.colour ?? "#E5E7EB"} onChange={(e) => setEdit({ ...edit, colour: e.target.value })} style={{ height: 40, width: 80 }} /></label>
            <label className="fld">Kind
              <select value={edit.kind ?? "c"} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}>
                {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="fld">Usual days<input type="number" min={1} value={edit.default_days ?? 1} onChange={(e) => setEdit({ ...edit, default_days: Number(e.target.value) })} /></label>
            <label className="fld">Program (matches requests)
              <select value={edit.program_name ?? ""} onChange={(e) => setEdit({ ...edit, program_name: e.target.value || null })}>
                <option value="">None (regional or other)</option>
                {programs.map((p) => <option key={p}>{p}</option>)}
              </select>
            </label>
            <label className="fld">Match days (Inner Engineering)<input type="number" min={1} value={edit.days ?? ""} onChange={(e) => setEdit({ ...edit, days: e.target.value ? Number(e.target.value) : null })} /></label>
            <label className="fld">Match language
              <select value={edit.language ?? ""} onChange={(e) => setEdit({ ...edit, language: e.target.value || null })}>
                <option value="">Any</option><option>English</option><option>Malayalam</option><option>Hindi</option>
              </select>
            </label>
          </div>
          <div className="row">
            <button className="btn" onClick={save}>Save</button>
            <button className="btn o" onClick={() => setEdit(null)}>Close</button>
            {edit.id && <button className="btn danger" style={{ marginLeft: "auto" }} onClick={() => remove(edit.id!)}>Remove</button>}
          </div>
        </div>
      )}

      <div className="card">
        <div className="scroll-x">
          <table className="lst">
            <thead><tr><th>Label</th><th>Kind</th><th>Program</th><th>Days</th><th>Language</th><th /></tr></thead>
            <tbody>
              {rows.slice(page * PAGE, page * PAGE + PAGE).map((r) => (
                <tr key={r.id}>
                  <td><i style={{ display: "inline-block", width: 14, height: 14, borderRadius: 4, background: r.colour ?? "#ddd", marginRight: 8, verticalAlign: -2, border: "1px solid #0002" }} />{r.label}</td>
                  <td>{KINDS[r.kind ?? "c"]}</td>
                  <td>{r.program_name ?? "—"}</td>
                  <td>{r.days ?? "—"}</td>
                  <td>{r.language ?? "—"}</td>
                  <td>{admin && <button className="btn o" style={{ minHeight: 34 }} onClick={() => { setEdit(r); setMsg(null); }}>Edit</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="row">
          <button className="btn o" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="sub">Page {page + 1} of {Math.max(1, Math.ceil(rows.length / PAGE))}</span>
          <button className="btn o" disabled={(page + 1) * PAGE >= rows.length} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      </div>
    </div>
  );
}
