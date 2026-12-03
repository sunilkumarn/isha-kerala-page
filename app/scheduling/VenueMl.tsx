"use client";

import { useEffect, useState } from "react";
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
  const line = (label: string, en: string | null | undefined, ml: string | null | undefined, k: string) => (
    <div style={{ display: "grid", gap: 2 }}>
      <span className="xk">{label}</span>
      {en ? <span>{en}</span> : null}
      {ml ? <span lang="ml" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><b>{ml}</b><button className="o s" onClick={() => copy(ml, k)}>{copied === k ? "Copied" : "Copy"}</button></span> : <span className="sub">Malayalam not added yet</span>}
    </div>
  );
  return (
    <div className="pn" style={{ display: "grid", gap: 8 }}>
      <div className="xh">Venue in Malayalam{v.ml_source === "suggested" && v.name_ml ? " · suggested, please check" : ""}</div>
      {required && !v.name_ml && <div className="why"><div>Add the venue name in Malayalam before confirming. The creative team puts it on the poster.</div></div>}
      {line("Venue name", v.name, v.name_ml, "n")}
      {line("Address", v.address, v.address_ml, "a")}
      {canEdit && !edit && <div className="acts"><button className="o" onClick={() => setEdit(true)}>{v.name_ml || v.address_ml ? "Edit Malayalam" : "Add Malayalam"}</button></div>}
      {edit && (
        <>
          <div className="f">
            <div><label className="lb" htmlFor={`vn_${r.id}`}>Venue name in Malayalam</label><input id={`vn_${r.id}`} lang="ml" value={n} maxLength={200} onChange={(e) => setN(e.target.value)} />
              <a className="lk2" href={googleTranslateUrl(v.name)} target="_blank" rel="noopener noreferrer">Open the name in Google Translate</a></div>
            <div><label className="lb" htmlFor={`va_${r.id}`}>Address in Malayalam</label><textarea id={`va_${r.id}`} lang="ml" rows={2} value={a} maxLength={400} onChange={(e) => setA(e.target.value)} />
              {v.address ? <a className="lk2" href={googleTranslateUrl(v.address)} target="_blank" rel="noopener noreferrer">Open the address in Google Translate</a> : null}</div>
          </div>
          <div className="acts"><button disabled={busy} onClick={save}>Save Malayalam</button><button className="o" onClick={() => setEdit(false)}>Cancel</button></div>
          <div className="sub">Google Translate opens in a new tab: copy the Malayalam from there and paste it into the box. Saved on the venue, so every program held there uses it.</div>
        </>
      )}
      {err && <div className="why"><div>{err}</div></div>}
    </div>
  );
}

