"use client";

import { CityOptions, useDistricts } from "../../CityOptions";
import { useCallback, useEffect, useMemo, useState } from "react";
import Pager, { usePageSize, useUrlState } from "../../Pager";
import { supabase } from "@/lib/supabase";
import { isAdmin, venueAddr } from "@/lib/scheduling";
import VenueForm, { looksBoarding, type VenueDraft } from "../../VenueForm";
import { useMe } from "../../MeContext";
import { CardH, SetPage } from "../../SetPage";

type V = { id: string; city_id: string; name: string; address: string | null; pincode: string | null; name_ml: string | null; address_ml: string | null; google_maps_url: string | null; cities: { name: string } | null };
type C = { id: string; name: string };

export default function VenuesPage() {
  const ed = isAdmin(useMe());
  const [rows, setRows] = useState<V[]>([]);
  const [cities, setCities] = useState<C[]>([]);
  const districts = useDistricts();
  const [u, setU, clearU, filtered] = useUrlState({ c: "", q: "", ml: "", p: "0" });
  const [size, setSize] = usePageSize();
  const centre = u.c, q = u.q, ml = u.ml === "1", page = Number(u.p) || 0;   // ml: show only venues with no Malayalam name
  const setCentre = (v: string) => setU({ c: v, p: "0" });
  const setQ = (v: string) => setU({ q: v, p: "0" });
  const setMl = (b: boolean) => setU({ ml: b ? "1" : "", p: "0" });
  const setPage = (n: number) => setU({ p: String(n) });
  const [form, setForm] = useState<VenueDraft | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [v, c] = await Promise.all([
      supabase.from("venues").select("id, city_id, name, address, pincode, name_ml, address_ml, google_maps_url, active, cities(name)").or("active.is.null,active.eq.true").order("name").limit(3000),
      supabase.from("cities").select("id, name").order("name"),
    ]);
    const err = v.error ?? c.error;
    if (err) setMsg(err.message);
    setRows((v.data ?? []) as unknown as V[]);
    setCities((c.data ?? []) as C[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  const list = useMemo(() => {
    const s = q.toLowerCase();
    return rows.filter((v) => (!centre || v.city_id === centre) && (!ml || !(v.name_ml ?? "").trim()) && (!s || `${v.name} ${v.pincode ?? ""}`.toLowerCase().includes(s)))
      .sort((a, b) => (a.cities?.name ?? "").localeCompare(b.cities?.name ?? "") || a.name.localeCompare(b.name));
  }, [rows, centre, q, ml]);
  const missingMl = useMemo(() => rows.filter((v) => !(v.name_ml ?? "").trim()).length, [rows]);

  const remove = async (v: V) => {
    if (!confirm(`Delete this venue for ${v.cities?.name}?\n\n${v.name}\n\nOld requests keep their venue. It only stops appearing as a choice on the form.`)) return;
    const { error } = await supabase.from("venues").update({ active: false }).eq("id", v.id);
    if (error) setMsg(error.message); else load();
  };

  return (
    <SetPage title="Venues" sub="Where programs are held, with the pincode and map link the request form fills in.">
      {form && <VenueForm key={form.id ?? "new"} init={form} cities={cities} districts={districts} onDone={(saved) => { setForm(null); if (saved) load(); }} />}
      <div className="card tw">
        <CardH title="Venues" act={ed ? <button onClick={() => { setForm({ id: null, city_id: centre, name: "", addr: "", pin: "", map: "", nml: "", aml: "" }); window.scrollTo(0, 0); }}>Add venue</button> : undefined} />
        <div className="filt" style={{ margin: "0 0 8px" }}>
          <div><label htmlFor="vf">Centre</label>
            <select id="vf" value={centre} onChange={(e) => { setCentre(e.target.value); setPage(0); }}>
              <option value="">All centres</option><CityOptions cities={cities} districts={districts} />
            </select></div>
          <div><label htmlFor="vm">Malayalam</label>
            <select id="vm" value={ml ? "missing" : ""} onChange={(e) => { setMl(e.target.value === "missing"); setPage(0); }}>
              <option value="">All venues</option><option value="missing">Missing Malayalam ({missingMl})</option>
            </select></div>
          <div><label htmlFor="vq">Search</label><input id="vq" value={q} placeholder="Search venue or pincode" onChange={(e) => { setQ(e.target.value); setPage(0); }} /></div>
          {filtered && <div style={{ alignSelf: "end" }}><a className="lk" href="#" onClick={(e) => { e.preventDefault(); clearU(); }}>Clear filters</a></div>}
        </div>
        {msg && <div className="sub" role="status">{msg}</div>}
        <Pager total={list.length} page={page} size={size} onPage={setPage} onSize={setSize} label="venues" />
        {list.length ? (
          <table className="stt">
            <thead><tr><th>Venue</th><th>Centre</th><th>Malayalam</th><th>Pincode</th><th>Map link</th><th /></tr></thead>
            <tbody>
              {list.slice(page * size, page * size + size).map((v) => (
                <tr key={v.id}>
                  <td data-l="Venue">{v.name}{venueAddr(v.name, v.address) ? <div className="sub">{venueAddr(v.name, v.address)}</div> : <div className="sub">address not added</div>}{looksBoarding(v.name) ? <div className="sub">Looks like a boarding point. Boarding points go on the trip request, not in this list.</div> : null}</td>
                  <td data-l="Centre">{v.cities?.name}</td>
                  <td data-l="Malayalam" lang="ml">{v.name_ml || <span className="sub">not added</span>}</td>
                  <td data-l="Pincode">{v.pincode || <span className="sub">not set</span>}</td>
                  <td data-l="Map link">{v.google_maps_url ? <a href={v.google_maps_url} target="_blank" rel="noopener noreferrer">Open</a> : <span className="sub">none</span>}</td>
                  <td style={{ textAlign: "right" }}>{ed && <div className="acts" style={{ justifyContent: "flex-end" }}><button className="o sm" onClick={() => { setForm({ id: v.id, city_id: v.city_id, name: v.name, addr: v.address ?? "", pin: v.pincode ?? "", map: v.google_maps_url ?? "", nml: v.name_ml ?? "", aml: v.address_ml ?? "" }); window.scrollTo(0, 0); }}>Edit</button><button className="o sm" onClick={() => remove(v)}>Remove</button></div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="sub">No venues found.</p>}

      </div>
    </SetPage>
  );
}
