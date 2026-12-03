"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { canTemplates } from "@/lib/scheduling";
import { useMe } from "../../MeContext";
import { CardH, SetPage } from "../../SetPage";

type Tpl = { id: string; program_name: string | null; language: string | null; variant: string | null; body: string; status: "Draft" | "Approved"; approved_at: string | null };
const PAGE = 10;
const PARAMS = "{centre} {program} {language} {date} {days} {time} {venue} {map} {pincode} {contact} {fee} {programs} {schedule}";

export default function TemplatesPage() {
  const me = useMe();
  const canEd = canTemplates(me);
  const [rows, setRows] = useState<Tpl[]>([]);
  const [programs, setPrograms] = useState<string[]>([]);
  const [edit, setEdit] = useState<string | null>(null);
  const [d, setD] = useState<Partial<Tpl>>({});
  const [page, setPage] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [t, p] = await Promise.all([
      supabase.from("message_templates").select("id, program_name, language, variant, body, status, approved_at").order("program_name").order("language"),
      supabase.from("program_setup").select("name").eq("active", true).order("name"),
    ]);
    const err = t.error ?? p.error;
    if (err) setMsg(err.message);
    setRows((t.data ?? []) as Tpl[]);
    setPrograms(((p.data ?? []) as { name: string }[]).map((x) => x.name));
  }, []);
  useEffect(() => { load(); }, [load]);

  const defaults = new Set<string>();
  const seen = new Set<string>();
  [...rows].sort((a, b) => (b.approved_at ?? "").localeCompare(a.approved_at ?? "")).forEach((r) => {
    if (r.status !== "Approved") return;
    const k = `${r.program_name}|${r.language}|${r.variant ?? ""}`;
    if (!seen.has(k)) { seen.add(k); defaults.add(r.id); }
  });

  if (!canEd) return <SetPage title="Templates" sub="The standard message sent with each creative link."><div className="card"><div className="sub">Message templates are managed by the communication coordinator.</div></div></SetPage>;

  const open = (r: Tpl | null) => {
    setEdit(r ? r.id : "new");
    setD(r ? { ...r } : { program_name: "", language: "English", variant: "", body: "" });
  };

  const save = async (approve: boolean) => {
    if (!d.program_name || !d.language || !(d.body ?? "").trim()) return setMsg("Choose a program and language, and write the message.");
    const body = { program_name: d.program_name, language: d.language, variant: (d.variant ?? "").trim() || null, body: d.body, updated_by: me?.email, status: approve ? "Approved" : "Draft", approved_at: approve ? new Date().toISOString() : null };
    const res = edit === "new"
      ? await supabase.from("message_templates").insert({ ...body, name: `${d.program_name} | ${body.variant ?? "-"} | ${d.language} | ${Date.now()}` })
      : await supabase.from("message_templates").update(body).eq("id", edit!);
    if (res.error) return setMsg(res.error.message);
    setMsg(approve ? "Approved. It is now available to use." : "Saved as draft.");
    setEdit(null);
    load();
  };

  const remove = async () => {
    if (!edit || edit === "new" || !confirm("Delete this template?")) return;
    const { error } = await supabase.from("message_templates").delete().eq("id", edit);
    if (error) setMsg(error.message); else { setEdit(null); load(); }
  };

  const editor = (
    <tr className="xrow"><td colSpan={4}>
      <div className="f">
        <div><label htmlFor="tp_p">Program</label>
          <select id="tp_p" value={d.program_name ?? ""} onChange={(e) => setD({ ...d, program_name: e.target.value })}>
            <option value="">Choose…</option>{programs.map((p) => <option key={p}>{p}</option>)}
          </select></div>
        <div><label htmlFor="tp_l">Language</label>
          <select id="tp_l" value={d.language ?? "English"} onChange={(e) => setD({ ...d, language: e.target.value })}><option>English</option><option>Malayalam</option></select></div>
        <div><label htmlFor="tp_v">Variant (optional)</label>
          <input id="tp_v" value={d.variant ?? ""} placeholder="7 days, 4 days, Surya Kriya…" onChange={(e) => setD({ ...d, variant: e.target.value })} /></div>
      </div>
      <label htmlFor="tp_b">Message</label>
      <textarea id="tp_b" rows={9} maxLength={3000} value={d.body ?? ""} onChange={(e) => setD({ ...d, body: e.target.value })} />
      <div className="acts"><button className="o" onClick={() => save(false)}>Save as draft</button><button onClick={() => save(true)}>Approve</button><button className="o" onClick={() => setEdit(null)}>Cancel</button>{edit !== "new" && <button className="o" onClick={remove}>Delete</button>}</div>
    </td></tr>
  );

  return (
    <SetPage title="Templates" sub="The standard message sent with each creative link.">
      <div className="card tw">
        <CardH title="Message templates" sub={`The message is filled in for each program and language. Placeholders: ${PARAMS}. A template is Draft until approved; the latest approved one is the one used.`} act={<button onClick={() => open(null)}>Add template</button>} />
        {msg && <div className="sub" role="status">{msg}</div>}
        <table className="stt">
          <thead><tr><th>Program</th><th>Message template</th><th>Status</th><th /></tr></thead>
          <tbody>
            {edit === "new" && editor}
            {rows.length === 0 && edit !== "new" && <tr><td colSpan={4} className="sub">No templates yet. Use “Add template” to write the first one.</td></tr>}
            {rows.slice(page * PAGE, page * PAGE + PAGE).map((r) => {
              const first = (r.body || "").split("\n")[0];
              return (
                <Fragment key={r.id}>
                  <tr>
                    <td data-l="Program"><b>{r.program_name}</b><div className="sub">{r.language}{r.variant ? ` · ${r.variant}` : ""}</div></td>
                    <td data-l="Message template" className="tpv">{first || <span className="sub">Empty. No standard message.</span>}</td>
                    <td data-l="Status">{r.status}{defaults.has(r.id) ? " · in use" : ""}</td>
                    <td style={{ textAlign: "right" }}><button className="o sm" onClick={() => (edit === r.id ? setEdit(null) : open(r))}>{edit === r.id ? "Close" : "Edit"}</button></td>
                  </tr>
                  {edit === r.id && editor}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        <div className="acts">
          <button className="o sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="sub">Page {page + 1} of {Math.max(1, Math.ceil(rows.length / PAGE))}</span>
          <button className="o sm" disabled={(page + 1) * PAGE >= rows.length} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      </div>
    </SetPage>
  );
}
