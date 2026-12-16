"use client";

import { CityOptions, useDistricts } from "../../CityOptions";
import { useCallback, useEffect, useMemo, useState } from "react";
import Pager, { usePageSize, useUrlState } from "../../Pager";
import { supabase } from "@/lib/supabase";
import { isAdmin, venueAddr } from "@/lib/scheduling";
import { suggestForNewVenue, googleTranslateUrl } from "@/lib/venueMl";
import { useMe } from "../../MeContext";
import { CardH, SetPage } from "../../SetPage";

// Boarding points (bus stands, stations) belong on the trip request, not in this list.
const looksBoarding = (n: string) => /bus\s*(stand|stop|terminal)|ksrtc|railway|station|boarding/i.test(n);
type V = { id: string; city_id: string; name: string; address: string | null; pincode: string | null; name_ml: string | null; address_ml: string | null; google_maps_url: string | null; cities: { name: string } | null };
type C = { id: string; name: string };
const slugOf = (n: string) => `${n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50)}-${Date.now().toString(36)}`;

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
  const [form, setForm] = useState<{ id: string | null; city_id: string; name: string; addr: string; pin: string; map: string; nml: string; aml: string } | null>(null);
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

  const save = async () => {
    if (!form || !form.city_id || !form.name.trim()) return setMsg("Choose a centre and give the venue a name.");
    if (!form.id && (!form.nml.trim() || !form.aml.trim())) return setMsg("Add the venue name and the address in Malayalam as well. The creative team puts them on posters.");
    const body = { city_id: form.city_id, name: form.name.trim(), address: form.addr.trim() || null, pincode: form.pin || null, google_maps_url: form.map || null, name_ml: form.nml.trim() || null, address_ml: form.aml.trim() || null, ml_source: form.nml.trim() || form.aml.trim() ? "manual" : null };
    if (form.id) {
      const res = await supabase.from("venues").update(body).eq("id", form.id);
      if (res.error) return setMsg(res.error.message);
    } else {
      // A new venue with no Malayalam typed is marked "pending": the server then suggests it once.
      const res = await supabase.from("venues").insert({ ...body, ml_source: body.ml_source ?? "pending", slug: slugOf(form.name), active: true }).select("id").single();
      if (res.error) return setMsg(res.error.message);
      if (!body.ml_source) void suggestForNewVenue(res.data?.id);
    }
    setForm(null); setMsg(null); load();
  };

  const remove = async (v: V) => {
    if (!confirm(`Delete this venue for ${v.cities?.name}?\n\n${v.name}\n\nOld requests keep their venue. It only stops appearing as a choice on the form.`)) return;
    const { error } = await supabase.from("venues").update({ active: false }).eq("id", v.id);
    if (error) setMsg(error.message); else load();
  };

  return (
    <SetPage title="Venues" sub="Where programs are held, with the pincode and map link the request form fills in.">
      {form && (
        <div className="card">
          <h2>{form.id ? "Edit venue" : "Add venue"}</h2>
          <div className="sub">These appear as choices on the request form for that centre. Pincode and map link fill in automatically when a venue is picked.</div>
          <div className="vfm">
            <div className="vfc"><label htmlFor="v_c">Centre</label>
              <select id="v_c" value={form.city_id} onChange={(e) => setForm({ ...form, city_id: e.target.value })}>
                <option value="">Choose centre</option><CityOptions cities={cities} districts={districts} />
              </select></div>
            <div className="vfg">
              <div className="vfcol">
                <div className="sub">English</div>
                <div><label htmlFor="v_n">Venue name</label><input id="v_n" maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />{looksBoarding(form.name) ? <div className="sub" role="status">This looks like a boarding point. Boarding points are typed on the Ashram Visit or trip request, so they should not be added as a venue.</div> : null}</div>
                <div><label htmlFor="v_a">Address</label><textarea id="v_a" rows={3} maxLength={400} value={form.addr} onChange={(e) => setForm({ ...form, addr: e.target.value })} /></div>
                <div className="vf2">
                  <div><label htmlFor="v_p">Pincode</label><input id="v_p" inputMode="numeric" maxLength={6} value={form.pin} onChange={(e) => setForm({ ...form, pin: e.target.value })} /></div>
                  <div><label htmlFor="v_m">Map link</label><input id="v_m" inputMode="url" value={form.map} onChange={(e) => setForm({ ...form, map: e.target.value })} /></div>
                </div>
              </div>
              <div className="vfcol">
                <div className="sub">Malayalam, for the creative team's posters</div>
                <div><label htmlFor="v_nm">Venue name in Malayalam</label><input id="v_nm" lang="ml" maxLength={200} value={form.nml} onChange={(e) => setForm({ ...form, nml: e.target.value })} />
                  {form.name.trim() ? <div className="sub"><a href={googleTranslateUrl(form.name.trim())} target="_blank" rel="noopener noreferrer">Open the English text in Google Translate</a></div> : null}</div>
                <div><label htmlFor="v_am">Address in Malayalam</label><textarea id="v_am" lang="ml" rows={3} maxLength={400} value={form.aml} onChange={(e) => setForm({ ...form, aml: e.target.value })} /></div>
              </div>
            </div>
          </div>
          <div className="acts"><button onClick={save}>{form.id ? "Save changes" : "Add venue"}</button><button className="o" onClick={() => setForm(null)}>Cancel</button></div>
        </div>
      )}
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
