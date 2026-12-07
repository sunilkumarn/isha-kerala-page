"use client";

import { CityOptions, useDistricts } from "../../CityOptions";
import { useCallback, useEffect, useMemo, useState } from "react";
import Pager, { usePageSize, useUrlState } from "../../Pager";
import { supabase } from "@/lib/supabase";
import { isAdmin } from "@/lib/scheduling";
import { useMe } from "../../MeContext";
import { CardH, SetPage } from "../../SetPage";

type T = { id: string; city_id: string; name: string; address: string | null; pincode: string | null; google_maps_url: string | null; name_ml: string | null; address_ml: string | null; cities: { name: string } | null };
type C = { id: string; name: string };
type F = { id: string | null; city_id: string; name: string; address: string; pin: string; map: string; nml: string; aml: string };

export default function TemplesPage() {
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
      supabase.from("temples").select("id, city_id, name, address, pincode, google_maps_url, name_ml, address_ml, cities(name)").or("active.is.null,active.eq.true").order("name").limit(3000),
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
    return rows.filter((t) => (!centre || t.city_id === centre) && (!s || `${t.name} ${t.pincode ?? ""}`.toLowerCase().includes(s)))
      .sort((a, b) => (a.cities?.name ?? "").localeCompare(b.cities?.name ?? "") || a.name.localeCompare(b.name));
  }, [rows, centre, q]);

  const save = async () => {
    if (!form || !form.city_id || !form.name.trim()) return setMsg("Choose a centre and give the temple a name.");
    const body = { city_id: form.city_id, name: form.name.trim(), address: form.address.trim() || null, pincode: form.pin.trim() || null, google_maps_url: form.map.trim() || null, name_ml: form.nml.trim() || null, address_ml: form.aml.trim() || null };
    const res = form.id ? await supabase.from("temples").update(body).eq("id", form.id) : await supabase.from("temples").insert({ ...body, active: true });
    if (res.error) return setMsg(res.error.code === "23505" ? "This centre already has a temple with that name." : res.error.message);
    setForm(null); setMsg(null); load();
  };

  const remove = async (t: T) => {
    if (!confirm(`Remove this temple for ${t.cities?.name}?\n\n${t.name}\n\nOld requests keep their temple. It only stops appearing as a choice on the form.`)) return;
    const { error } = await supabase.from("temples").update({ active: false }).eq("id", t.id);
    if (error) setMsg(error.message); else load();
  };

  return (
    <SetPage title="Temples" sub="Temples for Rudraksha Diksha and other temple offerings. The request form fills in the address and pincode when one is picked.">
      {form && (
        <div className="card">
          <h2>{form.id ? "Edit temple" : "Add temple"}</h2>
          <div className="f">
            <div><label htmlFor="t_c">Centre</label>
              <select id="t_c" value={form.city_id} onChange={(e) => setForm({ ...form, city_id: e.target.value })}>
                <option value="">Choose centre</option><CityOptions cities={cities} districts={districts} />
              </select></div>
            <div><label htmlFor="t_n">Temple name</label><input id="t_n" maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div><label htmlFor="t_a">Address</label><input id="t_a" maxLength={250} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
            <div><label htmlFor="t_p">Pincode</label><input id="t_p" inputMode="numeric" maxLength={6} value={form.pin} onChange={(e) => setForm({ ...form, pin: e.target.value })} /></div>
            <div><label htmlFor="t_m">Map link</label><input id="t_m" inputMode="url" value={form.map} onChange={(e) => setForm({ ...form, map: e.target.value })} /></div>
            <div><label htmlFor="t_nm">Temple name in Malayalam</label><input id="t_nm" lang="ml" maxLength={200} value={form.nml} onChange={(e) => setForm({ ...form, nml: e.target.value })} /></div>
            <div><label htmlFor="t_am">Address in Malayalam</label><input id="t_am" lang="ml" maxLength={400} value={form.aml} onChange={(e) => setForm({ ...form, aml: e.target.value })} /></div>
          </div>
          <div className="acts"><button onClick={save}>{form.id ? "Save changes" : "Add temple"}</button><button className="o" onClick={() => setForm(null)}>Cancel</button></div>
        </div>
      )}
      <div className="card tw">
        <CardH title="Temples" act={ed ? <button onClick={() => { setForm({ id: null, city_id: centre, name: "", address: "", pin: "", map: "", nml: "", aml: "" }); window.scrollTo(0, 0); }}>Add temple</button> : undefined} />
        <div className="filt" style={{ margin: "0 0 8px" }}>
          <div><label htmlFor="tf">Centre</label>
            <select id="tf" value={centre} onChange={(e) => setCentre(e.target.value)}>
              <option value="">All centres</option><CityOptions cities={cities} districts={districts} />
            </select></div>
          <div><label htmlFor="tq">Search</label><input id="tq" value={q} placeholder="Search temple or pincode" onChange={(e) => setQ(e.target.value)} /></div>
          {filtered && <div style={{ alignSelf: "end" }}><a className="lk" href="#" onClick={(e) => { e.preventDefault(); clearU(); }}>Clear filters</a></div>}
        </div>
        {msg && <div className="sub" role="status">{msg}</div>}
        <Pager total={list.length} page={page} size={size} onPage={setPage} onSize={setSize} label="temples" />
        {list.length ? (
          <table className="stt">
            <thead><tr><th>Temple</th><th>Centre</th><th>Malayalam</th><th>Pincode</th><th>Map link</th><th /></tr></thead>
            <tbody>
              {list.slice(page * size, page * size + size).map((t) => (
                <tr key={t.id}>
                  <td data-l="Temple">{t.name}{t.address ? <div className="sub">{t.address}</div> : null}</td>
                  <td data-l="Centre">{t.cities?.name}</td>
                  <td data-l="Malayalam" lang="ml">{t.name_ml || <span className="sub">not added</span>}</td>
                  <td data-l="Pincode">{t.pincode || <span className="sub">not set</span>}</td>
                  <td data-l="Map link">{t.google_maps_url ? <a href={t.google_maps_url} target="_blank" rel="noopener noreferrer">Open</a> : <span className="sub">none</span>}</td>
                  <td style={{ textAlign: "right" }}>{ed && <div className="acts" style={{ justifyContent: "flex-end" }}><button className="o sm" onClick={() => { setForm({ id: t.id, city_id: t.city_id, name: t.name, address: t.address ?? "", pin: t.pincode ?? "", map: t.google_maps_url ?? "", nml: t.name_ml ?? "", aml: t.address_ml ?? "" }); window.scrollTo(0, 0); }}>Edit</button><button className="o sm" onClick={() => remove(t)}>Remove</button></div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="sub">No temples found.</p>}
      </div>
    </SetPage>
  );
}
