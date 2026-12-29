"use client";

import { CityOptions, useDistricts } from "../../CityOptions";
import { useCallback, useEffect, useMemo, useState } from "react";
import Pager, { usePageSize, useUrlState } from "../../Pager";
import { supabase } from "@/lib/supabase";
import { isAdmin } from "@/lib/scheduling";
import { BOARDING_COLS, type BoardingPoint } from "@/lib/boarding";
import { useMe } from "../../MeContext";
import { CardH, SetPage } from "../../SetPage";

type T = BoardingPoint & { cities: { name: string } | null };
type C = { id: string; name: string };
type F = { id: string | null; city_id: string; name: string; address: string; map: string; nml: string };

export default function BoardingPointsPage() {
  const ed = isAdmin(useMe());
  const [rows, setRows] = useState<T[]>([]);
  const [cities, setCities] = useState<C[]>([]);
  const districts = useDistricts();
  const [u, setU, clearU, filtered] = useUrlState({ c: "", q: "", p: "0" });
  const [size, setSize] = usePageSize();
  const centre = u.c, q = u.q, page = Number(u.p) || 0;
  const setCentre = (v: string) => setU({ c: v, p: "0" });
  const setQ = (v: string) => setU({ q: v, p: "0" });
  const setPage = (n: number) => setU({ p: String(n) });
  const [form, setForm] = useState<F | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [t, c] = await Promise.all([
      supabase.from("boarding_points").select(`${BOARDING_COLS}, cities(name)`).eq("active", true).order("name").limit(3000),
      supabase.from("cities").select("id, name").order("name"),
    ]);
    const err = t.error ?? c.error;
    if (err) setMsg(err.message);
    setRows((t.data ?? []) as unknown as T[]);
    setCities((c.data ?? []) as C[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  const list = useMemo(() => {
    const s = q.toLowerCase();
    return rows.filter((t) => (!centre || t.city_id === centre) && (!s || `${t.name} ${t.address ?? ""}`.toLowerCase().includes(s)))
      .sort((a, b) => (a.cities?.name ?? "").localeCompare(b.cities?.name ?? "") || a.name.localeCompare(b.name));
  }, [rows, centre, q]);

  const save = async () => {
    if (!form || !form.city_id || !form.name.trim()) return setMsg("Choose a centre and give the boarding point a name.");
    if (!form.id && !form.nml.trim()) return setMsg("Add the name in Malayalam as well. It goes on the posters.");
    if (form.map.trim() && !/^https?:\/\//i.test(form.map.trim())) return setMsg("The map link should start with https://.");
    const body = { city_id: form.city_id, name: form.name.trim().replace(/\s+/g, " "), address: form.address.trim() || null, map_url: form.map.trim() || null, name_ml: form.nml.trim() || null };
    let res = form.id ? await supabase.from("boarding_points").update(body).eq("id", form.id).select("id") : await supabase.from("boarding_points").insert(body).select("id");
    if (!form.id && res.error?.code === "23505") {
      // The name may belong to one that was removed: adding it again brings it back.
      const old = await supabase.from("boarding_points").select("id, name").eq("city_id", form.city_id).eq("active", false).limit(1000);
      const was = (old.data ?? []).find((x) => x.name.toLowerCase() === body.name.toLowerCase());
      if (was) res = await supabase.from("boarding_points").update({ ...body, active: true }).eq("id", was.id).select("id");
    }
    if (res.error) return setMsg(res.error.code === "23505" ? "This centre already has, or had, a boarding point with that name." : res.error.message);
    setForm(null); setMsg(null); load();
  };

  const remove = async (t: T) => {
    if (!confirm(`Remove this boarding point for ${t.cities?.name}?\n\n${t.name}\n\nOld requests keep it. It only stops appearing as a choice.`)) return;
    const { error } = await supabase.from("boarding_points").update({ active: false }).eq("id", t.id);
    if (error) setMsg(error.message); else load();
  };

  return (
    <SetPage title="Boarding points" sub="Where trips and visits start. The request form offers these for the centre and fills in the Malayalam and the map link. A confirmed trip adds a new one by itself.">
      {form && (
        <div className="card">
          <h2>{form.id ? "Edit boarding point" : "Add boarding point"}</h2>
          <div className="f">
            <div><label htmlFor="t_c">Centre</label>
              <select id="t_c" value={form.city_id} onChange={(e) => setForm({ ...form, city_id: e.target.value })}>
                <option value="">Choose centre</option><CityOptions cities={cities} districts={districts} />
              </select></div>
            <div><label htmlFor="t_n">Boarding point</label><input id="t_n" maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div><label htmlFor="t_a">Address</label><input id="t_a" maxLength={250} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
            <div><label htmlFor="t_m">Map link</label><input id="t_m" inputMode="url" value={form.map} onChange={(e) => setForm({ ...form, map: e.target.value })} /></div>
            <div><label htmlFor="t_nm">Boarding point in Malayalam</label><input id="t_nm" lang="ml" maxLength={300} value={form.nml} onChange={(e) => setForm({ ...form, nml: e.target.value })} /></div>
          </div>
          <div className="acts"><button onClick={save}>{form.id ? "Save changes" : "Add boarding point"}</button><button className="o" onClick={() => setForm(null)}>Cancel</button></div>
        </div>
      )}
      <div className="card tw">
        <CardH title="Boarding points" act={ed ? <button onClick={() => { setForm({ id: null, city_id: centre, name: "", address: "", map: "", nml: "" }); window.scrollTo(0, 0); }}>Add boarding point</button> : undefined} />
        <div className="filt" style={{ margin: "0 0 8px" }}>
          <div><label htmlFor="tf">Centre</label>
            <select id="tf" value={centre} onChange={(e) => setCentre(e.target.value)}>
              <option value="">All centres</option><CityOptions cities={cities} districts={districts} />
            </select></div>
          <div><label htmlFor="tq">Search</label><input id="tq" value={q} placeholder="Search boarding point" onChange={(e) => setQ(e.target.value)} /></div>
          {filtered && <div style={{ alignSelf: "end" }}><a className="lk" href="#" onClick={(e) => { e.preventDefault(); clearU(); }}>Clear filters</a></div>}
        </div>
        {msg && <div className="sub" role="status">{msg}</div>}
        <Pager total={list.length} page={page} size={size} onPage={setPage} onSize={setSize} label="boarding points" />
        {list.length ? (
          <table className="stt">
            <thead><tr><th>Boarding point</th><th>Centre</th><th>Malayalam</th><th>Last trip</th><th>Map link</th><th /></tr></thead>
            <tbody>
              {list.slice(page * size, page * size + size).map((t) => (
                <tr key={t.id}>
                  <td data-l="Boarding point">{t.name}{t.address ? <div className="sub">{t.address}</div> : null}</td>
                  <td data-l="Centre">{t.cities?.name}</td>
                  <td data-l="Malayalam" lang="ml">{t.name_ml || <span className="sub">not added</span>}</td>
                  <td data-l="Last trip">{t.last_used ? new Date(`${t.last_used}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : <span className="sub">none yet</span>}</td>
                  <td data-l="Map link">{t.map_url ? <a href={t.map_url} target="_blank" rel="noopener noreferrer">Open</a> : <span className="sub">none</span>}</td>
                  <td style={{ textAlign: "right" }}>{ed && <div className="acts" style={{ justifyContent: "flex-end" }}><button className="o sm" onClick={() => { setForm({ id: t.id, city_id: t.city_id, name: t.name, address: t.address ?? "", map: t.map_url ?? "", nml: t.name_ml ?? "" }); window.scrollTo(0, 0); }}>Edit</button><button className="o sm" onClick={() => remove(t)}>Remove</button></div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="sub">No boarding points found.</p>}
      </div>
    </SetPage>
  );
}
