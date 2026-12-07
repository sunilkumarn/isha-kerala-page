"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { VC_DONE, VC_TEAMS } from "@/lib/scheduling";
import { useMe } from "./MeContext";

/** One button for each team that still has to act on a venue or contact change, shown only to the people who can do that part. */
export default function ChangeActs({ id, kind, needs, acks, onDone }: { id: string; kind: "venue" | "contact"; needs?: string[]; acks?: Record<string, { by?: string; at?: string }>; onDone: () => void }) {
  const me = useMe();
  const roles = me?.roles ?? [];
  const sched = roles.includes("scheduling") || roles.includes("hatha_scheduling") || roles.includes("admin");
  const mine = (t: string) => sched || (t === "web" && roles.includes("web_update")) || (t === "creative" && (roles.includes("creative_coordinator") || roles.includes("creative_volunteer"))) || (t === "comm" && roles.includes("communication"));
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const list = needs ?? [];
  if (!list.length) return null;
  const go = async (t: string) => {
    setBusy(t); setErr(null);
    const { error } = await supabase.rpc(kind === "venue" ? "ack_venue_change" : "ack_contact_change", { p_request: id, p_team: t });
    setBusy("");
    if (error) return setErr(error.message);
    onDone();
  };
  return (
    <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
      {list.map((t) => (
        <div key={t} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span className="sub">{VC_TEAMS[t] ?? t}</span>
          {acks?.[t] ? <span className="sub">Done{acks[t].by ? ` by ${acks[t].by!.split("@")[0]}` : ""}</span>
            : mine(t) ? <button className="o sm" disabled={!!busy} onClick={() => go(t)}>{VC_DONE[t] ? `Mark ${VC_DONE[t].toLowerCase()}` : "Mark done"}</button>
            : <span className="sub">Waiting</span>}
        </div>
      ))}
      {err && <div className="sub" role="alert" style={{ color: "var(--no)" }}>{err}</div>}
    </div>
  );
}
