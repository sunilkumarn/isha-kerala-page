"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Pager, { usePageSize } from "../../Pager";
import { supabase } from "@/lib/supabase";
import { CONTACT_COLS, CONTACT_DEFAULT, contactCells, contactRowOf, isStaff, type ContactRow } from "@/lib/scheduling";
import { useContactGroups } from "../../contactGroups";
import ContactDialog, { contactEdit, type ContactEdit } from "../../ContactDialog";
import { useMe } from "../../MeContext";
import { SetPage } from "../../SetPage";
import { Ic } from "../../Icons";
import { DORDER } from "../../CityOptions";

type Contact = ContactRow;
type City = { id: string; name: string; district: string };
type Edit = ContactEdit;
const DEFAULT = CONTACT_DEFAULT;

/** Public contact numbers by centre and contact row (the rows come from Settings > Program setup). The website shows the number on a request; these are used to pre-fill requests, and when a request has none. */
export default function ContactsPage() {
  const me = useMe();
  const staff = isStaff(me);
  const TYPES = [...(useContactGroups() ?? []), DEFAULT];
  const [cities, setCities] = useState<City[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [uses, setUses] = useState<Record<string, number>>({});
  const [q, setQ] = useState("");
  const [dist, setDist] = useState("");
  const [types, setTypes] = useState<string[]>([]);
  const [view, setView] = useState<"all" | "has" | "missing">("all");
  const [pg, setPg] = useState(0);
  const [size, setSize] = usePageSize();
  const [msg, setMsg] = useState<string | null>(null);
  const [ed, setEd] = useState<Edit | null>(null);
  const [other, setOther] = useState(false);

  const load = useCallback(async () => {
    const [c, s, k, u] = await Promise.all([
      supabase.from("cities").select("id, name").order("name").limit(1000),
      supabase.from("centre_settings").select("city_id, district").limit(1000),
      supabase.from("contacts").select(CONTACT_COLS).limit(3000),
      supabase.from("sessions").select("contact_id").not("contact_id", "is", null).limit(5000),
    ]);
    const err = c.error ?? k.error;
    if (err) setMsg(err.message);
    const dm: Record<string, string> = {};
    for (const x of (s.data ?? []) as { city_id: string; district: string | null }[]) dm[x.city_id] = x.district ?? "";
    const known = (s.data ?? []).length > 0;
    const mine = staff ? null : new Set(me?.centre_ids ?? []);
    setCities(((c.data ?? []) as { id: string; name: string }[]).filter((x) => (!known || x.id in dm) && (!mine || mine.has(x.id))).map((x) => ({ ...x, district: dm[x.id] || "Other" })));
    setContacts((k.data ?? []) as Contact[]);
    const n: Record<string, number> = {};
    for (const x of (u.data ?? []) as { contact_id: string }[]) n[x.contact_id] = (n[x.contact_id] ?? 0) + 1;
    setUses(n);
  }, [staff, me?.centre_ids]);
  useEffect(() => { load(); }, [load]);

  // One contact per centre and type. When a centre has two for the same type, the one in use on most listings wins and the other is listed as unused.
  const { cell, unused, placed } = useMemo(() => contactCells(contacts, uses), [contacts, uses]);

  const cols = types.length ? TYPES.filter((k) => types.includes(k)) : TYPES;
  const districts = useMemo(() => DORDER.concat(["Other"]).filter((d) => cities.some((c) => c.district === d)), [cities]);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return cities.filter((c) => {
      if (t && !c.name.toLowerCase().includes(t)) return false;
      if (dist && c.district !== dist) return false;
      const have = cols.filter((k) => cell[`${c.id}|${k}`]).length;
      if (view === "has") return have > 0;
      if (view === "missing") return types.length ? have < cols.length : have === 0;
      return true;
    });
  }, [cities, q, dist, view, cols, cell, types.length]);
  const cur = Math.min(pg, Math.max(0, Math.ceil(rows.length / size) - 1));
  const shown = rows.slice(cur * size, cur * size + size);
  const mapped = Object.keys(cell).length;
  const filtered = !!(q || dist || types.length || view !== "all");
  const cityName = (id: string) => cities.find((c) => c.id === id)?.name ?? "";
  const unusedHere = unused.filter((c) => cities.some((x) => x.id === c.city_id));

  function reset() { setQ(""); setDist(""); setTypes([]); setView("all"); setPg(0); }
  function open(cid: string, type: string, c?: Contact) {
    setMsg(null);
    setEd(contactEdit(cid, type, c));
  }

  return (
    <SetPage title="Contacts" sub="Phone numbers by centre and program type. New requests start with the number for their centre and program, and the website falls back to it when a request has no inquiry number.">
      <div className="slx-stats">
        <div><b>{mapped}</b><span>numbers set</span></div>
        <div><b>{cities.length}</b><span>centres</span></div>
        <div><b>{unusedHere.length}</b><span>contacts not used</span></div>
      </div>

      <div className="card slx-bar">
        <div className="slx-row">
          <div className="slx-find"><Ic n="search" /><input aria-label="Search centre" placeholder="Search centre" value={q} onChange={(e) => { setQ(e.target.value); setPg(0); }} /></div>
          <select aria-label="District" value={dist} onChange={(e) => { setDist(e.target.value); setPg(0); }}>
            <option value="">All districts</option>
            {districts.map((d) => <option key={d}>{d}</option>)}
          </select>
          <div className="seg" role="group" aria-label="Show">
            {([["all", "All"], ["has", "Has numbers"], ["missing", "Missing"]] as const).map(([v, l]) => (
              <button key={v} className={view === v ? "on" : ""} onClick={() => { setView(v); setPg(0); }}>{l}</button>
            ))}
          </div>
        </div>
        <div className="slx-chips" role="group" aria-label="Program types">
          {TYPES.map((k) => {
            const on = types.includes(k);
            return <button key={k} className={`fch${on ? " on" : ""}`} aria-pressed={on} onClick={() => { setTypes(on ? types.filter((x) => x !== k) : [...types, k]); setPg(0); }}>{k}</button>;
          })}
          {filtered && <button className="o sm" onClick={reset}>Clear filters</button>}
        </div>
      </div>

      {msg && !ed && <div className="card" role="alert"><div className="sub" style={{ color: "#B3261E", fontWeight: 600 }}>{msg}</div></div>}

      <Pager total={rows.length} page={cur} size={size} onPage={setPg} onSize={setSize} label="centres" />

      <div className="slx-grid">
        {shown.map((c) => {
          const have = cols.filter((k) => cell[`${c.id}|${k}`]);
          const empty = cols.filter((k) => !cell[`${c.id}|${k}`]);
          return (
            <section className="slx-card" key={c.id} aria-label={c.name}>
              <header><h3>{c.name}</h3><small>{c.district}</small></header>
              {have.length === 0 && <div className="sub">No numbers yet.</div>}
              {have.map((k) => (
                <div className="slx-prog" key={k}>
                  <span className="slx-pn">{k}</span>
                  <div className="slx-links">
                    <button className="slx-pill" onClick={() => open(c.id, k, cell[`${c.id}|${k}`])} title={cell[`${c.id}|${k}`].name}>
                      <span>{cell[`${c.id}|${k}`].phone}</span>
                    </button>
                  </div>
                </div>
              ))}
              {(placed[c.id] ?? []).length > 0 && (
                <div className="slx-prog">
                  <span className="slx-pn">Places</span>
                  <div className="slx-links">
                    {placed[c.id].map((p) => (
                      <button key={p.id} className="slx-pill" onClick={() => open(c.id, contactRowOf(p) ?? DEFAULT, p)} title={p.name}>
                        <span>{p.place}: {contactRowOf(p) ?? "Contact"} {p.phone}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {empty.length > 0 && (
                <div className="slx-miss">
                  <span className="slx-pn">{types.length ? "Missing" : "Add"}</span>
                  <div className="slx-links">
                    {empty.map((k) => <button key={k} className="slx-ghost" onClick={() => open(c.id, k)}>+ {k}</button>)}
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>

      {unusedHere.length > 0 && (
        <div className="card">
          <button className="o sm" onClick={() => setOther(!other)} aria-expanded={other}>{other ? "Hide" : "Show"} contacts not used here ({unusedHere.length})</button>
          {other && (
            <>
              <div className="sub" style={{ margin: "8px 0" }}>These existing contacts do not read as a centre and program type, or a centre already has another contact for the same type. They stay on old website listings and are not offered on new requests.</div>
              {unusedHere.map((c) => <div className="sub" key={c.id}>{cityName(c.city_id)}: {c.name}, {c.phone}</div>)}
            </>
          )}
        </div>
      )}

      {ed && <ContactDialog init={ed} centre={cityName(ed.cid)} place={contacts.find((x) => x.id === ed.id)?.place} onDone={(saved) => { setEd(null); if (saved) void load(); }} />}
    </SetPage>
  );
}
