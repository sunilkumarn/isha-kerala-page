"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { CONTACT_COLS, CONTACT_DEFAULT, contactCells, contactRowOf, missingContactTypes, type ContactRow } from "@/lib/scheduling";
import { useContactGroups } from "../contactGroups";
import { useMe } from "../MeContext";
import { Ic } from "../Icons";
import { useCentreChoice } from "../CentreChoice";
import ContactDialog, { contactEdit, type ContactEdit } from "../ContactDialog";

type Loaded = { contacts: ContactRow[]; uses: Record<string, number> };
// Each centre's numbers stay in memory for the visit, so switching back to it reads nothing again.
const lists = new Map<string, Loaded>();

/** The enquiry numbers of the centre chosen in the menu bar (read by that centre in the query), by contact row (from Settings > Program setup): one row per number, the phone as plain text (never a call
 *  button), Edit on each. Add contact offers only the types still missing, and saving goes through save_type_contact, which allows
 *  only their own centres and refuses a second number for a type. */
export default function CentreContactsPage() {
  const me = useMe();
  const { mine, sel, ready } = useCentreChoice();
  const key = `${me?.email ?? ""}|${sel}`;
  const cur = useRef(key);   // a read for a centre no longer chosen is kept, not shown
  cur.current = key;
  const [data, setData] = useState<Loaded | null>(lists.get(key) ?? null);
  const [ed, setEd] = useState<(ContactEdit & { types?: string[] }) | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const groups = useContactGroups() ?? [];
  const TYPES = [...groups, CONTACT_DEFAULT];

  const load = useCallback(async (force = false) => {
    if (!force && lists.has(key)) { setData(lists.get(key)!); return; }
    const cid = key.split("|")[1];
    if (!cid) { setData({ contacts: [], uses: {} }); return; }
    setData(null);   // never show the last centre's numbers while this one loads
    const k = await supabase.from("contacts").select(CONTACT_COLS).eq("city_id", cid).limit(1000);
    if (k.error) { setMsg(k.error.message); return; }
    const contacts = (k.data ?? []) as ContactRow[];
    // The same tie-break as Settings, Contacts: with two numbers for one type, the one on most website listings is the one shown.
    const uses: Record<string, number> = {};
    if (contacts.length) {
      const u = await supabase.from("sessions").select("contact_id").in("contact_id", contacts.map((x) => x.id)).limit(5000);
      for (const x of (u.data ?? []) as { contact_id: string }[]) uses[x.contact_id] = (uses[x.contact_id] ?? 0) + 1;
    }
    lists.set(key, { contacts, uses });
    if (cur.current === key) setData(lists.get(key)!);
  }, [key]);
  useEffect(() => { if (ready) void load(); }, [ready, load]);
  useEffect(() => { setEd(null); }, [sel]);   // another centre chosen: a dialog open for the last one closes

  const { cell, placed } = useMemo(() => contactCells(data?.contacts ?? [], data?.uses ?? {}), [data]);
  if (!(me?.centre_ids ?? []).length) return <div className="card"><div className="sub">Your login has no centre yet. Ask for your centre to be added to your login.</div></div>;
  const name = (cid: string) => mine.find((m) => m.id === cid)?.name ?? "";
  const centre = name(sel);
  const rowsOf = (cid: string) => [
    ...TYPES.flatMap((t) => (cell[`${cid}|${t}`] ? [{ c: cell[`${cid}|${t}`], type: t, place: null as string | null }] : [])),
    ...(placed[cid] ?? []).map((c) => ({ c, type: contactRowOf(c) ?? CONTACT_DEFAULT, place: c.place })),
  ];
  // Rows never repeat the centre (it is in the menu bar): "Thrissur - IE" reads "IE".
  const sub = (c: ContactRow, place: string | null) => {
    if (place) return place;
    const n = name(c.city_id);
    if (!n) return c.name;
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
  const missing = sel ? missingContactTypes(cell, sel, groups) : [];
  const add = () => { setMsg(null); setEd({ ...contactEdit(sel, ""), types: missing }); };
  const saved = () => { lists.delete(key); void load(true); };

  return (
    <>
      <div className="pghd pgrow cchd"><div className="pgt"><h1>Contacts</h1>
        <div className="sub">The enquiry numbers for {centre || "your centre"}, by program type. New requests start with these, and the website uses them when a request has none.</div></div>
        {data && missing.length > 0 && <button type="button" className="ccadd" onClick={add}><Ic n="plus" />Add contact</button>}
      </div>
      {msg && !ed && <div className="card"><div className="sub" role="alert">{msg}</div></div>}
      <div className="cclist" aria-label="Contacts">
        {!data ? <div className="sub ccempty">Loading…</div>
          : (() => { const rs = rowsOf(sel); return rs.length ? rs.map(row) : <div className="sub ccempty">No numbers yet. Use Add contact to add the first one.</div>; })()}
      </div>
      {ed && <ContactDialog init={ed} centre={name(ed.cid)} place={data?.contacts.find((x) => x.id === ed.id)?.place} types={ed.types}
        onDone={(ok) => { setEd(null); if (ok) saved(); }} />}
    </>
  );
}
