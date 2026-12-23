"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { splitPhones, type ContactRow } from "@/lib/scheduling";

/** What the dialog edits: a centre, a program type, the contact (null for a new number) and up to two phone numbers. */
export type ContactEdit = { cid: string; type: string; id: string | null; p1: string; p2: string };
export function contactEdit(cid: string, type: string, c?: ContactRow | null): ContactEdit {
  const [a = "", b = ""] = splitPhones(c?.phone);
  return { cid, type, id: c?.id ?? null, p1: a || (c?.phone ?? "").trim(), p2: b };
}

/** The add or change number dialog. It saves through save_type_contact, which checks the centre is the person's own
 *  and keeps one number per centre and type. types: for a new number, the types it may be added for (the ones still missing). */
/** centres: for a new number with "All my centres" chosen, the person's own centres with the types each still lacks; the centre is then required. */
export default function ContactDialog({ init, centre, place, types, centres, onDone }: { init: ContactEdit; centre: string; place?: string | null; types?: string[]; centres?: { id: string; name: string; missing: string[] }[]; onDone: (saved: boolean) => void }) {
  const [ed, setEd] = useState<ContactEdit>(init);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onDone(false); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onDone]);
  const save = async () => {
    const p1 = ed.p1.trim(), p2 = ed.p2.trim();
    if (!ed.cid) return setMsg("Choose the centre.");
    if (!ed.type) return setMsg("Choose the program type.");
    if (p1.replace(/\D/g, "").length < 10) return setMsg("Enter the first phone number, with at least 10 digits.");
    if (p2 && p2.replace(/\D/g, "").length < 10) return setMsg("The second number needs at least 10 digits, or leave it empty.");
    setMsg(null); setBusy(true);
    const { error } = await supabase.rpc("save_type_contact", { p_city: ed.cid, p_type: ed.type, p_id: ed.id, p_phone: p2 ? `${p1} & ${p2}` : p1 });
    setBusy(false);
    if (error) return setMsg(error.message);
    onDone(true);
  };
  return (
    <div className="slx-ov" role="dialog" aria-modal="true" aria-label="Contact" onClick={() => onDone(false)}>
      <div className="slx-dg" onClick={(e) => e.stopPropagation()}>
        {centres && !ed.id ? <h2>Add contact</h2> : <h2>{centre}</h2>}
        {centres && !ed.id ? (
          <>
            <label htmlFor="ct_c">Centre</label>
            <select id="ct_c" required value={ed.cid} onChange={(e) => setEd({ ...ed, cid: e.target.value, type: "" })}>
              <option value="">Choose…</option>
              {centres.filter((c) => c.missing.length).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </>
        ) : null}
        {(types || centres) && !ed.id ? (
          <>
            <label htmlFor="ct_t">Program type</label>
            <select id="ct_t" value={ed.type} disabled={!!centres && !ed.cid} onChange={(e) => setEd({ ...ed, type: e.target.value })}>
              <option value="">Choose…</option>
              {(centres ? centres.find((c) => c.id === ed.cid)?.missing ?? [] : types ?? []).map((t) => <option key={t}>{t}</option>)}
            </select>
          </>
        ) : <div className="sub">{ed.type}{place ? ` · ${place}` : ""}{ed.id ? "" : " · new number"}</div>}
        <label htmlFor="ct_1">Phone 1</label>
        <input id="ct_1" autoFocus inputMode="tel" value={ed.p1} onChange={(e) => setEd({ ...ed, p1: e.target.value })} />
        <label htmlFor="ct_2">Phone 2 (optional)</label>
        <input id="ct_2" inputMode="tel" value={ed.p2} onChange={(e) => setEd({ ...ed, p2: e.target.value })} />
        {msg && <div className="sub" role="alert" style={{ color: "#B3261E", fontWeight: 600 }}>{msg}</div>}
        <div className="acts">
          <button disabled={busy || !ed.p1.trim()} onClick={save}>Save</button>
          <button className="o" onClick={() => onDone(false)}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
