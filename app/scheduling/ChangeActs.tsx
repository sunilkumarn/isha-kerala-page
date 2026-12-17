"use client";

import { useState } from "react";
import { Who } from "./whoName";
import { supabase } from "@/lib/supabase";
import { VC_DONE, VC_TEAMS } from "@/lib/scheduling";
import { useMe } from "./MeContext";

/** One button for each team that still has to act on a venue or contact change, shown only to the people who can do that part. */
export default function ChangeActs({ id, kind, needs, acks, onDone }: { id: string; kind: "venue" | "contact" | "cancel"; needs?: string[]; acks?: Record<string, { by?: string; at?: string }>; onDone: () => void }) {
  const me = useMe();
  const roles = me?.roles ?? [];
  const sched = roles.includes("scheduling") || roles.includes("hatha_scheduling") || roles.includes("admin");
  const mine = (t: string) => sched || (t === "web" && roles.includes("web_update")) || (t === "creative" && (roles.includes("creative_coordinator") || roles.includes("creative_volunteer"))) || (t === "comm" && roles.includes("communication"));
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const list = needs ?? [];
  const labels: Record<string, string> = kind === "cancel" ? { web: "Web update (Foundation portal)", creative: "Creative (stop the poster)", comm: "Communication (tell the groups)" } : VC_TEAMS;
  const doneTxt: Record<string, string> = kind === "cancel" ? { web: "Mark portal updated", creative: "Mark creative stopped", comm: "Mark groups told" } : Object.fromEntries(Object.entries(VC_DONE).map(([k, v]) => [k, `Mark ${v.toLowerCase()}`]));
  if (!list.length) return null;
  const go = async (t: string) => {
    setBusy(t); setErr(null);
    const { error } = await supabase.rpc(kind === "venue" ? "ack_venue_change" : kind === "cancel" ? "ack_cancel_change" : "ack_contact_change", { p_request: id, p_team: t });
    setBusy("");
    if (error) return setErr(error.message);
    onDone();
  };
  return (
    <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
      {list.map((t) => (
        <div key={t} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span className="sub">{labels[t] ?? t}</span>
          {acks?.[t] ? <span className="sub">Done{acks[t].by ? <> by <Who email={acks[t].by!} /></> : null}</span>
            : mine(t) ? <button className="o sm" disabled={!!busy} onClick={() => go(t)}>{doneTxt[t] ?? "Mark done"}</button>
            : <span className="sub">Waiting</span>}
        </div>
      ))}
      {err && <div className="sub" role="alert" style={{ color: "var(--no)" }}>{err}</div>}
    </div>
  );
}
