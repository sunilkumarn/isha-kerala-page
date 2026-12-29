"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { VC_TEAMS, venueAddr, venueChangeOf, type RequestRow } from "@/lib/scheduling";
import { Ic } from "./Icons";
import ChangeActs from "./ChangeActs";
import ChangeRow, { LINK_BTN } from "./ChangeRow";
import BoardingPick, { useBoardingPoints } from "./BoardingPick";
import { boardingMapOf } from "@/lib/boarding";

type V = { id: string; name: string; address?: string | null; name_ml: string | null };
const NEW = "__new";
const dmy = (s?: string) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

/** After a program is confirmed only its venue may change (for a trip or visit: its boarding point). This shows the open change to everyone and lets each team mark its part done. */
export default function VenueChange({ r, canChange, trip = false, needs, onDone, part = "both" }: { r: RequestRow; canChange: boolean; trip?: boolean; needs: string[]; onDone: () => void; part?: "notice" | "row" | "both" }) {
  const vc = venueChangeOf(r);
  const [open, setOpen] = useState(false);
  const [venues, setVenues] = useState<V[]>([]);
  const [pick, setPick] = useState("");
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [nv, setNv] = useState({ name: "", addr: "", ml: "", addrMl: "", pin: "", map: "" });
  const curB = String(r.details?.boarding ?? "");
  const [bd, setBd] = useState({ b: "", ml: "", map: "" });
  const points = useBoardingPoints(r.city_id, open && trip);

  useEffect(() => {
    if (!open || trip) return;
    (async () => {
      const { data } = await supabase.from("venues").select("id, name, address, name_ml").eq("city_id", r.city_id).or("active.is.null,active.eq.true").order("name").limit(1000);
      setVenues(((data ?? []) as V[]).filter((v) => v.id !== r.venue_id));
    })();
  }, [open, trip, r.city_id, r.venue_id]);

  const isNew = pick === NEW;
  const chosen = venues.find((v) => v.id === pick);
  const none = !r.venue_id;
  const noMl = !isNew && !!chosen && !(chosen.name_ml ?? "").trim();
  const nvOk = nv.name.trim() && nv.addr.trim() && nv.ml.trim() && nv.addrMl.trim();
  const bdOk = bd.b.trim() && bd.ml.trim();
  const close = () => { setOpen(false); setErr(null); };
  const openPanel = () => {
    setBd({ b: curB, ml: String(r.details?.boardingMl ?? ""), map: boardingMapOf(r.details) });
    setOpen(true);
  };
  const confirmChange = async () => {
    setBusy(true); setErr(null);
    const { error } = trip
      ? await supabase.rpc("change_request_boarding", { p_request: r.id, p_boarding: bd.b.trim(), p_boarding_ml: bd.ml.trim(), p_map: bd.map.trim(), p_reason: why.trim() })
      : isNew
        ? await supabase.rpc("change_request_venue_new", { p_request: r.id, p_name: nv.name.trim(), p_address: nv.addr.trim(), p_name_ml: nv.ml.trim(), p_address_ml: nv.addrMl.trim(), p_pincode: nv.pin.trim(), p_map: nv.map.trim(), p_reason: why.trim(), p_needs: needs })
        : await supabase.rpc("change_request_venue", { p_request: r.id, p_venue: pick, p_reason: why.trim(), p_needs: needs });
    setBusy(false);
    if (error) return setErr(error.message);
    setOpen(false); setPick(""); setWhy(""); setNv({ name: "", addr: "", ml: "", addrMl: "", pin: "", map: "" }); onDone();
  };
  if (r.online) return null;   // an online program has no venue to change
  const word = trip ? "boarding point" : "venue";
  const field = (id: string, label: string, v: string, on: (s: string) => void, ph = "") => (
    <div style={{ marginTop: 8 }}>
      <label htmlFor={id}>{label}</label>
      <input id={id} value={v} onChange={(e) => on(e.target.value)} placeholder={ph} />
    </div>
  );
  return (
    <>
      {vc && part !== "row" && (
        <div className="rb">
          <div className="vcb" role="status">
            <div className="vct"><Ic n="pin" /> <b>{vc.kind === "boarding" ? "Boarding point" : "Venue"} changed on {dmy(vc.at)}</b></div>
            <div className="vcl"><span className="vco">{vc.fromName}</span> <span aria-hidden="true">→</span> <b>{vc.toName}</b></div>
            {vc.reason ? <div className="sub">Reason: {vc.reason}</div> : null}
            {(vc.needs ?? []).includes("web") && !vc.acks?.web && r.status !== "Awaiting Web Update" ? <div className="sub">The website listing and the Foundation portal still show the old {vc.kind === "boarding" ? "boarding point" : "venue"} until the portal is updated.</div> : null}
            <ChangeActs id={r.id} kind="venue" needs={(vc.needs ?? []).filter((t) => t !== "web" || r.status !== "Awaiting Web Update")} acks={vc.acks} onDone={onDone} />
          </div>
        </div>
      )}
      {canChange && part !== "notice" && (
        <ChangeRow icon="pin" label={trip ? "Boarding point" : "Venue"} value={trip ? curB || "Not set" : r.venues?.name ?? "Not set"} action={none && !trip ? "Add" : "Change"} open={open} onOpen={openPanel} onClose={close}>
          <>
            {trip ? (
              <>
                {points.length > 0 && <><label htmlFor={`vcl${r.id}`}>Earlier boarding points</label><BoardingPick id={`vcl${r.id}`} list={points} name={bd.b} onPick={(b) => setBd({ b: b.name, ml: b.name_ml ?? "", map: b.map_url ?? "" })} /></>}
                {field(`vcb${r.id}`, "Boarding point", bd.b, (s) => setBd((p) => ({ ...p, b: s })))}
                {field(`vcm${r.id}`, "Boarding point in Malayalam", bd.ml, (s) => setBd((p) => ({ ...p, ml: s })))}
                {field(`vcp${r.id}`, "Google map link (optional)", bd.map, (s) => setBd((p) => ({ ...p, map: s })), "https://…")}
              </>
            ) : (
              <>
                <label htmlFor={`vcv${r.id}`}>{none ? "Venue" : "New venue"}</label>
                <select id={`vcv${r.id}`} value={pick} onChange={(e) => setPick(e.target.value)}>
                  <option value="">Choose a venue</option>
                  {venues.map((v) => <option key={v.id} value={v.id}>{v.name}{venueAddr(v.name, v.address) ? `, ${venueAddr(v.name, v.address)}` : ""}</option>)}
                  <option value={NEW}>Add a new venue…</option>
                </select>
                {venueAddr(chosen?.name, chosen?.address) ? <div className="sub">{venueAddr(chosen?.name, chosen?.address)}</div> : null}
                {isNew ? (
                  <div style={{ marginTop: 4 }}>
                    <div className="sub">The new venue is saved to this centre's venue list when you confirm.</div>
                    {field(`nvn${r.id}`, "Venue name", nv.name, (s) => setNv((p) => ({ ...p, name: s })))}
                    {field(`nvml${r.id}`, "Venue name in Malayalam", nv.ml, (s) => setNv((p) => ({ ...p, ml: s })))}
                    {field(`nva${r.id}`, "Address", nv.addr, (s) => setNv((p) => ({ ...p, addr: s })))}
                    {field(`nvaml${r.id}`, "Address in Malayalam", nv.addrMl, (s) => setNv((p) => ({ ...p, addrMl: s })))}
                    {field(`nvp${r.id}`, "Pincode (optional)", nv.pin, (s) => setNv((p) => ({ ...p, pin: s })))}
                    {field(`nvg${r.id}`, "Google map link (optional)", nv.map, (s) => setNv((p) => ({ ...p, map: s })), "https://…")}
                  </div>
                ) : (
                  <div className="sub" style={{ marginTop: 4 }}>Pick a venue from the list, or add a new one. A venue needs its Malayalam name.</div>
                )}
                {noMl && <div className="why"><div>This venue has no Malayalam name yet. Add it under Settings, Venues first, or add the venue here as a new one.</div></div>}
              </>
            )}
            <label htmlFor={`vcr${r.id}`} style={{ marginTop: 8, display: "block" }}>Reason</label>
            <input id={`vcr${r.id}`} value={why} onChange={(e) => setWhy(e.target.value)} placeholder={trip ? "Why is the boarding point changing?" : none ? "Why is the venue being added now?" : "Why is the venue changing?"} />
            <div className="why chn" style={{ marginTop: 8 }}><div> The request shows the new {word} at once. {r.status === "Web updated" ? (needs.includes("web") ? `The website listing and the Ashram portal change together, when the web update person marks the portal updated, so they never show different ${word}s.` : "The website listing changes straight away.") : `The website listing is created with the new ${word} when the request is marked Web updated.`} The teams that hold the old {word} are told automatically.</div></div>
            {err && <div className="sub" role="alert" style={{ color: "var(--no)", marginTop: 6 }}>{err}</div>}
            <div className="acts" style={{ marginTop: 8 }}>
              <button disabled={busy || !why.trim() || (trip ? !bdOk : isNew ? !nvOk : !pick || noMl)} onClick={confirmChange}>{trip ? "Change boarding point" : none ? "Add venue" : "Change venue"}</button>
              <button className="o" style={LINK_BTN} onClick={close}>{trip ? "Keep the current boarding point" : none ? "Not now" : "Keep the current venue"}</button>
            </div>
          </>
        </ChangeRow>
      )}
    </>
  );
}
