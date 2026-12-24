"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { CONTACT_COLS, CONTACT_DEFAULT, contactCells, contactRowOf, missingContactTypes, splitPhones, type ContactRow } from "@/lib/scheduling";
import { useContactGroups } from "../contactGroups";
import { useMe } from "../MeContext";
import { Ic } from "../Icons";
import { useCentreChoice } from "../CentreChoice";
import ContactDialog, { contactEdit, type ContactEdit } from "../ContactDialog";

type Row = ContactRow & { whatsapp?: string | null };
type Loaded = { contacts: Row[]; uses: Record<string, number> };
// A 10-digit mobile reads "98765 43210"; anything else is shown as it is stored.
const fmt = (d: string) => (/^\d{10}$/.test(d) ? `${d.slice(0, 5)} ${d.slice(5)}` : d);
const nums = (v: string | null | undefined) => { const p = splitPhones(v); return p.length ? p.map(fmt).join(" · ") : (v ?? "").trim(); };
// Each centre's numbers stay in memory for the visit, so switching back to it reads nothing again.
const lists = new Map<string, Loaded>();

/** The enquiry numbers of the centre chosen in the menu bar (read by that centre in the query), by contact row (from Settings > Program setup): one row per number, the phone as plain text (never a call
 *  button), Edit on each. Add contact offers only the types still missing, and saving goes through save_type_contact, which allows
 *  only their own centres and refuses a second number for a type. */
export default function CentreContactsPage() {
  const me = useMe();
  const { sel, ready } = useCentreChoice();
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
    const k = await supabase.from("contacts").select(`${CONTACT_COLS}, whatsapp`).eq("city_id", cid).limit(1000);
    if (k.error) { setMsg(k.error.message); return; }
    const contacts = (k.data ?? []) as Row[];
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
  const rowsOf = (cid: string) => [
    ...TYPES.flatMap((t) => (cell[`${cid}|${t}`] ? [{ c: cell[`${cid}|${t}`], type: t, place: null as string | null }] : [])),
    ...(placed[cid] ?? []).map((c) => ({ c, type: contactRowOf(c) ?? CONTACT_DEFAULT, place: c.place })),
  ];
  // One card per program type: the type (and the place, for a place's own number), Edit, then the numbers as plain text.
  // No call or message buttons, and never the centre (the picker in the menu bar says it).
  const card = ({ c, type, place }: { c: Row; type: string; place: string | null }) => {
    const ph = nums(c.phone), wa = nums(c.whatsapp);
    const dflt = type === CONTACT_DEFAULT && !place;
    return (
      <div className={`cccard${dflt ? " dflt" : ""}`} key={c.id}>
        <div className="cccardh">
          <b>{type}{place ? <span className="ccplace"> · {place}</span> : null}</b>
          {/* "sm" keeps the global desktop button size off this text link */}
          <button type="button" className="sm cclink" aria-label={`Edit ${type}${place ? ` ${place}` : ""} number`} onClick={() => { setMsg(null); setEd(contactEdit(c.city_id, type, c)); }}>Edit</button>
        </div>
        {dflt ? <div className="ccmut">Used for any program without its own number</div> : null}
        <div className="ccmut ccnums">
          {ph ? <span>Phone {ph}</span> : null}
          {wa ? <span>WhatsApp {wa}</span> : null}
          {!ph && !wa ? <span>No number</span> : null}
        </div>
      </div>
    );
  };
  const missing = sel ? missingContactTypes(cell, sel, groups) : [];
  const add = () => { setMsg(null); setEd({ ...contactEdit(sel, ""), types: missing }); };
  const saved = () => { lists.delete(key); void load(true); };

  return (
    <>
      <div className="pghd pgrow cchd"><div className="pgt"><h1>Contacts</h1>
        <div className="sub">Enquiry numbers by program type. New requests and the website use them when a request has none.</div></div>
        {data && missing.length > 0 && <button type="button" className="ccadd" onClick={add}><Ic n="plus" />Add contact</button>}
      </div>
      {msg && !ed && <div className="card"><div className="sub" role="alert">{msg}</div></div>}
      <div className="cclist" aria-label="Contacts">
        {!data ? <div className="sub ccempty">Loading…</div>
          : (() => { const rs = rowsOf(sel); return rs.length ? rs.map(card) : <div className="sub ccempty">No numbers yet. Use Add contact to add the first one.</div>; })()}
      </div>
      {ed && <ContactDialog init={ed} centre="" place={data?.contacts.find((x) => x.id === ed.id)?.place} types={ed.types}
        onDone={(ok) => { setEd(null); if (ok) saved(); }} />}
    </>
  );
}
