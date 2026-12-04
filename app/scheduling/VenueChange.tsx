"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { VC_DONE, VC_TEAMS, venueChangeOf, type RequestRow } from "@/lib/scheduling";
import { useMe } from "./MeContext";
import { Ic } from "./Icons";

type V = { id: string; name: string; name_ml: string | null };
const dmy = (s?: string) => (s ? new Date(s).toLocaleDateString("en-GB") : "");

/** After a program is confirmed only its venue may change. This shows the open change to everyone and lets each team mark its part done. */
export default function VenueChange({ r, canChange, needs, onDone }: { r: RequestRow; canChange: boolean; needs: string[]; onDone: () => void }) {
  const me = useMe();
  const vc = venueChangeOf(r);
  const [open, setOpen] = useState(false);
  const [venues, setVenues] = useState<V[]>([]);
  const [pick, setPick] = useState("");
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    (async () => {
      const { data } = await supabase.from("venues").select("id, name, name_ml").eq("city_id", r.city_id).or("active.is.null,active.eq.true").order("name").limit(1000);
      setVenues(((data ?? []) as V[]).filter((v) => v.id !== r.venue_id));
    })();
  }, [open, r.city_id, r.venue_id]);

  const roles = me?.roles ?? [];
  const sched = roles.includes("admin") || roles.includes("scheduling") || roles.includes("hatha_scheduling");
  const mayAck = (t: string) => sched || (t === "web" && roles.includes("web_update")) || (t === "creative" && (roles.includes("creative_coordinator") || roles.includes("creative_volunteer"))) || (t === "comm" && roles.includes("communication"));

  const chosen = venues.find((v) => v.id === pick);
  const noMl = !!chosen && !(chosen.name_ml ?? "").trim();
  const confirmChange = async () => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("change_request_venue", { p_request: r.id, p_venue: pick, p_reason: why.trim(), p_needs: needs });
    setBusy(false);
    if (error) return setErr(error.message);
    setOpen(false); setPick(""); setWhy(""); onDone();
  };
  const ack = async (team: string) => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("ack_venue_change", { p_request: r.id, p_team: team });
    setBusy(false);
    if (error) setErr(error.message); else onDone();
  };
  const message = vc ? `Venue change: ${r.program_name} · ${r.cities?.name ?? ""}${r.start_date ? `, ${dmy(r.start_date)}` : ""}. New venue: ${vc.toName} (was ${vc.fromName}).${vc.reason ? ` Reason: ${vc.reason}.` : ""}` : "";
  const copy = async () => { try { await navigator.clipboard.writeText(message); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* the text is shown on screen to copy by hand */ } };

  return (
    <>
      {vc && (
        <div className="rb">
          <div className="vcb" role="status">
            <div className="vct"><Ic n="pin" /> <b>Venue changed on {dmy(vc.at)}</b></div>
            <div className="vcl"><span className="vco">{vc.fromName}</span> <span aria-hidden="true">→</span> <b>{vc.toName}</b></div>
            {vc.reason ? <div className="sub">Reason: {vc.reason}</div> : null}
            {(vc.needs ?? []).length ? (
              <ul className="vcw">
                {(vc.needs ?? []).map((t) => {
                  const a = vc.acks?.[t];
                  return (
                    <li key={t} className={a ? "dn" : ""}>
                      <span>{a ? <Ic n="check" /> : <Ic n="clock" />} {VC_TEAMS[t]}{a ? ` · done ${dmy(a.at)}` : " · waiting"}</span>
                      {!a && mayAck(t) ? <button className="o s" disabled={busy} onClick={() => ack(t)}>{VC_DONE[t]}</button> : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
            <div className="acts"><button className="o s" onClick={copy}>{copied ? "Copied" : "Copy update message"}</button></div>
            {err && <div className="sub" role="alert" style={{ color: "var(--no)" }}>{err}</div>}
          </div>
        </div>
      )}
      {canChange && (
        open ? (
          <div className="rb">
            <div className="asl" style={{ fontWeight: 700, marginBottom: 6 }}>Change the venue</div>
            <div className="sub" style={{ marginBottom: 8 }}>Only the venue changes. Now: <b>{r.venues?.name ?? "not set"}</b></div>
            <label htmlFor={`vcv${r.id}`}>New venue</label>
            <select id={`vcv${r.id}`} value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose a venue</option>
              {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
            <div className="sub" style={{ marginTop: 4 }}>The venue must already be in the venue list with its Malayalam name. Add it under Settings, Venues if it is not there.</div>
            {noMl && <div className="why"><div>This venue has no Malayalam name yet. Add it under Settings, Venues first.</div></div>}
            <label htmlFor={`vcr${r.id}`} style={{ marginTop: 8, display: "block" }}>Reason</label>
            <input id={`vcr${r.id}`} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why is the venue changing?" />
            <div className="why" style={{ marginTop: 8 }}><div>Are you sure? This changes the venue on the website{r.status === "Web updated" ? " straight away" : " listing once it is published"} and tells the {needs.length ? needs.map((t) => VC_TEAMS[t]).join(", ") : "teams"} to update their part. The creative team&apos;s progress stays as it is.</div></div>
            {err && <div className="sub" role="alert" style={{ color: "var(--no)", marginTop: 6 }}>{err}</div>}
            <div className="acts" style={{ marginTop: 8 }}>
              <button disabled={busy || !pick || noMl || !why.trim()} onClick={confirmChange}>Yes, change the venue</button>
              <button className="o" onClick={() => { setOpen(false); setErr(null); }}>Keep the current venue</button>
            </div>
          </div>
        ) : (
          <div className="acts" style={{ marginTop: 8 }}><button className="o" onClick={() => setOpen(true)}>Change venue</button></div>
        )
      )}
    </>
  );
}
