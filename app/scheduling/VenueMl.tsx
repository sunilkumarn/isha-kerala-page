"use client";

import { useEffect, useState } from "react";
import { Ic } from "./Icons";
import { supabase } from "@/lib/supabase";
import { googleTranslateUrl } from "@/lib/venueMl";

export type VenueMlRow = {
  id: string; venue_id: string | null;
  venues: { name: string; address?: string | null; name_ml?: string | null; address_ml?: string | null; ml_source?: string | null } | null;
};

export default function VenueMl({ r, canEdit, onSaved, required = false }: { r: VenueMlRow; canEdit: boolean; onSaved: () => void; required?: boolean }) {
  const v = r.venues;
  const [edit, setEdit] = useState(required && !v?.name_ml);
  const [n, setN] = useState(v?.name_ml ?? "");
  const [a, setA] = useState(v?.address_ml ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState("");
  useEffect(() => { setN(v?.name_ml ?? ""); setA(v?.address_ml ?? ""); setEdit(required && !v?.name_ml); setErr(null); }, [r.id, v?.name_ml, v?.address_ml, required]);
  if (!r.venue_id || !v) return <div className="sub">Venue in Malayalam: the venue is not in the venue list yet. It appears here once the request is confirmed.</div>;
  const copy = (t: string, k: string) => { try { navigator.clipboard.writeText(t).then(() => { setCopied(k); setTimeout(() => setCopied(""), 1500); }, () => {}); } catch { /* ignore */ } };
  const save = async () => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("set_venue_ml", { p_venue: r.venue_id, p_name: n, p_address: a });
    setBusy(false);
    if (error) setErr(error.message); else { setEdit(false); onSaved(); }
  };
  const state = !v.name_ml && !v.address_ml ? "need" : v.ml_source === "suggested" ? "sug" : "ok";
  const row = (label: string, en: string | null, ml: string | null, k: string) => (
    <div className="vmr">
      <span className="k">{label}</span>
      <div className="vmv">
        {ml ? <span className="vml1" lang="ml">{ml}<button type="button" className="cpi" title="Copy" aria-label="Copy" onClick={() => copy(ml, k)}><Ic n={copied === k ? "check" : "copy"} /></button></span> : <span className="vmn">Malayalam not added yet</span>}
        {en ? <span className="vme">{en}</span> : null}
      </div>
    </div>
  );
  return (
    <div className="pn vml">
      <div className="vmh">
        <b>Venue in Malayalam</b>
        <span className={`stc ${state === "ok" ? "ok" : "wa"}`}>{state === "ok" ? "Confirmed" : state === "sug" ? "Suggested, please check" : "Needed before confirming"}</span>
        {canEdit && !edit && <button className="o s" onClick={() => setEdit(true)}>{v.name_ml || v.address_ml ? "Edit" : "Add"}</button>}
      </div>
      {required && !v.name_ml && <div className="why"><div>The creative team puts the venue on the poster, so add the name in Malayalam before confirming.</div></div>}
      {row("Venue name", v.name, v.name_ml ?? null, "n")}
      {row("Address", v.address ?? null, v.address_ml ?? null, "a")}
      {edit && (
        <>
          <div className="vmf">
            <div><label htmlFor={`vn_${r.id}`}>Venue name in Malayalam</label><input id={`vn_${r.id}`} lang="ml" value={n} maxLength={200} onChange={(e) => setN(e.target.value)} />
              <a className="lk2" href={googleTranslateUrl(v.name)} target="_blank" rel="noopener noreferrer">Open in Google Translate</a></div>
            <div><label htmlFor={`va_${r.id}`}>Address in Malayalam</label><textarea id={`va_${r.id}`} lang="ml" rows={2} value={a} maxLength={400} onChange={(e) => setA(e.target.value)} />
              {v.address ? <a className="lk2" href={googleTranslateUrl(v.address)} target="_blank" rel="noopener noreferrer">Open in Google Translate</a> : null}</div>
          </div>
          <div className="vma">
            <button disabled={busy} onClick={save}>Save</button>
            {(v.name_ml || v.address_ml) && <button className="o" onClick={() => setEdit(false)}>Cancel</button>}
          </div>
          <div className="vmt">Google Translate opens in a new tab: copy the Malayalam from there and paste it in. Saved on the venue for every program held there.</div>
        </>
      )}
      {err && <div className="why"><div>{err}</div></div>}
    </div>
  );
}
