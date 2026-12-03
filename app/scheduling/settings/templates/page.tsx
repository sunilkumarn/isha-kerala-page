"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { canTemplates } from "@/lib/scheduling";
import { useMe } from "../../MeContext";

type Tpl = { id: string; name: string; program_name: string | null; language: string | null; variant: string | null; body: string; status: "Draft" | "Approved"; created_at: string; approved_at: string | null };

export const PARAMS = ["{centre}", "{program}", "{dates}", "{time}", "{venue}", "{pincode}", "{map}", "{link}", "{contact}", "{fee}"];
const PAGE = 8;

export default function TemplatesPage() {
  const me = useMe();
  const [rows, setRows] = useState<Tpl[]>([]);
  const [programs, setPrograms] = useState<string[]>([]);
  const [prog, setProg] = useState("");
  const [lang, setLang] = useState("");
  const [page, setPage] = useState(0);
  const [edit, setEdit] = useState<Partial<Tpl> | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [t, p] = await Promise.all([
      supabase.from("message_templates").select("id, name, program_name, language, variant, body, status, created_at, approved_at").order("program_name").order("created_at", { ascending: false }),
      supabase.from("program_setup").select("name").eq("active", true).order("name"),
    ]);
    const err = t.error ?? p.error;
    if (err) setMsg({ ok: false, text: err.message });
    setRows((t.data ?? []) as Tpl[]);
    setPrograms(((p.data ?? []) as { name: string }[]).map((x) => x.name));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!canTemplates(me)) return <div className="card"><h2>Not available</h2><p className="sub">Message templates are managed by the communication coordinator.</p></div>;

  const list = rows.filter((r) => (!prog || r.program_name === prog) && (!lang || r.language === lang));
  const visible = list.slice(page * PAGE, page * PAGE + PAGE);
  // The latest approved template per program + language + variant is the default one.
  const defaults = new Set<string>();
  const seen = new Set<string>();
  for (const r of [...rows].sort((a, b) => (b.approved_at ?? "").localeCompare(a.approved_at ?? ""))) {
    if (r.status !== "Approved") continue;
    const k = `${r.program_name}|${r.language}|${r.variant ?? ""}`;
    if (!seen.has(k)) { seen.add(k); defaults.add(r.id); }
  }

  const save = async (approve: boolean) => {
    if (!edit?.program_name || !edit.language || !edit.body?.trim()) return setMsg({ ok: false, text: "Choose a program and language, and write the message." });
    setBusy(true);
    const base = {
      program_name: edit.program_name, language: edit.language, variant: edit.variant?.trim() || null, body: edit.body,
      updated_by: me?.email, status: approve ? "Approved" : "Draft", approved_at: approve ? new Date().toISOString() : null,
    };
    const res = edit.id
      ? await supabase.from("message_templates").update(base).eq("id", edit.id)
      : await supabase.from("message_templates").insert({ ...base, name: `${edit.program_name} | ${edit.variant?.trim() || "-"} | ${edit.language} | ${Date.now()}` });
    setBusy(false);
    if (res.error) return setMsg({ ok: false, text: res.error.message });
    setMsg({ ok: true, text: approve ? "Approved. It is now available to use." : "Saved as draft." });
    setEdit(null);
    load();
  };

  const remove = async (id: string) => {
    const { error } = await supabase.from("message_templates").delete().eq("id", id);
    if (error) setMsg({ ok: false, text: error.message });
    else { setEdit(null); load(); }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="bar">
        <select value={prog} onChange={(e) => { setProg(e.target.value); setPage(0); }}>
          <option value="">All programs</option>
          {programs.map((p) => <option key={p}>{p}</option>)}
        </select>
        <select value={lang} onChange={(e) => { setLang(e.target.value); setPage(0); }}>
          <option value="">Both languages</option>
          <option>English</option>
          <option>Malayalam</option>
        </select>
        <button className="btn" style={{ marginLeft: "auto" }} onClick={() => { setEdit({ program_name: prog || "", language: lang || "English", variant: "", body: "" }); setMsg(null); }}>New template</button>
      </div>
      {msg && <p className={msg.ok ? "ok-msg" : "err"}>{msg.text}</p>}

      {edit && (
        <div className="card">
          <h2>{edit.id ? "Edit template" : "New template"}</h2>
          <div className="grid2">
            <label className="fld">Program
              <select value={edit.program_name ?? ""} onChange={(e) => setEdit({ ...edit, program_name: e.target.value })}>
                <option value="">Choose…</option>
                {programs.map((p) => <option key={p}>{p}</option>)}
              </select>
            </label>
            <label className="fld">Language
              <select value={edit.language ?? "English"} onChange={(e) => setEdit({ ...edit, language: e.target.value })}>
                <option>English</option>
                <option>Malayalam</option>
              </select>
            </label>
            <label className="fld">Variant (optional)
              <input type="text" value={edit.variant ?? ""} placeholder="7 days, 4 days, Surya Kriya…" onChange={(e) => setEdit({ ...edit, variant: e.target.value })} />
            </label>
          </div>
          <label className="fld">Message
            <textarea value={edit.body ?? ""} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
          </label>
          <p className="sub">Fill-ins you can use: {PARAMS.join("  ")}. They are replaced from the request when the message is copied.</p>
          <div className="row">
            <button className="btn o" disabled={busy} onClick={() => save(false)}>Save as draft</button>
            <button className="btn ok" disabled={busy} onClick={() => save(true)}>Approve</button>
            <button className="btn o" disabled={busy} onClick={() => setEdit(null)}>Close</button>
            {edit.id && <button className="btn danger" disabled={busy} onClick={() => remove(edit.id!)} style={{ marginLeft: "auto" }}>Delete</button>}
          </div>
        </div>
      )}

      <div className="card">
        <table className="lst">
          <thead><tr><th>Program</th><th>Variant</th><th>Language</th><th>Status</th><th /></tr></thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.id}>
                <td>{r.program_name}</td>
                <td>{r.variant ?? "—"}</td>
                <td>{r.language}</td>
                <td><span className={`st ${r.status === "Approved" ? "appr" : ""}`}>{r.status}</span>{defaults.has(r.id) && <span className="sub"> · default</span>}</td>
                <td><button className="btn o" style={{ minHeight: 34 }} onClick={() => { setEdit(r); setMsg(null); }}>Open</button></td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={5} className="sub">No templates yet. Use “New template” to write the first one.</td></tr>}
          </tbody>
        </table>
        <div className="row">
          <button className="btn o" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="sub">Page {page + 1} of {Math.max(1, Math.ceil(list.length / PAGE))}</span>
          <button className="btn o" disabled={(page + 1) * PAGE >= list.length} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      </div>
    </div>
  );
}
