"use client";

import { CityOptions, useDistricts } from "../../CityOptions";
import { Fragment, useCallback, useEffect, useState } from "react";
import Pager, { usePageSize, useUrlState } from "../../Pager";
import { supabase } from "@/lib/supabase";
import { useMe } from "../../MeContext";
import { CardH, SetPage } from "../../SetPage";
import { invalidate } from "@/lib/refcache";

type Inst = { id: string; city_id: string; name: string; address: string | null; pincode: string | null; map_url: string | null; name_ml: string | null; address_ml: string | null; contact_name: string | null; contact_phone: string | null; active: boolean };
type City = { id: string; name: string };
const blank = { name: "", address: "", pincode: "", map: "", nml: "", aml: "", contact: "", phone: "" };

export default function InstitutionsPage() {
  const me = useMe();
  const canEd = !!me?.roles.some((r) => r === "admin" || r === "scheduling" || r === "hatha_scheduling");
  const [rows, setRows] = useState<Inst[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const districts = useDistricts();
  const [u, setU, clearU, filtered] = useUrlState({ c: "", q: "", a: "", p: "0" });
  const [size, setSize] = usePageSize();
  const city = u.c, q = u.q, archived = u.a === "1", page = Number(u.p) || 0;
  const setCity = (v: string) => setU({ c: v, p: "0" });
  const setQ = (v: string) => setU({ q: v, p: "0" });
  const setArchived = (b: boolean) => setU({ a: b ? "1" : "", p: "0" });
  const setPage = (n: number) => setU({ p: String(n) });
  const [edit, setEdit] = useState<string | null>(null);
  const [d, setD] = useState(blank);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    invalidate("institutions-", "cities");   // these pages reload after every save, so the lists other pages keep in memory are refreshed too
    const [t, c] = await Promise.all([
      supabase.from("institutions").select("id, city_id, name, address, pincode, map_url, name_ml, address_ml, contact_name, contact_phone, active").order("name").limit(3000),
      supabase.from("cities").select("id, name").order("name"),
    ]);
    const err = t.error ?? c.error;
    if (err) setMsg(err.message);
    setRows((t.data ?? []) as Inst[]);
    setCities((c.data ?? []) as City[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!canEd) return <SetPage title="Private institutions" sub="The institutions each centre runs private programs for."><div className="card"><div className="sub">Institutions are managed by the scheduling team.</div></div></SetPage>;

  const cname = (id: string) => cities.find((c) => c.id === id)?.name ?? "";
  const needle = q.trim().toLowerCase();
  const shown = rows.filter((r) => r.active !== archived && (!city || r.city_id === city) && (!needle || `${r.name} ${r.address ?? ""}`.toLowerCase().includes(needle)));
  const nActive = rows.filter((r) => r.active).length;
  const pg = Math.min(page, Math.max(0, Math.ceil(shown.length / size) - 1));

  const open = (r: Inst) => {
    setMsg(null);
    setEdit(r.id);
    setD({ name: r.name, address: r.address ?? "", pincode: r.pincode ?? "", map: r.map_url ?? "", nml: r.name_ml ?? "", aml: r.address_ml ?? "", contact: r.contact_name ?? "", phone: r.contact_phone ?? "" });
  };
  const run = async (r: Inst, v: typeof blank, active: boolean, done: string) => {
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc("update_institution", { p_id: r.id, p_name: v.name, p_address: v.address, p_pincode: v.pincode, p_map: v.map, p_name_ml: v.nml, p_address_ml: v.aml, p_contact: v.contact, p_phone: v.phone, p_active: active });
    setBusy(false);
    if (error) return setMsg(error.message);
    setMsg(done); setEdit(null); load();
  };
  const asForm = (r: Inst) => ({ name: r.name, address: r.address ?? "", pincode: r.pincode ?? "", map: r.map_url ?? "", nml: r.name_ml ?? "", aml: r.address_ml ?? "", contact: r.contact_name ?? "", phone: r.contact_phone ?? "" });
  const f = (id: string, label: string, k: keyof typeof blank, extra?: { ml?: boolean; max?: number }) => (
    <div><label htmlFor={id}>{label}</label>
      <input id={id} lang={extra?.ml ? "ml" : undefined} maxLength={extra?.max ?? 200} value={d[k]} onChange={(e) => setD({ ...d, [k]: e.target.value })} /></div>
  );

  return (
    <SetPage title="Institutions" sub="Colleges and schools saved from private program requests. Senders pick them again for any private program at that centre.">
      <div className="card tw">
        <CardH title="Private institutions" sub={`${nActive} saved. New ones are added when a private program request is sent. Archive one to hide it from the request form.`} />
        <div className="acts" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
          <select aria-label="Centre" value={city} onChange={(e) => { setCity(e.target.value); setPage(0); }}>
            <option value="">All centres</option>
            <CityOptions cities={cities} districts={districts} />
          </select>
          <input aria-label="Search" placeholder="Search name or address" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
          <button className={archived ? "" : "o"} aria-pressed={archived} onClick={() => { setArchived(!archived); setPage(0); }}>{archived ? "Showing archived" : "Show archived"}</button>
          {filtered && <a className="lk" href="#" onClick={(e) => { e.preventDefault(); clearU(); }}>Clear filters</a>}
        </div>
        {msg && <div className="sub" role="status">{msg}</div>}
        <Pager total={shown.length} page={pg} size={size} onPage={setPage} onSize={setSize} label="institutions" />
        <table className="stt">
          <thead><tr><th>Institution</th><th>Centre</th><th>Contact</th><th /></tr></thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={4} className="sub">{archived ? "Nothing is archived." : "No institutions yet. They appear here once a private program request is sent."}</td></tr>}
            {shown.slice(pg * size, pg * size + size).map((r) => (
              <Fragment key={r.id}>
                <tr style={r.active ? undefined : { opacity: 0.7 }}>
                  <td data-l="Institution"><b>{r.name}</b>{r.name_ml && <div lang="ml">{r.name_ml}</div>}<div className="sub">{[r.address, r.pincode].filter(Boolean).join(" · ")}</div>{!r.name_ml && <div className="sub">Malayalam name not added</div>}</td>
                  <td data-l="Centre">{cname(r.city_id)}</td>
                  <td data-l="Contact"><span className="sub">{[r.contact_name, r.contact_phone].filter(Boolean).join(" · ") || "None"}</span></td>
                  <td style={{ textAlign: "right" }}>
                    <span className="cbs">
                      {r.active && <button className="o sm" onClick={() => (edit === r.id ? setEdit(null) : open(r))}>{edit === r.id ? "Close" : "Edit"}</button>}
                      <button className="o sm" disabled={busy} onClick={() => run(r, asForm(r), !r.active, r.active ? `“${r.name}” is archived. You can restore it any time.` : `“${r.name}” is back in the list.`)}>{r.active ? "Archive" : "Restore"}</button>
                    </span>
                  </td>
                </tr>
                {edit === r.id && (
                  <tr className="xrow"><td colSpan={4}>
                    <div className="f">{f("in_n", "Institution name", "name", { max: 120 })}{f("in_a", "Address", "address", { max: 250 })}</div>
                    <div className="f">{f("in_p", "Pincode", "pincode", { max: 6 })}{f("in_m", "Map link", "map", { max: 400 })}</div>
                    <div className="f">{f("in_nm", "Name in Malayalam", "nml", { ml: true })}{f("in_am", "Address in Malayalam", "aml", { ml: true, max: 400 })}</div>
                    <div className="f">{f("in_c", "Contact person", "contact", { max: 60 })}{f("in_ph", "Their phone", "phone", { max: 10 })}</div>
                    <div className="acts"><button disabled={busy} onClick={() => run(r, d, true, "Saved.")}>Save changes</button><button className="o" onClick={() => setEdit(null)}>Cancel</button></div>
                  </td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </SetPage>
  );
}
