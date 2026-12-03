"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { googleTranslateUrl } from "@/lib/venueMl";

export type BoardingMlRow = { id: string; details: Record<string, unknown> | null };

// The boarding point of a trip or visit, in Malayalam, for the creative team's poster.
export default function BoardingMl({ r, canEdit, onSaved, required = false }: { r: BoardingMlRow; canEdit: boolean; onSaved: () => void; required?: boolean }) {
  const en = String(r.details?.boarding ?? "").trim();
  const ml = String(r.details?.boardingMl ?? "").trim();
  const [edit, setEdit] = useState(required && !ml);
  const [t, setT] = useState(ml);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { setT(ml); setEdit(required && !ml); setErr(null); }, [r.id, ml, required]);
  if (!en) return null;
  const save = async () => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("set_request_boarding_ml", { p_request: r.id, p_text: t });
    setBusy(false);
    if (error) setErr(error.message); else { setEdit(false); onSaved(); }
  };
  const copy = () => { try { navigator.clipboard.writeText(ml).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => {}); } catch { /* ignore */ } };
  return (
    <div className="pn" style={{ display: "grid", gap: 8 }}>
      <div className="xh">Boarding point in Malayalam</div>
      {required && !ml && <div className="why"><div>Add the boarding point in Malayalam before confirming. The creative team puts it on the poster.</div></div>}
      <div style={{ display: "grid", gap: 2 }}>
        <span className="xk">Boarding point</span>
        <span>{en}</span>
        {ml ? <span lang="ml" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><b>{ml}</b><button className="o s" onClick={copy}>{copied ? "Copied" : "Copy"}</button></span> : <span className="sub">Malayalam not added yet</span>}
      </div>
      {canEdit && !edit && <div className="acts"><button className="o" onClick={() => setEdit(true)}>{ml ? "Edit Malayalam" : "Add Malayalam"}</button></div>}
      {edit && (
        <>
          <div className="f">
            <div><label className="lb" htmlFor={`bm_${r.id}`}>Boarding point in Malayalam</label>
              <input id={`bm_${r.id}`} lang="ml" value={t} maxLength={300} onChange={(e) => setT(e.target.value)} />
              <a className="lk2" href={googleTranslateUrl(en)} target="_blank" rel="noopener noreferrer">Open the boarding point in Google Translate</a></div>
          </div>
          <div className="acts"><button disabled={busy || !t.trim()} onClick={save}>Save Malayalam</button>{ml && <button className="o" onClick={() => setEdit(false)}>Cancel</button>}</div>
          <div className="sub">Google Translate opens in a new tab: copy the Malayalam from there and paste it into the box.</div>
        </>
      )}
      {err && <div className="why"><div>{err}</div></div>}
    </div>
  );
}
