"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { suggestForNewVenue, googleTranslateUrl } from "@/lib/venueMl";
import { CityOptions } from "./CityOptions";
import { useMe } from "./MeContext";
import { isCentreOnly } from "@/lib/scheduling";

/** The venue's fields as the form edits them. id is null for a new venue. */
export type VenueDraft = { id: string | null; city_id: string; name: string; addr: string; pin: string; map: string; nml: string; aml: string };
export const emptyVenue = (city_id = ""): VenueDraft => ({ id: null, city_id, name: "", addr: "", pin: "", map: "", nml: "", aml: "" });

// Boarding points (bus stands, stations) belong on the trip request, not in this list.
export const looksBoarding = (n: string) => /bus\s*(stand|stop|terminal)|ksrtc|railway|station|boarding/i.test(n);
const slugOf = (n: string) => `${n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50)}-${Date.now().toString(36)}`;

/** The add and edit venue form, with its rules: a centre and a name; a new venue needs its name and address in Malayalam too.
 *  Used by Settings, Venues and by a centre coordinator's Venues page. fixedCentre: the coordinator's chosen centre (init.city_id),
 *  with no Centre choice and no centre name (the picker in the menu bar says it). */
export default function VenueForm({ init, cities, fixedCentre = false, districts, onDone }: { init: VenueDraft; cities: { id: string; name: string }[]; fixedCentre?: boolean; districts: Record<string, string>; onDone: (saved: boolean) => void }) {
  const [form, setForm] = useState<VenueDraft>(init);
  const [msg, setMsg] = useState<string | null>(null);
  const cco = isCentreOnly(useMe());   // a centre coordinator: say what the Malayalam is for, not which team uses it
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!form.city_id || !form.name.trim()) return setMsg("Choose a centre and give the venue a name.");
    if (!form.id && (!form.nml.trim() || !form.aml.trim())) return setMsg(cco ? "Add the venue name and the address in Malayalam as well. They go on the posters." : "Add the venue name and the address in Malayalam as well. The creative team puts them on posters.");
    const body = { city_id: form.city_id, name: form.name.trim(), address: form.addr.trim() || null, pincode: form.pin || null, google_maps_url: form.map || null, name_ml: form.nml.trim() || null, address_ml: form.aml.trim() || null, ml_source: form.nml.trim() || form.aml.trim() ? "manual" : null };
    setBusy(true);
    if (form.id) {
      // .select() makes a change the database refused (another centre's venue) an error instead of a silent nothing.
      const res = await supabase.from("venues").update(body).eq("id", form.id).select("id");
      setBusy(false);
      if (res.error) return setMsg(res.error.message);
      if (!(res.data ?? []).length) return setMsg("This venue could not be changed. It may belong to another centre.");
    } else {
      // A new venue with no Malayalam typed is marked "pending": the server then suggests it once.
      const res = await supabase.from("venues").insert({ ...body, ml_source: body.ml_source ?? "pending", slug: slugOf(form.name), active: true }).select("id").single();
      setBusy(false);
      if (res.error) return setMsg(res.error.message);
      if (!body.ml_source) void suggestForNewVenue(res.data?.id);
    }
    setMsg(null);
    onDone(true);
  };

  return (
    <div className="card">
      <h2>{form.id ? "Edit venue" : "Add venue"}</h2>
      <div className="sub">{fixedCentre ? "These appear as venue choices on your request form." : "These appear as choices on the request form for that centre."} Pincode and map link fill in automatically when a venue is picked.</div>
      <div className="vfm">
        {fixedCentre ? null : <div className="vfc"><label htmlFor="v_c">Centre</label>
          <select id="v_c" value={form.city_id} onChange={(e) => setForm({ ...form, city_id: e.target.value })}>
            {cities.length === 1 && form.city_id ? null : <option value="">Choose centre</option>}<CityOptions cities={cities} districts={districts} />
          </select></div>}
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
            <div className="sub">{cco ? "Malayalam, for the posters" : "Malayalam, for the creative team's posters"}</div>
            <div><label htmlFor="v_nm">Venue name in Malayalam</label><input id="v_nm" lang="ml" maxLength={200} value={form.nml} onChange={(e) => setForm({ ...form, nml: e.target.value })} />
              {form.name.trim() ? <div className="sub"><a href={googleTranslateUrl(form.name.trim())} target="_blank" rel="noopener noreferrer">Open the English text in Google Translate</a></div> : null}</div>
            <div><label htmlFor="v_am">Address in Malayalam</label><textarea id="v_am" lang="ml" rows={3} maxLength={400} value={form.aml} onChange={(e) => setForm({ ...form, aml: e.target.value })} /></div>
          </div>
        </div>
      </div>
      {msg && <div className="sub" role="alert">{msg}</div>}
      <div className="acts"><button disabled={busy} onClick={save}>{form.id ? "Save changes" : "Add venue"}</button><button className="o" onClick={() => onDone(false)}>Cancel</button></div>
    </div>
  );
}
