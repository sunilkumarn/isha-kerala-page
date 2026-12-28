"use client";

import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import { defaultGroupName, stateLabel, supporterChoices, supporterLabels, type Ishanga, type MandalaProgram, type WaGroup } from "@/lib/waGroups";
import { saveMandalaGroup } from "../waData";
import AddIshanga from "./AddIshanga";

type Props = { program: MandalaProgram; group: WaGroup | null; ishangas: Ishanga[]; cityId: string | null; district: string | null; nameFormat?: string; onSaved: () => Promise<void> };

/** One program's supporting Ishangas and the name of its group, with one Save. */
export default function Supporters({ program: p, group, ishangas, cityId, district, nameFormat, onSaved }: Props) {
  const [sup, setSup] = useState<string[]>(p.supporter_ids ?? []);
  const [name, setName] = useState(group?.name ?? defaultGroupName(p, nameFormat));
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const done = useCallback(() => setAdding(false), []);
  const nameOf = (id: string) => supporterLabels({ ...p, supporter_ids: [id], supporter_names: [(p.supporter_names ?? [])[(p.supporter_ids ?? []).indexOf(id)] ?? "Ishanga"] }, ishangas)[0];
  const choose = (ids: string[]) => { setMsg(null); setSup(ids); };

  const save = async () => {
    if (!name.trim()) return setMsg("Enter the group's name.");
    setBusy(true); setMsg(null);
    const fail = (m: string) => { setBusy(false); setMsg(m); };
    const s = await supabase.rpc("set_request_supporters", { p_request: p.id, p_teachers: sup });
    if (s.error) return fail(s.error.message);
    const bad = await saveMandalaGroup(p, { name, cityId, district });
    if (bad) return fail(`The supporters are saved. The group is not: ${bad}`);
    await onSaved();
    setBusy(false); setMsg("Saved.");
  };

  return (
    <section className="wms">
      <h3>Supporting Ishangas</h3>
      <div className="wmc">
        {sup.map((x) => <span key={x} className="wmch">{nameOf(x)}<button type="button" className="wsx" aria-label={`Remove ${nameOf(x)}`} onClick={() => choose(sup.filter((y) => y !== x))}>×</button></span>)}
        <button type="button" className="o wmadd" onClick={() => setAdding(true)}>Add Ishanga</button>
      </div>
      <label htmlFor={`sn_${p.id}`}>Group name</label>
      <div className="wmn"><input id={`sn_${p.id}`} maxLength={120} value={name} onChange={(e) => { setMsg(null); setName(e.target.value); }} /><button type="button" disabled={busy} onClick={save}>Save</button></div>
      {(msg || (group && group.state !== "active")) && <div className="sub" role="status">{msg ?? `This group is ${stateLabel(group!.state).toLowerCase()}.`}</div>}
      {adding && <AddIshanga choices={supporterChoices(ishangas, p.main_id)} chosen={sup} onChange={choose} onDone={done} />}
    </section>
  );
}
