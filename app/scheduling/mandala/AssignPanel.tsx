"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { contactOf, defaultGroupName, filterIshangas, ishangaLabel, stateLabel, supporterLabels, supporterChoices, type Coordinator, type Ishanga, type MandalaProgram, type WaGroup } from "@/lib/waGroups";
import { saveMandalaGroup } from "../waData";
import PointOfContact from "../PointOfContact";

type Props = { program: MandalaProgram; group: WaGroup | null; ishangas: Ishanga[]; coordinators: Coordinator[]; cityId: string | null; districtOf: Record<string, string>; word?: string; onSaved: () => Promise<void> };

/** One program's supporting Ishangas, its mandala group and its point of contact, with one Save. */
export default function AssignPanel({ program: p, group, ishangas, coordinators, cityId, districtOf, word, onSaved }: Props) {
  const [sup, setSup] = useState<string[]>(p.supporter_ids ?? []);
  const [q, setQ] = useState("");
  const [name, setName] = useState(group?.name ?? defaultGroupName(p.centre, p.end_date ?? p.start_date, word));
  const [contact, setContact] = useState(group?.contact_email ?? null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const choices = supporterChoices(ishangas, p.main_id);
  const nameOf = (id: string) => supporterLabels({ ...p, supporter_ids: [id], supporter_names: [(p.supporter_names ?? [])[(p.supporter_ids ?? []).indexOf(id)] ?? "Ishanga"] }, ishangas)[0];
  const list = filterIshangas(choices, q);
  const id = (k: string) => `as_${p.id}_${k}`;

  const save = async () => {
    if (!name.trim()) return setMsg("Enter the group's name.");
    setBusy(true); setMsg(null);
    const fail = (m: string) => { setBusy(false); setMsg(m); };
    const s = await supabase.rpc("set_request_supporters", { p_request: p.id, p_teachers: sup });
    if (s.error) return fail(s.error.message);
    const bad = await saveMandalaGroup(p, { name, contact: contactOf(coordinators, cityId, contact)?.email ?? null, cityId, district: districtOf[p.centre] ?? null });
    if (bad) return fail(`The supporters are saved. The group is not: ${bad}`);
    await onSaved();
    setBusy(false); setMsg("Saved.");
  };

  return (
    <div className="wmp2">
      <div className="f">
        <div>
          <label htmlFor={id("q")}>Supporting Ishangas <span className="sub">{sup.length} chosen</span></label>
          {sup.length > 0 && <div className="wsc">{sup.map((x) => <span key={x}>{nameOf(x)} <button type="button" className="wsx" aria-label={`Remove ${nameOf(x)}`} onClick={() => setSup(sup.filter((y) => y !== x))}>×</button></span>)}</div>}
          <input id={id("q")} placeholder="Search a name or centre" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="wsl" role="group" aria-label="Supporting Ishangas">
            {list.map((t) => <label key={t.id}><input type="checkbox" checked={sup.includes(t.id)} onChange={(e) => setSup(e.target.checked ? [...sup, t.id] : sup.filter((y) => y !== t.id))} /><span>{ishangaLabel(t)}</span></label>)}
            {list.length === 0 && <div className="sub">No Ishanga matches.</div>}
          </div>
          <div className="sub">Ishangas with SPS or Satsang. The main Ishanga is left out.</div>
        </div>
        <div className="wmcol">
          <div><label htmlFor={id("n")}>Group name</label><input id={id("n")} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <PointOfContact id={id("c")} cityId={cityId} chosen={contact} coordinators={coordinators} onChange={setContact} />
          {group && group.state !== "active" && <div className="sub">This group is {stateLabel(group.state).toLowerCase()}.</div>}
        </div>
      </div>
      <div className="acts"><button disabled={busy} onClick={save}>Save</button>{msg && <span className="sub" role="status">{msg}</span>}</div>
    </div>
  );
}
