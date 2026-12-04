"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { SHORT_KINDS, kindLabel } from "@/lib/scheduling";
import { useMe } from "../../MeContext";
import { SetPage } from "../../SetPage";
import { Ic } from "../../Icons";
import { DORDER } from "../../CityOptions";

type Link = { id: string; city_id: string; kind: string; place: string; url: string };
type City = { id: string; name: string; district: string };
type Edit = { cid: string; kind: string; id: string | null; url: string; place: string };
const PER = 12;
const short = (u: string) => u.replace(/^https?:\/\//i, "").replace(/\/$/, "");
const okUrl = (u: string) => /^https?:\/\/\S+\.\S+/.test(u.trim());
const fix = (u: string) => { const t = u.trim(); return /^https?:\/\//i.test(t) ? t : `https://${t}`; };

/** The map of registration short links: centres down the side, programs across the top. A filter bar narrows it by centre, district, program and what is missing. */
export default function ShortLinksPage() {
  const me = useMe();
  const [cities, setCities] = useState<City[]>([]);
  const [links, setLinks] = useState<Link[]>([]);
  const [q, setQ] = useState("");
  const [dist, setDist] = useState("");
  const [progs, setProgs] = useState<string[]>([]);
  const [view, setView] = useState<"all" | "has" | "missing">("all");
  const [pg, setPg] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [ed, setEd] = useState<Edit | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const [c, s, l] = await Promise.all([
      supabase.from("cities").select("id, name").order("name").limit(1000),
      supabase.from("centre_settings").select("city_id, district").limit(1000),
      supabase.from("short_links").select("id, city_id, kind, place, url").order("place").limit(3000),
    ]);
    const err = c.error ?? l.error;
    if (err) setMsg(err.message);
    const dm: Record<string, string> = {};
    for (const x of (s.data ?? []) as { city_id: string; district: string | null }[]) dm[x.city_id] = x.district ?? "";
    const known = (s.data ?? []).length > 0;
    setCities(((c.data ?? []) as { id: string; name: string }[]).filter((x) => !known || x.id in dm).map((x) => ({ ...x, district: dm[x.id] || "Other" })));
    setLinks((l.data ?? []) as Link[]);
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!ed) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setEd(null); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [ed]);

  const cell = useMemo(() => {
    const m: Record<string, Link[]> = {};
    for (const l of links) (m[`${l.city_id}|${l.kind}`] ||= []).push(l);
    return m;
  }, [links]);
  const cols = progs.length ? SHORT_KINDS.filter((k) => progs.includes(k)) : [...SHORT_KINDS];
  const districts = useMemo(() => DORDER.concat(["Other"]).filter((d) => cities.some((c) => c.district === d)), [cities]);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return cities.filter((c) => {
      if (t && !c.name.toLowerCase().includes(t)) return false;
      if (dist && c.district !== dist) return false;
      const have = cols.filter((k) => cell[`${c.id}|${k}`]?.length).length;
      if (view === "has") return have > 0;
      if (view === "missing") return progs.length ? have < cols.length : have === 0;
      return true;
    });
  }, [cities, q, dist, view, cols, cell, progs.length]);
  const pages = Math.max(1, Math.ceil(rows.length / PER));
  const cur = Math.min(pg, pages - 1);
  const shown = rows.slice(cur * PER, cur * PER + PER);
  const withLinks = new Set(links.map((l) => l.city_id)).size;
  const filtered = !!(q || dist || progs.length || view !== "all");

  function reset() { setQ(""); setDist(""); setProgs([]); setView("all"); setPg(0); }
  function open(cid: string, kind: string, l?: Link) { setMsg(null); setCopied(false); setEd({ cid, kind, id: l?.id ?? null, url: l?.url ?? "", place: l?.place ?? "" }); }

  async function save() {
    if (!ed) return;
    const url = fix(ed.url);
    if (!okUrl(url)) return setMsg("Enter a full link such as https://isha.co/thrissur.");
    setMsg(null);
    const row = { url, place: ed.place.trim(), updated_by: me?.email, updated_at: new Date().toISOString() };
    const { error } = ed.id
      ? await supabase.from("short_links").update(row).eq("id", ed.id)
      : await supabase.from("short_links").insert({ ...row, city_id: ed.cid, kind: ed.kind });
    if (error) return setMsg(error.code === "23505" ? "This centre already has a link for this program and place. Open that one to change it, or give this one a different place." : error.message);
    setEd(null);
    await load();
  }
  async function remove() {
    if (!ed?.id) return;
    const { error } = await supabase.from("short_links").delete().eq("id", ed.id);
    if (error) return setMsg(error.message);
    setEd(null);
    await load();
  }
  const edCity = ed ? cities.find((c) => c.id === ed.cid)?.name : "";

  return (
    <SetPage title="Short links" sub="Registration short links for Ashram programs, by centre and program. The web update person sees the matching link pre-filled when marking a program as web updated.">
      <div className="slx-stats">
        <div><b>{links.length}</b><span>links</span></div>
        <div><b>{withLinks}</b><span>centres with links</span></div>
        <div><b>{Math.max(0, cities.length - withLinks)}</b><span>centres with none</span></div>
      </div>

      <div className="card slx-bar">
        <div className="slx-row">
          <div className="slx-find"><Ic n="search" /><input aria-label="Find a centre" placeholder="Find a centre" value={q} onChange={(e) => { setQ(e.target.value); setPg(0); }} /></div>
          <select aria-label="District" value={dist} onChange={(e) => { setDist(e.target.value); setPg(0); }}>
            <option value="">All districts</option>
            {districts.map((d) => <option key={d}>{d}</option>)}
          </select>
          <div className="seg" role="group" aria-label="Show">
            {([["all", "All"], ["has", "Has links"], ["missing", "Missing"]] as const).map(([v, l]) => (
              <button key={v} className={view === v ? "on" : ""} onClick={() => { setView(v); setPg(0); }}>{l}</button>
            ))}
          </div>
        </div>
        <div className="slx-chips" role="group" aria-label="Programs">
          {SHORT_KINDS.map((k) => {
            const on = progs.includes(k);
            return <button key={k} className={`fch${on ? " on" : ""}`} aria-pressed={on} onClick={() => { setProgs(on ? progs.filter((x) => x !== k) : [...progs, k]); setPg(0); }}>{kindLabel(k)}</button>;
          })}
          {filtered && <button className="o sm" onClick={reset}>Clear filters</button>}
        </div>
        {view === "missing" && <div className="sub">{progs.length ? "Centres with no link for at least one chosen program." : "Centres with no links at all. Choose programs above to see gaps by program."}</div>}
      </div>

      {msg && !ed && <div className="card" role="alert"><div className="sub" style={{ color: "#B3261E", fontWeight: 600 }}>{msg}</div></div>}

      <div className="rqpg">
        <span className="sub">{rows.length ? `Showing ${cur * PER + 1} to ${Math.min(rows.length, cur * PER + PER)} of ${rows.length} centres` : "No centres match these filters"}</span>
        <div className="acts pg">
          <button className="o" disabled={cur <= 0} onClick={() => setPg(cur - 1)}>Previous</button>
          <button className="o" disabled={cur >= pages - 1} onClick={() => setPg(cur + 1)}>Next</button>
        </div>
      </div>

      <div className="slx-grid">
        {shown.map((c) => {
          const have = cols.filter((k) => cell[`${c.id}|${k}`]?.length);
          const empty = cols.filter((k) => !cell[`${c.id}|${k}`]?.length);
          return (
            <section className="slx-card" key={c.id} aria-label={c.name}>
              <header><h3>{c.name}</h3><small>{c.district}</small></header>
              {have.length === 0 && <div className="sub">No links yet.</div>}
              {have.map((k) => (
                <div className="slx-prog" key={k}>
                  <span className="slx-pn">{kindLabel(k)}</span>
                  <div className="slx-links">
                    {(cell[`${c.id}|${k}`] ?? []).map((l) => (
                      <button key={l.id} className="slx-pill" onClick={() => open(c.id, k, l)} title={l.url}>
                        {l.place && <em>{l.place}</em>}<span>{short(l.url)}</span>
                      </button>
                    ))}
                    <button className="slx-add more" onClick={() => open(c.id, k)} aria-label={`Add another ${kindLabel(k)} link for ${c.name}`} title="Add another link for another place">+</button>
                  </div>
                </div>
              ))}
              {empty.length > 0 && (
                <div className="slx-miss">
                  <span className="slx-pn">{progs.length ? "Missing" : "Add"}</span>
                  <div className="slx-links">
                    {empty.map((k) => <button key={k} className="slx-ghost" onClick={() => open(c.id, k)}>+ {kindLabel(k)}</button>)}
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>

      {ed && (
        <div className="slx-ov" role="dialog" aria-modal="true" aria-label="Short link" onClick={() => setEd(null)}>
          <div className="slx-dg" onClick={(e) => e.stopPropagation()}>
            <h2>{edCity}</h2>
            <div className="sub">{kindLabel(ed.kind)}{ed.id ? "" : " · new link"}</div>
            <label htmlFor="slx_u">Short link</label>
            <input id="slx_u" autoFocus inputMode="url" placeholder="https://isha.co/…" value={ed.url} onChange={(e) => setEd({ ...ed, url: e.target.value })} />
            <label htmlFor="slx_p">Place <span className="sub">only if this centre has different links for different towns</span></label>
            <input id="slx_p" placeholder="Main" value={ed.place} onChange={(e) => setEd({ ...ed, place: e.target.value })} />
            {msg && <div className="sub" role="alert" style={{ color: "#B3261E", fontWeight: 600 }}>{msg}</div>}
            <div className="acts">
              <button disabled={!ed.url.trim()} onClick={save}>Save</button>
              <button className="o" onClick={() => setEd(null)}>Cancel</button>
              {ed.id && <button className="o" onClick={() => { try { navigator.clipboard.writeText(ed.url).then(() => setCopied(true), () => {}); } catch { /* ignore */ } }}>{copied ? "Copied" : "Copy"}</button>}
              {ed.id && <a className="o slx-open" href={ed.url} target="_blank" rel="noreferrer">Open <Ic n="ext" /></a>}
              {ed.id && <button className="o dg" onClick={remove} style={{ marginLeft: "auto" }}>Remove</button>}
            </div>
          </div>
        </div>
      )}
    </SetPage>
  );
}
