"use client";

import { useState } from "react";
import { contactOf, defaultGroupName, type Coordinator, type MandalaProgram } from "@/lib/waGroups";
import { saveMandalaGroup } from "../waData";
import PointOfContact from "../PointOfContact";

/** The group of a program that has ended and has none yet: its name and point of contact, with one Save. */
export default function CreateGroup({ program: p, coordinators, cityId, district, word, onSaved }: { program: MandalaProgram; coordinators: Coordinator[]; cityId: string | null; district: string | null; word?: string; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(defaultGroupName(p.centre, p.end_date ?? p.start_date, word));
  const [contact, setContact] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim()) return setMsg("Enter the group's name.");
    setBusy(true); setMsg(null);
    const bad = await saveMandalaGroup(p, { name, contact: contactOf(coordinators, cityId, contact)?.email ?? null, cityId, district });
    if (!bad) return onSaved();   // the row then has its group, and this form goes
    setBusy(false); setMsg(bad);
  };
  return (
    <div className="wmp2">
      <div className="f">
        <div><label htmlFor={`cg_${p.id}`}>Group name</label><input id={`cg_${p.id}`} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <PointOfContact id={`cc_${p.id}`} cityId={cityId} chosen={contact} coordinators={coordinators} onChange={setContact} />
      </div>
      <div className="acts"><button disabled={busy} onClick={save}>Save</button>{msg && <span className="sub" role="alert">{msg}</span>}</div>
    </div>
  );
}
