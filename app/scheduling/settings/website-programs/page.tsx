"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { generatePastelColor } from "@/lib/colors";
import { invalidate } from "@/lib/refcache";
import { slugify } from "@/lib/slugify";
import { supabase } from "@/lib/supabase";
import { isWebLink, parentChoices, programRows } from "@/lib/website";
import Pager, { usePageSize, useUrlState } from "../../Pager";
import { CardH, SetPage } from "../../SetPage";

type P = { id: string; name: string; parent_id: string | null; sub_text: string | null; image_url: string | null; colour: string | null; slug: string | null; details_external: boolean | null; external_link: string | null };
type Form = { id: string | null; name: string; sub: string; parent: string; image: string | null; file: File | null; colour: string | null; picked: boolean; slug: string | null; ext: boolean; link: string };
const EMPTY: Form = { id: null, name: "", sub: "", parent: "", image: null, file: null, colour: null, picked: false, slug: null, ext: false, link: "" };

export default function WebsiteProgramsPage() {
  const [all, setAll] = useState<P[] | null>(null);
  const [setups, setSetups] = useState<Record<string, string[]>>({});
  const [form, setForm] = useState<Form | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [u, setU, clearU, filtered] = useUrlState({ q: "", p: "0" });
  const [size, setSize] = usePageSize();
  const page = Number(u.p) || 0;

  const load = useCallback(async () => {
    invalidate("ps-");   // other pages keep the program names in memory
    const [p, s] = await Promise.all([
      supabase.from("programs").select("id, name, parent_id, sub_text, image_url, colour, slug, details_external, external_link").order("name"),
      supabase.from("program_setup").select("name, program_id").not("program_id", "is", null).order("name"),
    ]);
    if (p.error) setMsg(p.error.message);
    setAll((p.data ?? []) as P[]);
    const m: Record<string, string[]> = {};
    for (const x of (s.data ?? []) as { name: string; program_id: string }[]) (m[x.program_id] ??= []).push(x.name);
    setSetups(m);
  }, []);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => {
    const t = u.q.trim().toLowerCase();
    const r = programRows(all ?? []);
    return t ? r.filter((x) => x.p.name.toLowerCase().includes(t)).map((x) => ({ ...x, depth: 0 })) : r;
  }, [all, u.q]);
  const showSetup = Object.keys(setups).length > 0;   // someone who is only a website admin cannot read Program setup: no column, rather than "not linked" everywhere
  const nameOf = (id: string | null) => all?.find((p) => p.id === id)?.name;
  const set = (x: Partial<Form>) => setForm({ ...form!, ...x });

  const save = async () => {
    if (!form) return;
    const name = form.name.trim();
    if (!name) return setMsg("Give the program a name.");
    if (form.ext && !isWebLink(form.link)) return setMsg("Enter the details link, starting with https://, or untick the option.");
    if (form.file && !form.file.type.startsWith("image/")) return setMsg("Choose an image file.");
    setBusy(true); setMsg(null);
    try {
      let image = form.image;
      if (form.file) {
        const path = `programs/${Date.now()}-${slugify(name) || "program"}.${form.file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg"}`;
        const up = await supabase.storage.from("program_images").upload(path, form.file, { contentType: form.file.type });
        if (up.error) throw new Error(up.error.message);
        image = supabase.storage.from("program_images").getPublicUrl(path).data.publicUrl;
      }
      // The web address is set once: a new name does not break links people already have.
      const body = { name, slug: form.slug || slugify(name), sub_text: form.sub.trim() || null, parent_id: form.parent || null, image_url: image, colour: form.colour || generatePastelColor(), details_external: form.ext, external_link: form.ext ? form.link.trim() : null };
      const r = form.id ? await supabase.from("programs").update(body).eq("id", form.id).select("id") : await supabase.from("programs").insert(body).select("id");
      if (r.error) throw new Error(r.error.code === "23505" ? "A website program with this name already exists." : r.error.message);
      if (!(r.data ?? []).length) throw new Error("Nothing was saved. The program may have been deleted, or your role does not allow it.");
      setForm(null); await load();
    } catch (e) { setMsg(e instanceof Error ? e.message : "Could not save."); }
    setBusy(false);
  };

  const remove = async (p: P) => {
    if (!confirm(`Delete this program from the website?\n\n${p.name}\n\nThis cannot be undone.`)) return;
    const { error } = await supabase.rpc("delete_website_program", { p_id: p.id });
    if (error) return setMsg(error.message);
    setMsg(null); load();
  };
  const edit = (p: P) => {
    setMsg(null);
    setForm({ id: p.id, name: p.name, sub: p.sub_text ?? "", parent: p.parent_id ?? "", image: p.image_url, file: null, colour: p.colour, picked: false, slug: p.slug, ext: !!p.details_external, link: p.external_link ?? "" });
    window.scrollTo(0, 0);
  };

  return (
    <SetPage title="Website programs" sub="The programs people see on the public website. How requests for them work is set in Program setup.">
      {form && (
        <div className="card">
          <h2>{form.id ? "Edit website program" : "Add website program"}</h2>
          <div className="f" style={{ marginTop: 10 }}>
            <div><label htmlFor="wp_n">Name on the website</label><input id="wp_n" maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} /></div>
            <div><label htmlFor="wp_s">Short description (optional)</label><input id="wp_s" maxLength={160} value={form.sub} onChange={(e) => set({ sub: e.target.value })} /></div>
            <div><label htmlFor="wp_p">Shown inside</label>
              <select id="wp_p" value={form.parent} onChange={(e) => set({ parent: e.target.value })}><option value="">Its own program</option>{parentChoices(all ?? [], form.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
            <div><label htmlFor="wp_i">Image (optional)</label><input id="wp_i" type="file" accept="image/*" onChange={(e) => set({ file: e.target.files?.[0] ?? null })} />{form.image && !form.file ? <div className="sub">An image is set. Choose a file only to replace it.</div> : null}</div>
            <div><label htmlFor="wp_c">Card colour</label><input id="wp_c" type="color" className="wcol" value={form.picked ? form.colour! : "#e6e6e6"} onChange={(e) => set({ colour: e.target.value, picked: true })} />{form.picked ? null : <div className="sub">{form.colour ? "A colour is set. Pick one only to change it." : "A soft colour is chosen for you unless you pick one."}</div>}</div>
            {form.ext && <div><label htmlFor="wp_l">Details link</label><input id="wp_l" inputMode="url" placeholder="https://" value={form.link} onChange={(e) => set({ link: e.target.value })} /></div>}
          </div>
          <div className="wck"><label><input type="checkbox" checked={form.ext} onChange={(e) => set({ ext: e.target.checked })} />Details are on another website</label></div>
          {msg && <div className="sub" role="alert">{msg}</div>}
          <div className="acts"><button disabled={busy} onClick={save}>{form.id ? "Save changes" : "Add program"}</button><button className="o" onClick={() => { setForm(null); setMsg(null); }}>Cancel</button></div>
        </div>
      )}
      <div className="card tw">
        <CardH title="Programs" act={form ? undefined : <button onClick={() => { setMsg(null); setForm(EMPTY); window.scrollTo(0, 0); }}>Add program</button>} />
        <div className="filt" style={{ margin: "0 0 8px" }}>
          <div><label htmlFor="wpq">Search</label><input id="wpq" value={u.q} placeholder="Search program" onChange={(e) => setU({ q: e.target.value, p: "0" })} /></div>
          {filtered && <div style={{ alignSelf: "end" }}><a className="lk" href="#" onClick={(e) => { e.preventDefault(); clearU(); }}>Clear filters</a></div>}
        </div>
        {msg && !form && <div className="sub" role="alert">{msg}</div>}
        {all && <Pager total={rows.length} page={page} size={size} onPage={(n) => setU({ p: String(n) })} onSize={setSize} label="programs" />}
        {all === null ? <p className="sub">Loading…</p> : rows.length === 0 ? <p className="sub">No programs found.</p> : (
          <table className="stt">
            <thead><tr><th>Program</th><th>Image</th>{showSetup && <th>Used in Program setup</th>}<th /></tr></thead>
            <tbody>
              {rows.slice(page * size, page * size + size).map(({ p, depth }) => (
                <tr key={p.id}>
                  <td data-l="Program" style={depth ? { paddingLeft: 10 + depth * 20 } : undefined}>{p.name}{p.sub_text ? <div className="sub">{p.sub_text}</div> : null}{p.parent_id && nameOf(p.parent_id) ? <div className="sub">Inside {nameOf(p.parent_id)}</div> : null}</td>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <td data-l="Image">{p.image_url ? <img className="wimg" src={p.image_url} alt="" loading="lazy" /> : <span className="sub">none</span>}</td>
                  {showSetup && <td data-l="Used in Program setup">{setups[p.id]?.join(", ") ?? <span className="sub">not linked</span>}</td>}
                  <td style={{ textAlign: "right" }}><div className="acts" style={{ justifyContent: "flex-end" }}><button className="o sm" onClick={() => edit(p)}>Edit</button><button className="o sm" onClick={() => remove(p)}>Delete</button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </SetPage>
  );
}
