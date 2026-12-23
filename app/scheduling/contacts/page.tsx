"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { CONTACT_COLS, CONTACT_DEFAULT, centreIds, contactCells, contactRowOf, groupedByCentre, missingContactTypes, type ContactRow } from "@/lib/scheduling";
import { useContactGroups } from "../contactGroups";
import { useMe } from "../MeContext";
import { Ic } from "../Icons";
import { useCentreChoice } from "../CentreChoice";
import { CentreHead } from "../CentreHead";
import ContactDialog, { contactEdit, type ContactEdit } from "../ContactDialog";

type Loaded = { contacts: ContactRow[]; uses: Record<string, number> };
// Each choice's numbers stay in memory for the visit, so switching back to it reads nothing again.
const lists = new Map<string, Loaded>();

/** The enquiry numbers of a centre coordinator's centres, by contact row (from Settings > Program setup): one row per number, the phone as plain text (never a call
 *  button), Edit on each. Add contact offers only the types still missing, and saving goes through save_type_contact, which allows
 *  only their own centres and refuses a second number for a type. */
export default function CentreContactsPage() {
  const me = useMe();
  const { mine, sel, ready, counts, recount } = useCentreChoice();
  const ids = mine.length ? centreIds(sel, mine) : (me?.centre_ids ?? []);
  const key = `${me?.email ?? ""}|${ids.join(",")}`;
  const grouped = groupedByCentre(sel, mine);
  const [data, setData] = useState<Loaded | null>(lists.get(key) ?? null);
  const [ed, setEd] = useState<(ContactEdit & { types?: string[]; all?: boolean }) | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const groups = useContactGroups() ?? [];
  const TYPES = [...groups, CONTACT_DEFAULT];

  const load = useCallback(async (force = false) => {
    if (!force && lists.has(key)) { setData(lists.get(key)!); return; }
    const list = key.split("|")[1] ? key.split("|")[1].split(",") : [];
    if (!list.length) { setData({ contacts: [], uses: {} }); return; }
    setData(null);
    const k = await supabase.from("contacts").select(CONTACT_COLS).in("city_id", list).limit(1000);
    if (k.error) { setMsg(k.error.message); return; }
    const contacts = (k.data ?? []) as ContactRow[];
    // The same tie-break as Settings, Contacts: with two numbers for one type, the one on most website listings is the one shown.
    const uses: Record<string, number> = {};
    if (contacts.length) {
      const u = await supabase.from("sessions").select("contact_id").in("contact_id", contacts.map((x) => x.id)).limit(5000);
      for (const x of (u.data ?? []) as { contact_id: string }[]) uses[x.contact_id] = (uses[x.contact_id] ?? 0) + 1;
    }
    lists.set(key, { contacts, uses });
    setData(lists.get(key)!);
  }, [key]);
  useEffect(() => { if (ready) void load(); }, [ready, load]);

  const { cell, placed } = useMemo(() => contactCells(data?.contacts ?? [], data?.uses ?? {}), [data]);
  if (!(me?.centre_ids ?? []).length) return <div className="card"><div className="sub">Your login has no centre yet. Ask for your centre to be added to your login.</div></div>;
  const name = (cid: string) => mine.find((m) => m.id === cid)?.name ?? "";
  const rowsOf = (cid: string) => [
    ...TYPES.flatMap((t) => (cell[`${cid}|${t}`] ? [{ c: cell[`${cid}|${t}`], type: t, place: null as string | null }] : [])),
    ...(placed[cid] ?? []).map((c) => ({ c, type: contactRowOf(c) ?? CONTACT_DEFAULT, place: c.place })),
  ];
  // Under a centre heading the centre is not repeated: "Thrissur - IE" reads "IE".
  const sub = (c: ContactRow, place: string | null) => {
    if (place) return place;
    if (!grouped) return c.name;
    const n = name(c.city_id);
    return c.name.replace(new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*-?\\s*`, "i"), "") || "Centre number";
  };
  const row = ({ c, type, place }: { c: ContactRow; type: string; place: string | null }) => {
    const s = sub(c, place);   // left out when it only repeats the type ("Satsang" under "Satsang")
    return (
    <div className="ccrow" key={c.id}>
      <span className="ccmain"><b>{type}</b>{s && s.toLowerCase() !== type.toLowerCase() && <small>{s}</small>}</span>
      <span className="ccpin ccph">{c.phone || <span className="sub">No number</span>}</span>
      <button type="button" className="o ccedit" aria-label={`Edit ${type} number`} onClick={() => { setMsg(null); setEd(contactEdit(c.city_id, type, c)); }}>Edit</button>
    </div>
    );
  };
  // The chosen centre (or the only one) is preselected; with all of several centres the dialog asks which one.
  const target = sel !== "all" ? sel : mine.length === 1 ? mine[0].id : "";
  const canAdd = target ? missingContactTypes(cell, target, groups).length > 0 : ids.some((cid) => missingContactTypes(cell, cid, groups).length > 0);
  const add = () => { setMsg(null); setEd(target ? { ...contactEdit(target, ""), types: missingContactTypes(cell, target, groups) } : { ...contactEdit("", ""), all: true }); };
  const saved = () => { for (const k of Array.from(lists.keys())) if (k.startsWith(`${me?.email ?? ""}|`)) lists.delete(k); recount("contacts"); void load(true); };

  return (
    <>
      <div className="pghd pgrow cchd"><div className="pgt"><h1>Contacts</h1>
        <div className="sub">The enquiry numbers for your {mine.length > 1 ? "centres" : "centre"}, by program type. New requests start with these, and the website uses them when a request has none.</div></div>
        {data && canAdd && <button type="button" className="ccadd" onClick={add}><Ic n="plus" />Add contact</button>}
      </div>
      {msg && !ed && <div className="card"><div className="sub" role="alert">{msg}</div></div>}
      <div className="cclist" aria-label="Contacts">
        {!data ? <div className="sub ccempty">Loading…</div> : grouped
          ? ids.map((cid) => { const rs = rowsOf(cid); return <Fragment key={cid}><CentreHead name={name(cid)} n={counts.contacts?.[cid] ?? rs.length} unit="number" />{rs.map(row)}{!rs.length ? <div className="sub ccempty">No numbers yet.</div> : null}</Fragment>; })
          : (() => { const rs = ids.flatMap(rowsOf); return rs.length ? rs.map(row) : <div className="sub ccempty">No numbers yet. Use Add contact to add the first one.</div>; })()}
      </div>
      {ed && <ContactDialog init={ed} centre={name(ed.cid)} place={data?.contacts.find((x) => x.id === ed.id)?.place} types={ed.types}
        centres={ed.all ? ids.map((cid) => ({ id: cid, name: name(cid), missing: missingContactTypes(cell, cid, groups) })) : undefined}
        onDone={(ok) => { setEd(null); if (ok) saved(); }} />}
    </>
  );
}
