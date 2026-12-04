"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { SHORT_KINDS } from "@/lib/scheduling";
import { useMe } from "../../MeContext";
import { SetPage } from "../../SetPage";
import { Ic } from "../../Icons";

type Link = { id: string; city_id: string; kind: string; place: string; url: string };
type City = { id: string; name: string };
const PER = 10;

/** The map of registration short links: for each centre and program type (and town, where a centre has several), the link used for Ashram-registered programs. */
export default function ShortLinksPage() {
  const me = useMe();
  const [cities, setCities] = useState<City[]>([]);
  const [links, setLinks] = useState<Link[]>([]);
  const [q, setQ] = useState("");
  const [only, setOnly] = useState(false);
  const [pg, setPg] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [edit, setEdit] = useState<Record<string, { url: string; place: string }>>({});
  const [add, setAdd] = useState<Record<string, { kind: string; place: string; url: string }>>({});

  const load = useCallback(async () => {
    const [c, l] = await Promise.all([
      supabase.from("cities").select("id, name").order("name").limit(1000),
      supabase.from("short_links").select("id, city_id, kind, place, url").order("kind").order("place").limit(3000),
    ]);
    const err = c.error ?? l.error;
    if (err) setMsg(err.message);
    setCities((c.data ?? []) as City[]);
    setLinks((l.data ?? []) as Link[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  const byCity = useMemo(() => {
    const m: Record<string, Link[]> = {};
    for (const l of links) (m[l.city_id] ||= []).push(l);
    return m;
  }, [links]);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return cities.filter((c) => (!t || c.name.toLowerCase().includes(t)) && (!only || byCity[c.id]?.length));
  }, [cities, q, only, byCity]);
  const pages = Math.max(1, Math.ceil(rows.length / PER));
  const cur = Math.min(pg, pages - 1);
  const shown = rows.slice(cur * PER, cur * PER + PER);

  const okUrl = (u: string) => /^https?:\/\/\S+\.\S+/.test(u.trim());
  const fix = (u: string) => { const t = u.trim(); return /^https?:\/\//i.test(t) ? t : `https://${t}`; };

  async function save(l: Link) {
    const e = edit[l.id];
    if (!e) return;
    const url = fix(e.url);
    if (!okUrl(url)) return setMsg("Enter a full link such as https://isha.co/thrissur.");
    setMsg(null);
    const { error } = await supabase.from("short_links").update({ url, place: e.place.trim(), updated_by: me?.email, updated_at: new Date().toISOString() }).eq("id", l.id);
    if (error) return setMsg(error.code === "23505" ? "That centre already has a link for this type and place." : error.message);
    setEdit(({ [l.id]: _, ...rest }) => rest);
    await load();
  }
  async function remove(l: Link) {
    const { error } = await supabase.from("short_links").delete().eq("id", l.id);
    if (error) return setMsg(error.message);
    await load();
  }
  async function addOne(cid: string) {
    const a = add[cid] ?? { kind: SHORT_KINDS[0], place: "", url: "" };
    const url = fix(a.url);
    if (!okUrl(url)) return setMsg("Enter a full link such as https://isha.co/thrissur.");
    setMsg(null);
    const { error } = await supabase.from("short_links").insert({ city_id: cid, kind: a.kind || SHORT_KINDS[0], place: a.place.trim(), url, updated_by: me?.email });
    if (error) return setMsg(error.code === "23505" ? "That centre already has a link for this type and place. Edit it instead." : error.message);
    setAdd(({ [cid]: _, ...rest }) => rest);
    await load();
  }

  return (
    <SetPage title="Short links" sub="The registration short link for each centre and program type. The web update person sees the matching link pre-filled when marking an Ashram program as web updated.">
      {msg && <div className="card" role="alert"><div className="sub" style={{ color: "#B3261E", fontWeight: 600 }}>{msg}</div></div>}
      <div className="card">
        <div className="f">
          <div><label htmlFor="sl_q">Find a centre</label><input id="sl_q" value={q} onChange={(e) => { setQ(e.target.value); setPg(0); }} placeholder="Centre name" /></div>
          <div><label htmlFor="sl_o">Show</label>
            <select id="sl_o" value={only ? "has" : "all"} onChange={(e) => { setOnly(e.target.value === "has"); setPg(0); }}>
              <option value="all">All centres</option><option value="has">Only centres with links</option>
            </select>
          </div>
        </div>
        <div className="sub">A centre that runs a program in more than one town can have several links for the same type. Give each its place, for example Edakkad under Kollam; leave place blank for the centre&rsquo;s main link.</div>
      </div>
      <div className="rqpg">
        <span className="sub">{rows.length ? `Showing ${cur * PER + 1} to ${Math.min(rows.length, cur * PER + PER)} of ${rows.length}` : "Showing 0 of 0"}</span>
        <div className="acts pg">
          <button className="o" disabled={cur <= 0} onClick={() => setPg(cur - 1)}>Previous</button>
          <button className="o" disabled={cur >= pages - 1} onClick={() => setPg(cur + 1)}>Next</button>
        </div>
      </div>
      {shown.map((c) => {
        const list = byCity[c.id] ?? [];
        const a = add[c.id] ?? { kind: SHORT_KINDS[0], place: "", url: "" };
        return (
          <div className="card" key={c.id}>
            <h2>{c.name}</h2>
            {list.length === 0 && <div className="sub">No links yet.</div>}
            {list.map((l) => {
              const e = edit[l.id];
              return (
                <div key={l.id} className="f" style={{ gridTemplateColumns: "120px minmax(0,1fr) minmax(0,160px) auto", alignItems: "end" }}>
                  <div><label>Type</label><b>{l.kind}</b></div>
                  <div><label htmlFor={`u${l.id}`}>Link</label><input id={`u${l.id}`} inputMode="url" value={e ? e.url : l.url} onChange={(ev) => setEdit({ ...edit, [l.id]: { url: ev.target.value, place: e?.place ?? l.place } })} /></div>
                  <div><label htmlFor={`p${l.id}`}>Place</label><input id={`p${l.id}`} value={e ? e.place : l.place} placeholder="Main" onChange={(ev) => setEdit({ ...edit, [l.id]: { url: e?.url ?? l.url, place: ev.target.value } })} /></div>
                  <div className="acts" style={{ marginTop: 0 }}>
                    {e && <button onClick={() => save(l)}>Save</button>}
                    {e && <button className="o" onClick={() => setEdit(({ [l.id]: _, ...rest }) => rest)}>Cancel</button>}
                    {!e && <a className="o" href={l.url} target="_blank" rel="noreferrer" aria-label={`Open ${l.url}`} style={{ display: "inline-flex", alignItems: "center", minHeight: 38, padding: "0 10px", border: "1.5px solid var(--line)", borderRadius: 10 }}><Ic n="ext" /></a>}
                    {!e && <button className="o dg" onClick={() => remove(l)}>Remove</button>}
                  </div>
                </div>
              );
            })}
            <div className="f" style={{ gridTemplateColumns: "120px minmax(0,1fr) minmax(0,160px) auto", alignItems: "end", borderTop: "1px solid var(--line)", paddingTop: 10 }}>
              <div><label htmlFor={`k${c.id}`}>Add type</label>
                <select id={`k${c.id}`} value={a.kind} onChange={(ev) => setAdd({ ...add, [c.id]: { ...a, kind: ev.target.value } })}>{SHORT_KINDS.map((k) => <option key={k}>{k}</option>)}</select></div>
              <div><label htmlFor={`au${c.id}`}>Link</label><input id={`au${c.id}`} inputMode="url" placeholder="https://isha.co/…" value={a.url} onChange={(ev) => setAdd({ ...add, [c.id]: { ...a, url: ev.target.value } })} /></div>
              <div><label htmlFor={`ap${c.id}`}>Place</label><input id={`ap${c.id}`} placeholder="Main" value={a.place} onChange={(ev) => setAdd({ ...add, [c.id]: { ...a, place: ev.target.value } })} /></div>
              <button disabled={!a.url.trim()} onClick={() => addOne(c.id)}>Add link</button>
            </div>
          </div>
        );
      })}
    </SetPage>
  );
}
