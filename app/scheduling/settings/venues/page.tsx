"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isAdmin } from "@/lib/scheduling";
import { useMe } from "../../MeContext";

type City = { id: string; name: string };
type V = { id: string; name: string; address: string | null; pincode: string | null; google_maps_url: string | null; active: boolean | null };
const PAGE = 10;

export default function VenuesPage() {
  const me = useMe();
  const [cities, setCities] = useState<City[]>([]);
  const [city, setCity] = useState("");
  const [rows, setRows] = useState<V[]>([]);
  const [edit, setEdit] = useState<Partial<V> | null>(null);
  const [page, setPage] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    supabase.from("cities").select("id, name").order("name").then(({ data, error }) => {
      if (error) setMsg({ ok: false, text: error.message });
      const list = (data ?? []) as City[];
      setCities(list);
      if (list.length) setCity((c) => c || list[0].id);
    });
  }, []);

  const load = useCallback(async () => {
    if (!city) return;
    const { data, error } = await supabase.from("venues").select("id, name, address, pincode, google_maps_url, active").eq("city_id", city).order("name");
    if (error) setMsg({ ok: false, text: error.message });
    setRows((data ?? []) as V[]);
  }, [city]);
  useEffect(() => { load(); setPage(0); setEdit(null); }, [load]);

  if (!isAdmin(me)) return <div className="card"><h2>Not available</h2><p className="sub">Venues are managed by the admin.</p></div>;

  const save = async () => {
    if (!edit?.name?.trim()) return setMsg({ ok: false, text: "Give the venue a name." });
    const body = { name: edit.name.trim(), address: edit.address || null, pincode: edit.pincode || null, google_maps_url: edit.google_maps_url || null, active: edit.active ?? true };
    const res = edit.id
      ? await supabase.from("venues").update(body).eq("id", edit.id)
      : await supabase.from("venues").insert({ ...body, city_id: city, slug: `${body.name}-${Date.now()}`.toLowerCase().replace(/[^a-z0-9]+/g, "-") });
    if (res.error) return setMsg({ ok: false, text: res.error.message });
    setMsg({ ok: true, text: "Saved." }); setEdit(null); load();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="bar">
        <div style={{ marginRight: "auto" }}>
          <h2 style={{ fontSize: 20, color: "var(--ink)" }}>Venues</h2>
          <p className="sub">Each centre’s venues. These also appear on the public website, so keep names clear.</p>
        </div>
        <select value={city} onChange={(e) => setCity(e.target.value)}>
          {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button className="btn" onClick={() => { setEdit({ active: true }); setMsg(null); }}>New venue</button>
      </div>
      {msg && <p className={msg.ok ? "ok-msg" : "err"}>{msg.text}</p>}

      {edit && (
        <div className="card">
          <h2>{edit.id ? "Edit venue" : "New venue"}</h2>
          <div className="grid2">
            <label className="fld">Name<input type="text" value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
            <label className="fld">Pincode<input type="text" value={edit.pincode ?? ""} onChange={(e) => setEdit({ ...edit, pincode: e.target.value })} /></label>
            <label className="fld">Map link<input type="text" value={edit.google_maps_url ?? ""} onChange={(e) => setEdit({ ...edit, google_maps_url: e.target.value })} /></label>
          </div>
          <label className="fld">Address<input type="text" value={edit.address ?? ""} onChange={(e) => setEdit({ ...edit, address: e.target.value })} /></label>
          <label className="hrow" style={{ alignItems: "center" }}><input type="checkbox" checked={edit.active ?? true} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />In use</label>
          <div className="row"><button className="btn" onClick={save}>Save</button><button className="btn o" onClick={() => setEdit(null)}>Close</button></div>
        </div>
      )}

      <div className="card">
        <div className="scroll-x">
          <table className="lst">
            <thead><tr><th>Venue</th><th>Pincode</th><th>Map link</th><th>In use</th><th /></tr></thead>
            <tbody>
              {rows.slice(page * PAGE, page * PAGE + PAGE).map((r) => (
                <tr key={r.id}>
                  <td>{r.name}<div className="sub">{r.address}</div></td>
                  <td>{r.pincode ?? "—"}</td>
                  <td>{r.google_maps_url ? <a href={r.google_maps_url} target="_blank" rel="noreferrer" style={{ color: "var(--ac)" }}>Open map</a> : "—"}</td>
                  <td>{r.active === false ? "No" : "Yes"}</td>
                  <td><button className="btn o" style={{ minHeight: 34 }} onClick={() => { setEdit(r); setMsg(null); }}>Edit</button></td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={5} className="sub">No venues for this centre yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="row">
          <button className="btn o" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="sub">Page {page + 1} of {Math.max(1, Math.ceil(rows.length / PAGE))}</span>
          <button className="btn o" disabled={(page + 1) * PAGE >= rows.length} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      </div>
    </div>
  );
}
