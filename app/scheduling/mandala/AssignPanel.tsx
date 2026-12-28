"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { contactOf, contactProblem, defaultGroupName, stateLabel, supporterChoices, type GroupContact, type Ishanga, type MandalaProgram, type WaGroup } from "@/lib/waGroups";
import { saveMandalaGroup } from "../waData";
import WaContactFields from "../WaContactFields";
import Welcome from "./Welcome";

type Props = { program: MandalaProgram; group: WaGroup | null; ishangas: Ishanga[]; contacts: GroupContact[]; districtOf: Record<string, string>; template: string; onSaved: () => Promise<void> };

/** One program's supporting Ishangas, its mandala group and its point of contact, with one Save. */
export default function AssignPanel({ program: p, group, ishangas, contacts, districtOf, template, onSaved }: Props) {
  const [sup, setSup] = useState<string[]>(p.supporter_ids ?? []);
  const [q, setQ] = useState("");
  const [name, setName] = useState(group?.name ?? defaultGroupName(p.centre, p.end_date ?? p.start_date));
  const [contact, setContact] = useState(contactOf(group));
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const choices = supporterChoices(ishangas, p.main_id);
  const nameOf = (id: string) => ishangas.find((t) => t.id === id)?.name ?? (p.supporter_names ?? [])[(p.supporter_ids ?? []).indexOf(id)] ?? "Ishanga";
  const needle = q.trim().toLowerCase();
  const list = choices.filter((t) => !needle || t.name.toLowerCase().includes(needle));
  const id = (k: string) => `as_${p.id}_${k}`;

  const save = async () => {
    if (!name.trim()) return setMsg("Enter the group's name.");
    const wrong = contactProblem(contact);
    if (wrong) return setMsg(wrong);
    setBusy(true); setMsg(null);
    const fail = (m: string) => { setBusy(false); setMsg(m); };
    const s = await supabase.rpc("set_request_supporters", { p_request: p.id, p_teachers: sup });
    if (s.error) return fail(s.error.message);
    const bad = await saveMandalaGroup(p, { name, contact, district: districtOf[p.centre] ?? null });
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
          <input id={id("q")} placeholder="Search a name" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="wsl" role="group" aria-label="Supporting Ishangas">
            {list.map((t) => <label key={t.id}><input type="checkbox" checked={sup.includes(t.id)} onChange={(e) => setSup(e.target.checked ? [...sup, t.id] : sup.filter((y) => y !== t.id))} />{t.name}</label>)}
            {list.length === 0 && <div className="sub">No Ishanga matches.</div>}
          </div>
          <div className="sub">Ishangas with SPS or Satsang. The main Ishanga is left out.</div>
        </div>
        <div className="wmcol">
          <div><label htmlFor={id("n")}>Group name</label><input id={id("n")} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <WaContactFields id={id("c")} value={contact} logins={contacts} onChange={setContact} />
          {group && group.state !== "active" && <div className="sub">This group is {stateLabel(group.state).toLowerCase()}.</div>}
        </div>
      </div>
      <div className="acts"><button disabled={busy} onClick={save}>Save</button>{msg && <span className="sub" role="status">{msg}</span>}</div>
      {group && <Welcome program={p} group={group} template={template} />}
    </div>
  );
}
