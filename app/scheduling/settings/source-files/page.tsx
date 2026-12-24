"use client";

import { useCallback, useEffect, useState } from "react";
import { plainName } from "../../whoName";
import Pager, { usePageSize, useUrlState } from "../../Pager";
import { supabase } from "@/lib/supabase";
import { isCreativeCoordinator } from "@/lib/scheduling";
import { useMe } from "../../MeContext";
import { SetPage } from "../../SetPage";

type Src = { id: string; program: string; title: string; url: string; note: string | null; active: boolean; created_by: string | null; created_at: string; archived_at: string | null };
const ALL = "*";
const when = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function SourceFilesPage() {
  const me = useMe();
  const canEd = isCreativeCoordinator(me);
  const [rows, setRows] = useState<Src[]>([]);
  const [programs, setPrograms] = useState<string[]>([]);
  const [u, setU] = useUrlState({ g: "", a: "", p: "0" });
  const [size, setSize] = usePageSize();
  const prog = u.g, archived = u.a === "1", page = Number(u.p) || 0;
  const setProg = (v: string) => setU({ g: v, p: "0" });
  const setArchived = (b: boolean) => setU({ a: b ? "1" : "", p: "0" });
  const setPage = (n: number) => setU({ p: String(n) });
  const [edit, setEdit] = useState<string | null>(null);
  const [d, setD] = useState({ title: "", url: "", note: "" });
  const [pick, setPick] = useState<string[]>([]);
  const [pq, setPq] = useState("");
  const [showAll, setShowAll] = useState(false);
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

  const label = (p: string) => (p === ALL ? "Every program" : p);
  const shown = rows.filter((r) => r.active !== archived && (!prog || r.program === prog));
  const nActive = rows.filter((r) => r.active).length, nArch = rows.length - nActive;
  const pg = Math.min(page, Math.max(0, Math.ceil(shown.length / size) - 1));
  const cnt = (p: string) => rows.filter((r) => r.active && r.program === p).length;
  const needle = pq.trim().toLowerCase();
  const plist = programs.filter((n) => !needle || n.toLowerCase().includes(needle));
  const plistShown = plist;

  const open = (r: Src | null) => {
    setMsg(null);
    setEdit(r ? r.id : "new");
    setD(r ? { title: r.title, url: r.url, note: r.note ?? "" } : { title: "", url: "", note: "" });
    setPick(r ? [r.program] : prog ? [prog] : []);
  };
  const togPick = (n: string) => setPick((cur) => (edit !== "new" ? [n] : n === ALL ? (cur.includes(ALL) ? [] : [ALL]) : cur.includes(n) ? cur.filter((x) => x !== n) : [...cur.filter((x) => x !== ALL), n]));
  const save = async () => {
    if (!pick.length) return setMsg("Choose a program, or “Every program” for files all programs use.");
    if (!d.title.trim()) return setMsg("Give the file a title, for example “Poster template (Canva)”.");
    if (!/^https?:\/\/\S+$/i.test(d.url.trim())) return setMsg("Paste the full link, starting with http:// or https://");
    setBusy(true); setMsg(null);
    let failed = "";
    for (const program of pick) {
      const { error } = await supabase.rpc("save_creative_source", { p_id: edit === "new" ? null : edit, p_program: program, p_title: d.title, p_url: d.url.trim(), p_note: d.note });
      if (error) { failed = error.message; break; }
    }
    setBusy(false);
    if (failed) return setMsg(failed);
    setMsg(edit === "new" ? (pick.length > 1 ? `Added under ${pick.length} programs. The creative team can see it now.` : "Added. The creative team can see it now.") : "Saved.");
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
  const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

  const chip = (n: string, text: string) => <button key={n} type="button" className={`sfchip${pick.includes(n) ? " on" : ""}`} aria-pressed={pick.includes(n)} onClick={() => togPick(n)}>{text}</button>;
  const editor = (
    <div className="card sfed">
      <div className="cardh"><h2>{edit === "new" ? "Add a source file" : "Edit source file"}</h2></div>
      <div className="f">
        <div><label htmlFor="sf_t">Title (what it is)</label>
          <input id="sf_t" value={d.title} maxLength={120} placeholder="Poster template (Canva)" onChange={(e) => setD({ ...d, title: e.target.value })} /></div>
        <div><label htmlFor="sf_u">Link to the file</label>
          <input id="sf_u" value={d.url} inputMode="url" placeholder="https://drive.google.com/…" onChange={(e) => setD({ ...d, url: e.target.value })} /></div>
      </div>
      <label>Used for</label>
      <div className="sfchips">
        {chip(ALL, "Every program")}
        {programs.slice(0, showAll || edit !== "new" ? programs.length : 8).map((n) => chip(n, n))}
        {edit === "new" && programs.length > 8 && <button type="button" className="sfmore" onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer" : `Show all ${programs.length}`}</button>}
      </div>
      <div className="sub">{edit === "new" ? "Pick one or more programs, or Every program. A file for several programs shows under each." : "A saved file belongs to one program. To use it for another, add it again."}</div>
      <label htmlFor="sf_n">Note (optional)</label>
      <input id="sf_n" value={d.note} maxLength={300} placeholder="Use the 2026 logo. Resize to 1080 x 1350 for WhatsApp." onChange={(e) => setD({ ...d, note: e.target.value })} />
      <div className="acts"><button disabled={busy} onClick={save}>{edit === "new" ? "Add file" : "Save changes"}</button><button className="o" onClick={() => setEdit(null)}>Cancel</button></div>
    </div>
  );

  const side = (v: string, text: string, n: number) => (
    <button key={v || "all"} type="button" className={`sfp${prog === v ? " on" : ""}`} aria-pressed={prog === v} onClick={() => setProg(v)}><span>{text}</span>{n > 0 ? <i>{n}</i> : null}</button>
  );

  return (
    <SetPage title="Source files" sub="The files the creative team starts from. This list changes as programs change: add new files and archive old ones.">
      <div className="sfg">
        {/* phones: the program list is one compact select at the top */}
        <label className="sfsel"><span className="sub">Program</span>
          <select value={prog} onChange={(e) => setProg(e.target.value)}>
            <option value="">All files{nActive > 0 ? ` (${nActive})` : ""}</option>
            <option value={ALL}>Every program{cnt(ALL) > 0 ? ` (${cnt(ALL)})` : ""}</option>
            {programs.map((n) => <option key={n} value={n}>{n}{cnt(n) > 0 ? ` (${cnt(n)})` : ""}</option>)}
          </select>
        </label>
        <div className="card sfs">
          <input aria-label="Find a program" placeholder="Find a program" value={pq} onChange={(e) => setPq(e.target.value)} />
          {/* "All files" shows every file; "Every program" shows the files saved for all programs. One tight group, then the programs. */}
          {!needle && <div className="sftop">{side("", "All files", nActive)}{side(ALL, "Every program", cnt(ALL))}</div>}
          <div className="sfl">{plistShown.map((n) => side(n, n, cnt(n)))}</div>
          {needle && plist.length === 0 && <div className="sub">No program matches.</div>}
        </div>
        <div className="sfm">
          <div className="sfh">
            <div><h2>{prog ? label(prog) : "All files"}</h2><div className="sub">{(() => { const n = [shown.length > 0 ? `${shown.length} ${archived ? "archived" : "in use"}` : "", nArch && !archived ? `${nArch} archived overall` : ""].filter(Boolean).join(" · "); return `${n ? `${n}. ` : ""}The creative team sees these when they make a creative.`; })()}</div></div>
            <div className="acts">
              <button className={archived ? "" : "o"} aria-pressed={archived} onClick={() => { setArchived(!archived); setPage(0); }}>{archived ? "Showing archived" : "Show archived"}</button>
              <button onClick={() => (edit === "new" ? setEdit(null) : open(null))}>{edit === "new" ? "Close" : "Add file"}</button>
            </div>
          </div>
          {msg && <div className="sub" role="status">{msg}</div>}
          {edit === "new" && editor}
          <Pager total={shown.length} page={pg} size={size} onPage={setPage} onSize={setSize} label="files" />
          {shown.length === 0 && edit !== "new" && <div className="card"><div className="sub">{archived ? "Nothing is archived." : prog ? "No files for this program yet. Use “Add file” to add the first one." : "No source files yet. Use “Add file” to add the first one."}</div></div>}
          {shown.slice(pg * size, pg * size + size).map((r) => (
            <div key={r.id} className="card sfc" style={r.active ? undefined : { opacity: 0.7 }}>
              <div className="sfc1">
                <div style={{ minWidth: 0 }}>
                  <b>{r.title}</b>
                  {r.note && <div className="sub">{r.note}</div>}
                  <div className="sub">{[host(r.url), !prog ? label(r.program) : "", `added ${when(r.created_at)}${r.created_by ? ` by ${plainName(r.created_by)}` : ""}`, r.archived_at ? `archived ${when(r.archived_at)}` : ""].filter(Boolean).join(" · ")}</div>
                </div>
                <span className="cbs">
                  <a className="lk" href={r.url} target="_blank" rel="noreferrer">Open</a>
                  {r.active && <button className="o sm" onClick={() => (edit === r.id ? setEdit(null) : open(r))}>{edit === r.id ? "Close" : "Edit"}</button>}
                  <button className="o sm" disabled={busy} onClick={() => setActive(r, !r.active)}>{r.active ? "Archive" : "Restore"}</button>
                </span>
              </div>
              {edit === r.id && editor}
            </div>
          ))}
        </div>
      </div>
    </SetPage>
  );
}
