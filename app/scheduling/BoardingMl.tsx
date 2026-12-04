"use client";

import { useEffect, useState } from "react";
import { Ic } from "./Icons";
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
    <div className="pn vml">
      <div className="vmh">
        <b>Boarding point in Malayalam</b>
        <span className={`stc ${ml ? "ok" : "wa"}`}>{ml ? "Confirmed" : "Needed before confirming"}</span>
        {canEdit && !edit && <button className="o s" onClick={() => setEdit(true)}>{ml ? "Edit" : "Add"}</button>}
      </div>
      {required && !ml && <div className="why"><div>The creative team puts the boarding point on the poster, so add it in Malayalam before confirming.</div></div>}
      <div className="vmr">
        <span className="k">Boarding point</span>
        <div className="vmv">
          {ml ? <span className="vml1" lang="ml">{ml}<button type="button" className="cpi" title="Copy" aria-label="Copy" onClick={copy}><Ic n={copied ? "check" : "copy"} /></button></span> : <span className="vmn">Malayalam not added yet</span>}
          <span className="vme">{en}</span>
        </div>
      </div>
      {edit && (
        <>
          <div className="vmf">
            <div><label htmlFor={`bm_${r.id}`}>Boarding point in Malayalam</label>
              <input id={`bm_${r.id}`} lang="ml" value={t} maxLength={300} onChange={(e) => setT(e.target.value)} />
              <a className="lk2" href={googleTranslateUrl(en)} target="_blank" rel="noopener noreferrer">Open in Google Translate</a></div>
          </div>
          <div className="vma">
            <button disabled={busy || !t.trim()} onClick={save}>Save</button>
            {ml && <button className="o" onClick={() => setEdit(false)}>Cancel</button>}
          </div>
          <div className="vmt">Google Translate opens in a new tab: copy the Malayalam from there and paste it in.</div>
        </>
      )}
      {err && <div className="why"><div>{err}</div></div>}
    </div>
  );
}
