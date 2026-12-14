"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Pager, { usePageSize } from "../../Pager";
import { supabase } from "@/lib/supabase";
import { CONTACT_TYPES, contactTypeOf, isStaff, splitPhones } from "@/lib/scheduling";
import { useMe } from "../../MeContext";
import { SetPage } from "../../SetPage";
import { Ic } from "../../Icons";
import { DORDER } from "../../CityOptions";

type Contact = { id: string; name: string; phone: string | null; city_id: string; is_center_specific: boolean | null; place: string | null };
type City = { id: string; name: string; district: string };
type Edit = { cid: string; type: string; id: string | null; p1: string; p2: string };
const DEFAULT = "Centre default";
const TYPES = [...CONTACT_TYPES, DEFAULT] as string[];

/** Public contact numbers by centre and program type. The website shows the number on a request; these are used to pre-fill requests, and when a request has none. */
export default function ContactsPage() {
  const me = useMe();
  const staff = isStaff(me);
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
      supabase.from("contacts").select("id, name, phone, city_id, is_center_specific, place").limit(3000),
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
  useEffect(() => {
    if (!ed) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setEd(null); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [ed]);

  // One contact per centre and type. When a centre has two for the same type, the one in use on most listings wins and the other is listed as unused.
  const { cell, unused, placed } = useMemo(() => {
    const cell: Record<string, Contact> = {};
    const unused: Contact[] = [];
    const placed: Record<string, Contact[]> = {};
    const sorted = [...contacts].sort((a, b) => (uses[b.id] ?? 0) - (uses[a.id] ?? 0) || a.name.localeCompare(b.name));
    for (const c of sorted) {
      if (c.place) { (placed[c.city_id] ??= []).push(c); continue; }
      const t = contactTypeOf(c.name) ?? (c.is_center_specific ? DEFAULT : null);
      if (!t) { unused.push(c); continue; }
      const key = `${c.city_id}|${t}`;
      if (cell[key]) unused.push(c); else cell[key] = c;
    }
    for (const k of Object.keys(placed)) placed[k].sort((a, b) => (a.place ?? "").localeCompare(b.place ?? "") || a.name.localeCompare(b.name));
    return { cell, unused, placed };
  }, [contacts, uses]);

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
    const [a = "", b = ""] = splitPhones(c?.phone);
    setEd({ cid, type, id: c?.id ?? null, p1: a || (c?.phone ?? "").trim(), p2: b });
  }
  async function save() {
    if (!ed) return;
    const p1 = ed.p1.trim(), p2 = ed.p2.trim();
    if (p1.replace(/\D/g, "").length < 10) return setMsg("Enter the first phone number, with at least 10 digits.");
    if (p2 && p2.replace(/\D/g, "").length < 10) return setMsg("The second number needs at least 10 digits, or leave it empty.");
    setMsg(null);
    const { error } = await supabase.rpc("save_type_contact", { p_city: ed.cid, p_type: ed.type, p_id: ed.id, p_phone: p2 ? `${p1} & ${p2}` : p1 });
    if (error) return setMsg(error.message);
    setEd(null);
    await load();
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
                      <button key={p.id} className="slx-pill" onClick={() => open(c.id, contactTypeOf(p.name) ?? DEFAULT, p)} title={p.name}>
                        <span>{p.place}: {contactTypeOf(p.name) ?? "Contact"} {p.phone}</span>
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

      {ed && (
        <div className="slx-ov" role="dialog" aria-modal="true" aria-label="Contact" onClick={() => setEd(null)}>
          <div className="slx-dg" onClick={(e) => e.stopPropagation()}>
            <h2>{cityName(ed.cid)}</h2>
            <div className="sub">{ed.type}{(() => { const pc = contacts.find((x) => x.id === ed.id)?.place; return pc ? ` · ${pc}` : ""; })()}{ed.id ? "" : " · new number"}</div>
            <label htmlFor="ct_1">Phone 1</label>
            <input id="ct_1" autoFocus inputMode="tel" value={ed.p1} onChange={(e) => setEd({ ...ed, p1: e.target.value })} />
            <label htmlFor="ct_2">Phone 2 (optional)</label>
            <input id="ct_2" inputMode="tel" value={ed.p2} onChange={(e) => setEd({ ...ed, p2: e.target.value })} />
            {msg && <div className="sub" role="alert" style={{ color: "#B3261E", fontWeight: 600 }}>{msg}</div>}
            <div className="acts">
              <button disabled={!ed.p1.trim()} onClick={save}>Save</button>
              <button className="o" onClick={() => setEd(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </SetPage>
  );
}
