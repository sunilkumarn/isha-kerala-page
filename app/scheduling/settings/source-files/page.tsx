"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Pager, { usePageSize, useUrlState } from "../../Pager";
import { supabase } from "@/lib/supabase";
import { isCreativeCoordinator } from "@/lib/scheduling";
import { useMe } from "../../MeContext";
import { CardH, SetPage } from "../../SetPage";

type Src = { id: string; program: string; title: string; url: string; note: string | null; active: boolean; created_by: string | null; created_at: string; archived_at: string | null };
const ALL = "*";
const when = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function SourceFilesPage() {
  const me = useMe();
  const canEd = isCreativeCoordinator(me);
  const [rows, setRows] = useState<Src[]>([]);
  const [programs, setPrograms] = useState<string[]>([]);
  const [u, setU, clearU, filtered] = useUrlState({ g: "", a: "", p: "0" });
  const [size, setSize] = usePageSize();
  const prog = u.g, archived = u.a === "1", page = Number(u.p) || 0;
  const setProg = (v: string) => setU({ g: v, p: "0" });
  const setArchived = (b: boolean) => setU({ a: b ? "1" : "", p: "0" });
  const setPage = (n: number) => setU({ p: String(n) });
  const [edit, setEdit] = useState<string | null>(null);
  const [d, setD] = useState({ program: "", title: "", url: "", note: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [t, p] = await Promise.all([
      supabase.from("creative_sources").select("id, program, title, url, note, active, created_by, created_at, archived_at").order("program").order("title").limit(1000),
      supabase.from("program_setup").select("name").eq("active", true).order("name"),
    ]);
    const err = t.error ?? p.error;
    if (err) setMsg(err.message);
    setRows((t.data ?? []) as Src[]);
    setPrograms(((p.data ?? []) as { name: string }[]).map((x) => x.name));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!canEd) return <SetPage title="Source files" sub="The files the creative team starts from."><div className="card"><div className="sub">Source files are managed by the creative coordinator.</div></div></SetPage>;

  const label = (p: string) => (p === ALL ? "All programs" : p);
  const shown = rows.filter((r) => r.active !== archived && (!prog || r.program === prog));
  const nActive = rows.filter((r) => r.active).length, nArch = rows.length - nActive;
  const pg = Math.min(page, Math.max(0, Math.ceil(shown.length / size) - 1));

  const open = (r: Src | null) => {
    setMsg(null);
    setEdit(r ? r.id : "new");
    setD(r ? { program: r.program, title: r.title, url: r.url, note: r.note ?? "" } : { program: prog || "", title: "", url: "", note: "" });
  };
  const save = async () => {
    if (!d.program) return setMsg("Choose a program, or “All programs” for files every program uses.");
    if (!d.title.trim()) return setMsg("Give the file a title, for example “Poster template (Canva)”.");
    if (!/^https?:\/\/\S+$/i.test(d.url.trim())) return setMsg("Paste the full link, starting with http:// or https://");
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc("save_creative_source", { p_id: edit === "new" ? null : edit, p_program: d.program, p_title: d.title, p_url: d.url.trim(), p_note: d.note });
    setBusy(false);
    if (error) return setMsg(error.message);
    setMsg(edit === "new" ? "Added. The creative team can see it now." : "Saved.");
    setEdit(null); load();
  };
  const setActive = async (r: Src, active: boolean) => {
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc("set_creative_source_active", { p_id: r.id, p_active: active });
    setBusy(false);
    if (error) return setMsg(error.message);
    setMsg(active ? `“${r.title}” is back in the list.` : `“${r.title}” is archived. The creative team no longer sees it. You can restore it any time.`);
    load();
  };

  const editor = (
    <tr className="xrow"><td colSpan={4}>
      <div className="f">
        <div><label htmlFor="sf_p">Program</label>
          <select id="sf_p" value={d.program} onChange={(e) => setD({ ...d, program: e.target.value })}>
            <option value="">Choose…</option>
            <option value={ALL}>All programs</option>
            {programs.map((p) => <option key={p}>{p}</option>)}
          </select></div>
        <div><label htmlFor="sf_t">Title (what it is)</label>
          <input id="sf_t" value={d.title} maxLength={120} placeholder="Poster template (Canva)" onChange={(e) => setD({ ...d, title: e.target.value })} /></div>
      </div>
      <label htmlFor="sf_u">Link to the file</label>
      <input id="sf_u" value={d.url} inputMode="url" placeholder="https://drive.google.com/…" onChange={(e) => setD({ ...d, url: e.target.value })} />
      <label htmlFor="sf_n">Note (optional)</label>
      <input id="sf_n" value={d.note} maxLength={300} placeholder="Use the 2026 logo. Resize to 1080 x 1350 for WhatsApp." onChange={(e) => setD({ ...d, note: e.target.value })} />
      <div className="acts"><button disabled={busy} onClick={save}>{edit === "new" ? "Add file" : "Save changes"}</button><button className="o" onClick={() => setEdit(null)}>Cancel</button></div>
    </td></tr>
  );

  return (
    <SetPage title="Source files" sub="The files the creative team starts from. This list changes as programs change: add new files and archive old ones.">
      <div className="card tw">
        <CardH title="Source files" sub={`${nActive} in use${nArch ? ` · ${nArch} archived` : ""}. The creative team sees these when they make a creative. Archived files are hidden from them but kept here.`} act={<button onClick={() => open(null)}>Add file</button>} />
        <div className="acts" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
          <select aria-label="Program" value={prog} onChange={(e) => { setProg(e.target.value); setPage(0); }}>
            <option value="">All programs and groups</option>
            <option value={ALL}>Files for all programs</option>
            {programs.map((p) => <option key={p}>{p}</option>)}
          </select>
          <button className={archived ? "" : "o"} aria-pressed={archived} onClick={() => { setArchived(!archived); setPage(0); }}>{archived ? "Showing archived" : "Show archived"}</button>
          {filtered && <a className="lk" href="#" onClick={(e) => { e.preventDefault(); clearU(); }}>Clear filters</a>}
        </div>
        {msg && <div className="sub" role="status">{msg}</div>}
        <Pager total={shown.length} page={pg} size={size} onPage={setPage} onSize={setSize} label="files" />
        <table className="stt">
          <thead><tr><th>File</th><th>Program</th><th>Added</th><th /></tr></thead>
          <tbody>
            {edit === "new" && editor}
            {shown.length === 0 && edit !== "new" && <tr><td colSpan={4} className="sub">{archived ? "Nothing is archived." : "No source files yet. Use “Add file” to add the first one."}</td></tr>}
            {shown.slice(pg * size, pg * size + size).map((r) => (
              <Fragment key={r.id}>
                <tr style={r.active ? undefined : { opacity: 0.7 }}>
                  <td data-l="File"><a className="lk2" href={r.url} target="_blank" rel="noreferrer"><b>{r.title}</b></a>{r.note && <div className="sub">{r.note}</div>}</td>
                  <td data-l="Program">{label(r.program)}</td>
                  <td data-l="Added"><span className="sub">{when(r.created_at)}{r.created_by ? ` · ${r.created_by.split("@")[0]}` : ""}{r.archived_at ? ` · archived ${when(r.archived_at)}` : ""}</span></td>
                  <td style={{ textAlign: "right" }}>
                    <span className="cbs">
                      {r.active && <button className="o sm" onClick={() => (edit === r.id ? setEdit(null) : open(r))}>{edit === r.id ? "Close" : "Edit"}</button>}
                      <button className="o sm" disabled={busy} onClick={() => setActive(r, !r.active)}>{r.active ? "Archive" : "Restore"}</button>
                    </span>
                  </td>
                </tr>
                {edit === r.id && editor}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </SetPage>
  );
}
