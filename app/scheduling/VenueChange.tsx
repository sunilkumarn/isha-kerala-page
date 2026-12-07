"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { VC_TEAMS, venueChangeOf, type RequestRow } from "@/lib/scheduling";
import { Ic } from "./Icons";
import ChangeActs from "./ChangeActs";

type V = { id: string; name: string; name_ml: string | null };
const dmy = (s?: string) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

/** After a program is confirmed only its venue may change. This shows the open change to everyone and lets each team mark its part done. */
export default function VenueChange({ r, canChange, needs, onDone }: { r: RequestRow; canChange: boolean; needs: string[]; onDone: () => void }) {
  const vc = venueChangeOf(r);
  const [open, setOpen] = useState(false);
  const [venues, setVenues] = useState<V[]>([]);
  const [pick, setPick] = useState("");
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    (async () => {
      const { data } = await supabase.from("venues").select("id, name, name_ml").eq("city_id", r.city_id).or("active.is.null,active.eq.true").order("name").limit(1000);
      setVenues(((data ?? []) as V[]).filter((v) => v.id !== r.venue_id));
    })();
  }, [open, r.city_id, r.venue_id]);

  const chosen = venues.find((v) => v.id === pick);
  const none = !r.venue_id;
  const noMl = !!chosen && !(chosen.name_ml ?? "").trim();
  const confirmChange = async () => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("change_request_venue", { p_request: r.id, p_venue: pick, p_reason: why.trim(), p_needs: needs });
    setBusy(false);
    if (error) return setErr(error.message);
    setOpen(false); setPick(""); setWhy(""); onDone();
  };
  return (
    <>
      {vc && (
        <div className="rb">
          <div className="vcb" role="status">
            <div className="vct"><Ic n="pin" /> <b>Venue changed on {dmy(vc.at)}</b></div>
            <div className="vcl"><span className="vco">{vc.fromName}</span> <span aria-hidden="true">→</span> <b>{vc.toName}</b></div>
            {vc.reason ? <div className="sub">Reason: {vc.reason}</div> : null}
            {(vc.needs ?? []).includes("web") && !vc.acks?.web && r.status !== "Awaiting Web Update" ? <div className="sub">The website listing and the Ashram portal still show the old venue until the portal is updated.</div> : null}
            <ChangeActs id={r.id} kind="venue" needs={(vc.needs ?? []).filter((t) => t !== "web" || r.status !== "Awaiting Web Update")} acks={vc.acks} onDone={onDone} />
          </div>
        </div>
      )}
      {canChange && (
        open ? (
          <div className="rb">
            <div className="asl" style={{ fontWeight: 700, marginBottom: 6 }}>{none ? "Add the venue" : "Change the venue"}</div>
            <div className="sub" style={{ marginBottom: 8 }}>Only the venue changes. Now: <b>{r.venues?.name ?? "not set"}</b></div>
            <label htmlFor={`vcv${r.id}`}>{none ? "Venue" : "New venue"}</label>
            <select id={`vcv${r.id}`} value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose a venue</option>
              {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
            <div className="sub" style={{ marginTop: 4 }}>The venue must already be in the venue list with its Malayalam name. Add it under Settings, Venues if it is not there.</div>
            {noMl && <div className="why"><div>This venue has no Malayalam name yet. Add it under Settings, Venues first.</div></div>}
            <label htmlFor={`vcr${r.id}`} style={{ marginTop: 8, display: "block" }}>Reason</label>
            <input id={`vcr${r.id}`} value={why} onChange={(e) => setWhy(e.target.value)} placeholder={none ? "Why is the venue being added now?" : "Why is the venue changing?"} />
            <div className="why" style={{ marginTop: 8 }}><div>Are you sure? The request shows the new venue at once. {r.status === "Web updated" ? (needs.includes("web") ? "The website listing and the Ashram portal change together, when the web update person marks the portal updated, so they never show different venues." : "The website listing changes straight away.") : "The website listing is created with the new venue when the request is marked Web updated."} The teams that hold the old venue are told automatically.</div></div>
            {err && <div className="sub" role="alert" style={{ color: "var(--no)", marginTop: 6 }}>{err}</div>}
            <div className="acts" style={{ marginTop: 8 }}>
              <button disabled={busy || !pick || noMl || !why.trim()} onClick={confirmChange}>{none ? "Yes, add the venue" : "Yes, change the venue"}</button>
              <button className="o" onClick={() => { setOpen(false); setErr(null); }}>{none ? "Not now" : "Keep the current venue"}</button>
            </div>
          </div>
        ) : (
          <div className="acts" style={{ marginTop: 8 }}><button className="o" onClick={() => setOpen(true)}>{none ? "Add venue" : "Change venue"}</button></div>
        )
      )}
    </>
  );
}
