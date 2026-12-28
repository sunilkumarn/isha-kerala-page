"use client";

import { useState } from "react";
import { defaultGroupName, type MandalaProgram } from "@/lib/waGroups";
import { saveMandalaGroup } from "../waData";

/** The group of a program that has ended and has none yet: its name, with one Save. */
export default function CreateGroup({ program: p, cityId, district, word, onSaved }: { program: MandalaProgram; cityId: string | null; district: string | null; word?: string; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(defaultGroupName(p.centre, p.end_date ?? p.start_date, word));
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim()) return setMsg("Enter the group's name.");
    setBusy(true); setMsg(null);
    const bad = await saveMandalaGroup(p, { name, cityId, district });
    if (!bad) return onSaved();   // the row then has its group, and this form goes
    setBusy(false); setMsg(bad);
  };
  return (
    <div className="wmp2">
      <div className="f">
        <div><label htmlFor={`cg_${p.id}`}>Group name</label><input id={`cg_${p.id}`} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></div>
      </div>
      <div className="acts"><button disabled={busy} onClick={save}>Save</button>{msg && <span className="sub" role="alert">{msg}</span>}</div>
    </div>
  );
}
