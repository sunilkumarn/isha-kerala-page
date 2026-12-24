"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { slugify } from "@/lib/slugify";
import { supabase } from "@/lib/supabase";
import { uploadCityImage } from "@/lib/upload-city-image";
import Pager, { usePageSize, useUrlState } from "../../Pager";
import { CardH, SetPage } from "../../SetPage";

type C = { id: string; name: string; slug: string | null; image_url: string | null };

export default function CentreImagesPage() {
  const [all, setAll] = useState<C[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [u, setU, clearU, filtered] = useUrlState({ q: "", m: "", p: "0" });
  const [size, setSize] = usePageSize();
  const page = Number(u.p) || 0;
  const file = useRef<HTMLInputElement>(null);   // one file chooser for the list; pick is the centre it was opened for
  const pick = useRef<C | null>(null);
  const load = useCallback(async () => {
    const r = await supabase.from("cities").select("id, name, slug, image_url").order("name");
    if (r.error) setMsg(r.error.message);
    setAll((r.data ?? []) as C[]);
  }, []);
  useEffect(() => { load(); }, [load]);
  const rows = useMemo(() => { const t = u.q.trim().toLowerCase(); return (all ?? []).filter((c) => (!t || c.name.toLowerCase().includes(t)) && (!u.m || !c.image_url)); }, [all, u.q, u.m]);

  const put = async (c: C, file: File | null | undefined) => {
    if (!file) return;
    if (file.type !== "image/jpeg") return setMsg("Choose a JPG image.");
    setBusy(c.id); setMsg(null);
    try {
      const { publicUrl } = await uploadCityImage({ file, slug: c.slug || slugify(c.name) });
      const { error } = await supabase.rpc("set_city_image", { p_city: c.id, p_url: publicUrl });
      if (error) throw new Error(error.message);
      setMsg(`Image saved for ${c.name}.`); await load();
    } catch (e) { setMsg(e instanceof Error ? e.message : "Could not save the image."); }
    setBusy(null);
  };

  return (
    <SetPage title="Centre images" sub="The picture of each centre on the public website, as a JPG. Centres themselves are added by an admin, in Centres.">
      <div className="card tw">
        <CardH title="Centres" />
        <div className="filt" style={{ margin: "0 0 8px" }}>
          <div><label htmlFor="ciq">Search</label><input id="ciq" value={u.q} placeholder="Search centre" onChange={(e) => setU({ q: e.target.value, p: "0" })} /></div>
          <div><label htmlFor="cim">Show</label><select id="cim" value={u.m} onChange={(e) => setU({ m: e.target.value, p: "0" })}><option value="">All centres</option><option value="1">Without an image</option></select></div>
          {filtered && <div style={{ alignSelf: "end" }}><a className="lk" href="#" onClick={(e) => { e.preventDefault(); clearU(); }}>Clear filters</a></div>}
        </div>
        <input ref={file} type="file" accept="image/jpeg" hidden onChange={(e) => { if (pick.current) void put(pick.current, e.target.files?.[0]); e.target.value = ""; }} />
        {msg && <div className="sub" role="status">{msg}</div>}
        {all && <Pager total={rows.length} page={page} size={size} onPage={(n) => setU({ p: String(n) })} onSize={setSize} label="centres" />}
        {all === null ? <p className="sub">Loading…</p> : rows.length === 0 ? <p className="sub">No centres found.</p> : (
          <table className="stt wnar">
            <thead><tr><th>Centre</th><th>Image</th><th /></tr></thead>
            <tbody>
              {rows.slice(page * size, page * size + size).map((c) => (
                <tr key={c.id}>
                  <td data-l="Centre">{c.name}</td>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <td data-l="Image">{c.image_url ? <img className="wimg" src={c.image_url} alt="" loading="lazy" /> : <span className="sub">none</span>}</td>
                  <td style={{ textAlign: "right" }}>
                    <div className="acts" style={{ justifyContent: "flex-end" }}>
                      <button className="o sm" disabled={!!busy} aria-label={`${c.image_url ? "Replace" : "Add"} the image for ${c.name}`} onClick={() => { pick.current = c; file.current?.click(); }}>{busy === c.id ? "Saving…" : c.image_url ? "Replace image" : "Add image"}</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </SetPage>
  );
}
