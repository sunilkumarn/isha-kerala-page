"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { contactChangeOf, type RequestRow } from "@/lib/scheduling";
import { Ic } from "./Icons";
import ChangeActs from "./ChangeActs";

const dmy = (s?: string) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
const nums = (a?: string, b?: string) => [a, b].filter((x) => x && x.trim()).join(" · ") || "none";

/** After a program is confirmed the enquiry contact numbers may still change (for example an emergency). This shows the open change and lets each team mark its part done. */
export default function ContactChange({ r, canChange, onDone }: { r: RequestRow; canChange: boolean; onDone: () => void }) {
  const cc = contactChangeOf(r);
  const d = (r.details ?? {}) as Record<string, unknown>;
  const [open, setOpen] = useState(false);
  const [c1, setC1] = useState("");
  const [c2, setC2] = useState("");
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const start = () => { setC1(String(d.contact1 ?? "")); setC2(String(d.contact2 ?? "")); setWhy(""); setErr(null); setOpen(true); };
  const save = async () => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("change_request_contacts", { p_request: r.id, p_c1: c1.trim(), p_c2: c2.trim(), p_reason: why.trim() });
    setBusy(false);
    if (error) return setErr(error.message);
    setOpen(false); onDone();
  };
  return (
    <>
      {cc && (
        <div className="rb">
          <div className="vcb" role="status">
            <div className="vct"><Ic n="phone" /> <b>Enquiry contact changed on {dmy(cc.at)}</b></div>
            <div className="vcl"><span className="vco">{nums(cc.from1, cc.from2)}</span> <span aria-hidden="true">→</span> <b>{nums(cc.to1, cc.to2)}</b></div>
            {cc.reason ? <div className="sub">Reason: {cc.reason}</div> : null}
            <ChangeActs id={r.id} kind="contact" needs={(cc.needs ?? []).filter((t) => t !== "web" || r.status !== "Awaiting Web Update")} acks={cc.acks} onDone={onDone} />
          </div>
        </div>
      )}
      {canChange && (
        open ? (
          <div className="rb">
            <div className="asl" style={{ fontWeight: 700, marginBottom: 6 }}>Change the enquiry contact</div>
            <div className="sub" style={{ marginBottom: 8 }}>Now: <b>{nums(String(d.contact1 ?? ""), String(d.contact2 ?? ""))}</b></div>
            <label htmlFor={`cc1${r.id}`}>New contact 1</label>
            <input id={`cc1${r.id}`} value={c1} inputMode="tel" onChange={(e) => setC1(e.target.value)} placeholder="10-digit number" />
            <label htmlFor={`cc2${r.id}`} style={{ marginTop: 8, display: "block" }}>New contact 2 (optional)</label>
            <input id={`cc2${r.id}`} value={c2} inputMode="tel" onChange={(e) => setC2(e.target.value)} placeholder="10-digit number" />
            <label htmlFor={`ccr${r.id}`} style={{ marginTop: 8, display: "block" }}>Reason</label>
            <input id={`ccr${r.id}`} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why is the contact changing?" />
            <div className="why" style={{ marginTop: 8 }}><div>The new numbers show on the request straight away. The teams that hold the old number are told automatically.</div></div>
            {err && <div className="sub" role="alert" style={{ color: "var(--no)", marginTop: 6 }}>{err}</div>}
            <div className="acts" style={{ marginTop: 8 }}>
              <button disabled={busy || !c1.trim() || !why.trim()} onClick={save}>Save contact change</button>
              <button className="o" onClick={() => { setOpen(false); setErr(null); }}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="acts" style={{ marginTop: 8 }}><button className="o" onClick={start}>Change enquiry contact</button></div>
        )
      )}
    </>
  );
}
