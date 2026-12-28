"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { contactOf, GROUP_LANGUAGES, GROUP_STATES, GROUP_TYPES, isWebLink, KIND_TYPE, todayIst, type Coordinator, type WaGroup } from "@/lib/waGroups";
import { DORDER } from "../CityOptions";
import PointOfContact from "../PointOfContact";
import { errText, refused } from "../waData";

type Props = { group: WaGroup | null; kinds: string[]; coordinators: Coordinator[]; cityOf: Record<string, string>; centres: string[]; districtOf: Record<string, string>; onDone: (msg: string) => void; onCancel: () => void; onKind: (name: string) => Promise<void> };

/** Add or edit a group: Mandala Scheduling and admin only. The member count is changed in the list, where its history is kept. */
export default function GroupForm({ group, kinds, coordinators, cityOf, centres, districtOf, onDone, onCancel, onKind }: Props) {
  const [d, setD] = useState({ name: group?.name ?? "", type: group?.group_type ?? "Meditators", kind: group?.kind ?? "", centre: group?.centre ?? "", district: group?.district ?? "", language: group?.language ?? "Malayalam", contact: group?.contact_email ?? null, link: group?.link ?? "", state: group?.state ?? "active" });
  const [newKind, setNewKind] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof d>) => setD((x) => ({ ...x, ...p }));
  // A group saved under a name that is not a centre keeps the centre it has.
  const cityId = cityOf[d.centre] ?? (d.centre === group?.centre ? group.city_id : null);
  const id = (k: string) => `wg_${group?.id ?? "new"}_${k}`;

  const saveKind = async () => {
    const n = (newKind ?? "").trim().replace(/\s+/g, " ");
    if (!n) return setErr("Enter the kind's name.");
    const have = kinds.find((k) => k.toLowerCase() === n.toLowerCase());
    setErr(null); setBusy(true);
    try { if (!have) await onKind(n); set({ kind: have ?? n }); setNewKind(null); } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  const save = async () => {
    const link = d.link.trim();
    if (!d.name.trim()) return setErr("Enter the group's name.");
    if (!d.centre) return setErr("Choose the centre.");
    if (d.type === KIND_TYPE && !d.kind) return setErr("Choose the kind.");
    if (link && !isWebLink(link)) return setErr("The invite link must start with https://.");
    setErr(null); setBusy(true);
    const row = {
      name: d.name.trim(), group_type: d.type, kind: d.type === KIND_TYPE ? d.kind : null, centre: d.centre, district: d.district || null, language: d.language || null,
      contact_email: contactOf(coordinators, cityId, d.contact)?.email ?? null, city_id: cityId, link: link || null, state: d.state, updated_at: new Date().toISOString(),
      merged_on: d.state === "merged" ? group?.merged_on ?? todayIst() : null, merge_into: d.state === "merged" ? group?.merge_into ?? null : null,
    };
    const r = group ? await supabase.from("wa_groups").update(row).eq("id", group.id).select("id") : await supabase.from("wa_groups").insert(row).select("id");
    setBusy(false);
    const bad = r.error?.message ?? refused(r.data);
    if (bad) return setErr(bad);
    onDone(group ? "Saved." : `“${row.name}” is added.`);
  };
  const opts = (list: readonly string[], none?: string) => <>{none !== undefined && <option value="">{none}</option>}{list.map((x) => <option key={x}>{x}</option>)}</>;

  return (
    <>
      <div className="f">
        <div><label htmlFor={id("n")}>Group name</label><input id={id("n")} maxLength={120} value={d.name} onChange={(e) => set({ name: e.target.value })} /></div>
        <div><label htmlFor={id("t")}>Type</label><select id={id("t")} value={d.type} onChange={(e) => set({ type: e.target.value })}>{opts(GROUP_TYPES)}</select></div>
        {d.type === KIND_TYPE && (
          <div><label htmlFor={id("k")}>Kind</label>
            {newKind === null ? (
              <select id={id("k")} value={d.kind} onChange={(e) => (e.target.value === "+" ? setNewKind("") : set({ kind: e.target.value }))}>{opts(d.kind && !kinds.includes(d.kind) ? [...kinds, d.kind] : kinds, "Choose the kind")}<option value="+">Add a kind…</option></select>
            ) : (
              <div className="acts"><input id={id("k")} aria-label="New kind" placeholder="New kind" maxLength={40} autoFocus value={newKind} onChange={(e) => setNewKind(e.target.value)} /><button type="button" disabled={busy} onClick={saveKind}>Add kind</button><button type="button" className="o" onClick={() => setNewKind(null)}>Cancel</button></div>
            )}
          </div>
        )}
        <div><label htmlFor={id("c")}>Centre</label><select id={id("c")} value={d.centre} onChange={(e) => set({ centre: e.target.value, contact: null, district: districtOf[e.target.value] ?? d.district })}>{opts(centres, "Choose the centre")}</select></div>
        <div><label htmlFor={id("d")}>District</label><select id={id("d")} value={d.district} onChange={(e) => set({ district: e.target.value })}>{opts(DORDER, "Not set")}</select></div>
        <div><label htmlFor={id("l")}>Language</label><select id={id("l")} value={d.language} onChange={(e) => set({ language: e.target.value })}>{opts(GROUP_LANGUAGES, "Not set")}</select></div>
        <PointOfContact id={id("p")} cityId={cityId} chosen={d.contact} coordinators={coordinators} onChange={(contact) => set({ contact })} />
        <div><label htmlFor={id("s")}>Status</label><select id={id("s")} value={d.state} onChange={(e) => set({ state: e.target.value })}>{GROUP_STATES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label htmlFor={id("i")}>Invite link</label><input id={id("i")} inputMode="url" maxLength={300} placeholder="https://chat.whatsapp.com/…" value={d.link} onChange={(e) => set({ link: e.target.value })} /></div>
      </div>
      {err && <div className="why" role="alert">{err}</div>}
      <div className="acts"><button disabled={busy} onClick={save}>{group ? "Save changes" : "Add group"}</button><button className="o" onClick={onCancel}>Cancel</button></div>
    </>
  );
}
