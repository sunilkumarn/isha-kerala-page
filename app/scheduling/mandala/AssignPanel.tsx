"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { defaultGroupName, mandalaStart, stateLabel, supporterChoices, unmarkedGroups, type GroupContact, type Ishanga, type MandalaProgram, type WaGroup } from "@/lib/waGroups";
import { refused } from "../waData";
import Welcome from "./Welcome";

type Props = { program: MandalaProgram; group: WaGroup | null; groups: WaGroup[]; ishangas: Ishanga[]; contacts: GroupContact[]; districtOf: Record<string, string>; template: string; onSaved: () => Promise<void> };

/** One program's supporting Ishangas, its mandala group (a new one, or one that already exists) and its point of contact, with one Save. */
export default function AssignPanel({ program: p, group, groups, ishangas, contacts, districtOf, template, onSaved }: Props) {
  const [sup, setSup] = useState<string[]>(p.supporter_ids ?? []);
  const [q, setQ] = useState("");
  const [use, setUse] = useState("");   // an existing group's id; empty: a new group
  const [name, setName] = useState(group?.name ?? defaultGroupName(p.centre, p.end_date ?? p.start_date));
  const [contact, setContact] = useState(group?.contact_email ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const choices = supporterChoices(ishangas, p.main_id);
  const nameOf = (id: string) => ishangas.find((t) => t.id === id)?.name ?? (p.supporter_names ?? [])[(p.supporter_ids ?? []).indexOf(id)] ?? "Ishanga";
  const needle = q.trim().toLowerCase();
  const list = choices.filter((t) => !needle || t.name.toLowerCase().includes(needle));
  const free = unmarkedGroups(groups, p.centre), here = free.filter((g) => g.centre === p.centre), away = free.filter((g) => g.centre !== p.centre);
  const id = (k: string) => `as_${p.id}_${k}`;
  const known = !contact || contacts.some((c) => c.email === contact);

  const pick = (gid: string) => {
    const g = groups.find((x) => x.id === gid);
    setUse(gid); setName(g?.name ?? defaultGroupName(p.centre, p.end_date ?? p.start_date)); if (g?.contact_email) setContact(g.contact_email);
  };
  const save = async () => {
    if (!name.trim()) return setMsg("Enter the group's name.");
    setBusy(true); setMsg(null);
    const fail = (m: string) => { setBusy(false); setMsg(m); };
    const s = await supabase.rpc("set_request_supporters", { p_request: p.id, p_teachers: sup });
    if (s.error) return fail(s.error.message);
    // The program's group may have been made in another window since this page was opened: that one is changed, not a second one added.
    const had = await supabase.from("wa_groups").select("id").eq("request_id", p.id).limit(1);
    if (had.error) return fail(`The supporters are saved. The group is not: ${had.error.message}`);
    const row = { name: name.trim(), contact_email: contact || null, group_type: "Mandala", request_id: p.id, started_on: mandalaStart(p), updated_at: new Date().toISOString() };
    const target = (had.data?.[0] as { id: string } | undefined)?.id ?? (use || null);
    const g = target
      ? await supabase.from("wa_groups").update({ ...row, ...(target === use ? { state: "active" } : {}) }).eq("id", target).select("id")
      : await supabase.from("wa_groups").insert({ ...row, centre: p.centre, district: districtOf[p.centre] ?? null, state: "active" }).select("id");
    const bad = g.error?.message ?? refused(g.data);
    if (bad) return fail(`The supporters are saved. The group is not: ${bad}`);
    await onSaved();
    setBusy(false); setUse(""); setMsg("Saved.");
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
          {!group && free.length > 0 && (
            <div><label htmlFor={id("u")}>Group</label>
              <select id={id("u")} value={use} onChange={(e) => pick(e.target.value)}>
                <option value="">Make a new group</option>
                {here.length > 0 && <optgroup label={`Already running in ${p.centre}`}>{here.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</optgroup>}
                {away.length > 0 && <optgroup label="Other centres">{away.map((g) => <option key={g.id} value={g.id}>{g.name}{g.centre ? ` · ${g.centre}` : ""}</option>)}</optgroup>}
              </select>
            </div>
          )}
          <div><label htmlFor={id("n")}>Group name</label><input id={id("n")} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div><label htmlFor={id("c")}>Point of contact</label>
            <select id={id("c")} value={contact} onChange={(e) => setContact(e.target.value)}>
              <option value="">Not set</option>
              {!known && <option value={contact}>Name not in Team</option>}
              {contacts.map((c) => <option key={c.email} value={c.email}>{c.full_name?.trim() || "Name not in Team"}</option>)}
            </select>
            {contacts.length === 0 && <div className="sub">No one has the Group contact role yet. An admin adds it in Team.</div>}
          </div>
          {group && group.state !== "active" && <div className="sub">This group is {stateLabel(group.state).toLowerCase()}.</div>}
        </div>
      </div>
      <div className="acts"><button disabled={busy} onClick={save}>Save</button>{msg && <span className="sub" role="status">{msg}</span>}</div>
      {group && <Welcome program={p} group={group} contact={contacts.find((c) => c.email === group.contact_email) ?? null} template={template} />}
    </div>
  );
}
