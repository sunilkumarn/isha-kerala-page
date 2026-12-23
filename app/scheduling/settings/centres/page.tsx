"use client";

import { DORDER } from "../../CityOptions";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isAdmin } from "@/lib/scheduling";
import { useMe } from "../../MeContext";
import { SetPage } from "../../SetPage";
import { Ic } from "../../Icons";
import { CallBtns, namesOf, persons } from "../../Contact";
import { invalidate } from "@/lib/refcache";

type Row = { city_id: string; tier: number | null; group_email: string | null; active: boolean; district: string | null; cities: { name: string; short_name?: string | null; name_ml?: string | null } | null };
type Person = { id: string; city_id: string; kind: string; name: string | null; phone: string | null };
type Over = { scope: string; name: string };
type Form = { id: string | null; name: string; district: string; email: string; coord: string; phone: string; med: string; medPh: string; pot: string; potPh: string; tier: string; short: string; short0: string; ml: string; ml0: string };

const KINDS: [string, string, string][] = [["coordinator", "coord", "phone"], ["meditators", "med", "medPh"], ["potential_meditators", "pot", "potPh"]];
const slugOf = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export default function CentresPage() {
  const ed = isAdmin(useMe());
  const [rows, setRows] = useState<Row[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [over, setOver] = useState<Over[]>([]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    invalidate("fee-ctx", "cities");   // these pages reload after every save, so the lists other pages keep in memory are refreshed too
    const [c, p, o] = await Promise.all([
      // The optional short name (SQL 172); before it exists, names only.
      supabase.from("centre_settings").select("city_id, tier, group_email, active, district, cities(name, short_name, name_ml)").then(async (x) => (x.error ? await supabase.from("centre_settings").select("city_id, tier, group_email, active, district, cities(name, short_name)") : x)).then(async (x) => (x.error ? await supabase.from("centre_settings").select("city_id, tier, group_email, active, district, cities(name)") : x)),
      supabase.from("centre_people").select("id, city_id, kind, name, phone").order("id"),
      supabase.from("fee_overrides").select("scope, name"),
    ]);
    const err = c.error ?? p.error ?? o.error;
    if (err) setMsg(err.message);
    setRows((c.data ?? []) as unknown as Row[]);
    setPeople((p.data ?? []) as Person[]);
    setOver((o.data ?? []) as Over[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  const ppl = (id: string, kind: string) => {
    const l = people.filter((x) => x.city_id === id && x.kind === kind);
    return { name: l.map((x) => x.name).filter(Boolean).join(" / "), phone: l.map((x) => x.phone).filter(Boolean).join(" / ") };
  };

  const groups = useMemo(() => {
    const s = q.toLowerCase();
    const g: Record<string, Row[]> = {};
    const order = DORDER.slice();
    rows.forEach((r) => {
      const co = ppl(r.city_id, "coordinator");
      if (s && !`${r.cities?.name} ${r.group_email ?? ""} ${co.name} ${r.district ?? ""}`.toLowerCase().includes(s)) return;
      const d = r.district || "Other";
      if (!order.includes(d)) order.push(d);
      (g[d] = g[d] || []).push(r);
    });
    Object.values(g).forEach((l) => l.sort((a, b) => (a.cities?.name ?? "").localeCompare(b.cities?.name ?? "")));
    return order.filter((d) => g[d]).map((d) => [d, g[d]] as const);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, people, q]);

  const reduced = (r: Row) => over.some((o) => (o.scope === "centre" && o.name === r.cities?.name) || (o.scope === "district" && o.name === r.district));

  const edit = (r: Row) => {
    const c = ppl(r.city_id, "coordinator"), m = ppl(r.city_id, "meditators"), p = ppl(r.city_id, "potential_meditators");
    setForm({ id: r.city_id, name: r.cities?.name ?? "", district: r.district ?? "", email: r.group_email ?? "", coord: c.name, phone: c.phone, med: m.name, medPh: m.phone, pot: p.name, potPh: p.phone, tier: r.tier ? String(r.tier) : "", ml: r.cities?.name_ml ?? "", ml0: r.cities?.name_ml ?? "", short: r.cities?.short_name ?? "", short0: r.cities?.short_name ?? "" });
    window.scrollTo(0, 0);
  };

  const save = async () => {
    if (!form || !form.name.trim()) return setMsg("Give the centre a name.");
    let id = form.id;
    if (!id) {
      const { data, error } = await supabase.from("cities").insert({ name: form.name.trim(), slug: slugOf(form.name), show_on_site: false }).select("id").single();
      if (error) return setMsg(error.message);
      id = (data as { id: string }).id;
      const ins = await supabase.from("centre_settings").insert({ city_id: id, tier: form.tier ? Number(form.tier) : 3, group_email: form.email || null, district: form.district || null });
      if (ins.error) return setMsg(ins.error.message);
    }
    // Short name: written only when it changed; empty means none (the full name is shown).
    // Name in Malayalam (SQL 177), for Malayalam announcement messages: written only when it changed.
    if (form.ml.trim() !== form.ml0.trim()) {
      const ml = await supabase.from("cities").update({ name_ml: form.ml.trim() || null }).eq("id", id);
      if (ml.error) return setMsg(ml.error.message);
    }
    if (form.short.trim() !== form.short0.trim()) {
      const sn = await supabase.from("cities").update({ short_name: form.short.trim() || null }).eq("id", id);
      if (sn.error) return setMsg(sn.error.message);
    }
    if (form.id) {
      const up = await supabase.from("centre_settings").update({ tier: form.tier ? Number(form.tier) : null, group_email: form.email || null, district: form.district || null }).eq("city_id", id);
      if (up.error) return setMsg(up.error.message);
    }
    for (const [kind, nk, pk] of KINDS) {
      const name = form[nk as keyof Form] as string, phone = form[pk as keyof Form] as string;
      const del = await supabase.from("centre_people").delete().eq("city_id", id).eq("kind", kind);
      if (del.error) return setMsg(del.error.message);
      const list = persons(name, phone).filter((x) => x.name || x.phones.length).map((x) => ({ city_id: id, kind, name: x.name || null, phone: x.phones.join(" / ") || null }));
      if (list.length) {
        const r = await supabase.from("centre_people").insert(list);
        if (r.error) return setMsg(r.error.message);
      }
    }
    setForm(null);
    setMsg(null);
    load();
  };

  const toggle = async (r: Row) => {
    const { error } = await supabase.from("centre_settings").update({ active: !r.active }).eq("city_id", r.city_id);
    if (error) setMsg(error.message); else load();
  };

  const field = (k: keyof Form, label: string, o?: { type?: string; max?: number; mode?: "tel" }) => (
    <div><label htmlFor={`c_${k}`}>{label}</label>
      <input id={`c_${k}`} type={o?.type ?? "text"} maxLength={o?.max} inputMode={o?.mode} value={form![k] ?? ""} onChange={(e) => setForm({ ...form!, [k]: e.target.value })} /></div>
  );

  const card = (r: Row) => {
    const isOpen = !!open[r.city_id];
    const co = ppl(r.city_id, "coordinator"), m = ppl(r.city_id, "meditators"), p = ppl(r.city_id, "potential_meditators");
    const plain = (lbl: string, name: string, ph: string) =>
      !name && !ph ? null : (
        <div className="ct3"><span className="lbl">{lbl}</span>
          <div className="pg">{persons(name, ph).map((x, i) => (
            <div className="pr" key={i}>{x.name && <b>{x.name}</b>}{x.phones.length > 0 && <span className="num">{x.phones.join(" · ")}</span>}</div>
          ))}</div></div>
      );
    return (
      <div key={r.city_id} className={`cn t${r.tier === 2 || r.tier === 3 ? r.tier : "0"}${r.active ? "" : " off"}${isOpen ? " open" : ""}`}>
        <button type="button" className="ch" aria-expanded={isOpen} onClick={() => setOpen({ ...open, [r.city_id]: !isOpen })}>
          <span className="nm"><b>{r.cities?.name}</b>
            {r.tier ? <span className="tg2">Tier {r.tier}</span> : <span className="tg2 mu">No tier</span>}
            {reduced(r) && <span className="tg2 rd">Fee override</span>}
            {!r.active && <span className="tg2 mu">Inactive</span>}
          </span>
          <span className="sb">{co.name ? <>Centre coordinator: <b>{namesOf(co.name)}</b></> : "No centre coordinator added"}</span>
          <span className="sb em2">{r.group_email || "No email"}</span>
          <Ic n="down" />
        </button>
        {isOpen && (
          <div className="cx">
            <div className="rw">
              {(co.name || co.phone) && (
                <div className="ct3"><span className="lbl">Centre coordinator</span>
                  <div className="pg">{persons(co.name, co.phone).map((x, i) => (
                    <div className="pr" key={i}>{x.name && <b>{x.name}</b>}{x.phones.length > 1 && <span className="num">{x.phones.join(" · ")}</span>}
                      {x.phones.length > 0 && <div className="cbt">{x.phones.map((n) => <CallBtns key={n} n={n} />)}</div>}</div>
                  ))}</div></div>
              )}
              {plain("Communication coordinator · Meditators", m.name, m.phone)}
              {plain("Communication coordinator · Potential meditators", p.name, p.phone)}
            </div>
            {ed && <div className="ca"><button className="o" onClick={() => edit(r)}>Edit</button><button className="o" onClick={() => toggle(r)}>{r.active ? "Deactivate" : "Activate"}</button></div>}
          </div>
        )}
      </div>
    );
  };

  return (
    <SetPage title="Centres" sub="Every centre in Kerala, with its district, coordinator and fee tier.">
      {form && (
        <div className="card">
          <h2>{form.id ? `Edit ${form.name}` : "Add a centre"}</h2>
          <div className="f">
            {form.id ? null : field("name", "Centre name")}
            {field("short", "Short name (optional, for the Ishanga Calendar)", { max: 24 })}
            {field("ml", "Name in Malayalam (for Malayalam messages)", { max: 60 })}
            <div><label htmlFor="c_district">District</label>
              <select id="c_district" value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })}>
                <option value="">Other</option>{DORDER.map((d) => <option key={d}>{d}</option>)}
              </select></div>
            {field("email", "Centre email (optional)", { type: "email" })}
            {field("coord", "Centre coordinator (two people: Name 1 / Name 2)", { max: 60 })}
            {field("phone", "Centre coordinator phone (same order, separated by /)", { max: 40, mode: "tel" })}
            {field("med", "Communication coordinator, meditators", { max: 60 })}
            {field("medPh", "Meditators coordinator phone", { max: 40, mode: "tel" })}
            {field("pot", "Communication coordinator, potential meditators", { max: 60 })}
            {field("potPh", "Potential meditators coordinator phone", { max: 40, mode: "tel" })}
            <div><label htmlFor="c_tier">Fee tier</label>
              <select id="c_tier" value={form.tier} onChange={(e) => setForm({ ...form, tier: e.target.value })}>
                <option value="">Not set</option><option>2</option><option>3</option>
              </select></div>
          </div>
          <div className="acts"><button onClick={save}>Save centre</button><button className="o" onClick={() => setForm(null)}>Cancel</button></div>
        </div>
      )}
      <div className="cq">
        <input id="cq" type="search" aria-label="Search centres" placeholder="Search centre, district, email or coordinator" value={q} onChange={(e) => setQ(e.target.value)} />
        {q ? <a className="lk" href="#" onClick={(e) => { e.preventDefault(); setQ(""); }}>Clear filters</a> : null}
        {ed && !form && <button onClick={() => setForm({ id: null, name: "", district: "", email: "", coord: "", phone: "", med: "", medPh: "", pot: "", potPh: "", tier: "3", short: "", short0: "", ml: "", ml0: "" })}>Add centre</button>}
      </div>
      {msg && <div className="sub" role="status">{msg}</div>}
      {groups.length === 0 ? <div className="card"><div className="sub">No centres match.</div></div> : groups.map(([d, list]) => (
        <div key={d} className="card dgc">
          <div className="dh">{d}<small>{list.length} {list.length === 1 ? "centre" : "centres"}</small></div>
          <div className="cg">{list.map(card)}</div>
        </div>
      ))}
    </SetPage>
  );
}
