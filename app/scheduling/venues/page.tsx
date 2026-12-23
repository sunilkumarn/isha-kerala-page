"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { centreIds, groupedByCentre, venueAddr } from "@/lib/scheduling";
import { useMe } from "../MeContext";
import { Ic } from "../Icons";
import { useDistricts } from "../CityOptions";
import { useCentreChoice } from "../CentreChoice";
import { CentreHead } from "../CentreHead";
import VenueForm, { emptyVenue, type VenueDraft } from "../VenueForm";

type V = { id: string; city_id: string; name: string; address: string | null; pincode: string | null; name_ml: string | null; address_ml: string | null; google_maps_url: string | null };
// Each choice's list stays in memory for the visit, so switching back to it reads nothing again.
const lists = new Map<string, V[]>();

/** A centre coordinator's venues: only their own centres' venues (asked for by centre in the query; the database allows them no other
 *  venue to change), with Add venue and Edit. No delete. The form and its rules are the ones Settings, Venues uses. */
export default function CentreVenuesPage() {
  const me = useMe();
  const { mine, sel, ready, counts, recount } = useCentreChoice();
  const districts = useDistricts();
  const ids = mine.length ? centreIds(sel, mine) : (me?.centre_ids ?? []);
  const key = `${me?.email ?? ""}|${ids.join(",")}`;
  const grouped = groupedByCentre(sel, mine);
  const [rows, setRows] = useState<V[] | null>(lists.get(key) ?? null);
  const [form, setForm] = useState<VenueDraft | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async (force = false) => {
    if (!force && lists.has(key)) { setRows(lists.get(key)!); return; }
    const list = key.split("|")[1] ? key.split("|")[1].split(",") : [];
    if (!list.length) { setRows([]); return; }
    setRows(null);   // never show the previous choice's venues while this one loads
    const v = await supabase.from("venues").select("id, city_id, name, address, pincode, name_ml, address_ml, google_maps_url").in("city_id", list).or("active.is.null,active.eq.true").order("name").limit(1000);
    if (v.error) { setMsg(v.error.message); return; }
    lists.set(key, (v.data ?? []) as V[]);
    setRows(lists.get(key)!);
  }, [key]);
  useEffect(() => { if (ready) void load(); }, [ready, load]);

  if (!(me?.centre_ids ?? []).length) return <div className="card"><div className="sub">Your login has no centre yet. Ask for your centre to be added to your login.</div></div>;
  const one = mine.length === 1 ? mine[0].id : "";
  const edit = (v: V) => { setForm({ id: v.id, city_id: v.city_id, name: v.name, addr: v.address ?? "", pin: v.pincode ?? "", map: v.google_maps_url ?? "", nml: v.name_ml ?? "", aml: v.address_ml ?? "" }); window.scrollTo(0, 0); };
  const saved = () => { for (const k of Array.from(lists.keys())) if (k.startsWith(`${me?.email ?? ""}|`)) lists.delete(k); recount("venues"); void load(true); };
  const row = (v: V) => {
    const area = venueAddr(v.name, v.address);
    return (
      <div className="ccrow" key={v.id}>
        <span className="ccmain"><b>{v.name}</b><small>{area || "Address not added"}</small></span>
        <span className="ccpin">{v.pincode || <span className="sub">No pincode</span>}</span>
        <button type="button" className="o ccedit" aria-label={`Edit ${v.name}`} onClick={() => edit(v)}>Edit</button>
      </div>
    );
  };

  return (
    <>
      <div className="pghd pgrow cchd"><div className="pgt"><h1>Venues</h1>
        <div className="sub">Where your {mine.length > 1 ? "centres hold" : "centre holds"} programs. They are the venue choices on the request form.</div></div>
        {/* The chosen centre is preselected; with all of several centres the form asks which one (no guess). */}
        {!form && <button type="button" className="ccadd" onClick={() => { setForm(emptyVenue(sel !== "all" ? sel : one)); window.scrollTo(0, 0); }}><Ic n="plus" />Add venue</button>}
      </div>
      {form && <VenueForm key={form.id ?? "new"} init={form} cities={mine} districts={districts} onDone={(ok) => { setForm(null); if (ok) saved(); }} />}
      {msg && <div className="card"><div className="sub" role="alert">{msg}</div></div>}
      <div className="cclist" aria-label="Venues">
        {grouped
          ? ids.map((cid) => {
            const vs = (rows ?? []).filter((v) => v.city_id === cid);
            const c = mine.find((m) => m.id === cid)!;
            return <Fragment key={cid}><CentreHead name={c.name} n={counts.venues?.[cid] ?? (rows ? vs.length : undefined)} unit="venue" />{vs.map(row)}{rows && !vs.length ? <div className="sub ccempty">No venues yet.</div> : null}</Fragment>;
          })
          : (rows ?? []).map(row)}
        {!rows?.length && !grouped && <div className="sub ccempty">{rows ? "No venues yet. Use Add venue to add the first one." : "Loading…"}</div>}
      </div>
    </>
  );
}
