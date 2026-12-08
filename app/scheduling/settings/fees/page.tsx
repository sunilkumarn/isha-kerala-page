"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isAdmin } from "@/lib/scheduling";
import { useMe } from "../../MeContext";
import { CardH, SetPage } from "../../SetPage";
import { invalidate } from "@/lib/refcache";

type Fee = { key: string; amount: number };
type Centre = { name: string; district: string | null; tier: number | null };
type Over = { scope: "district" | "centre"; name: string; key: string; amount: number };

const IE_KEYS = ["IE|4|English", "IE|4|Malayalam", "IE|7|English", "IE|7|Malayalam"];
const feeLabel = (k: string) => {
  const q = k.split("|");
  return q[0] === "IE" ? `Inner Engineering · ${q[1]} days · ${q[2]}` : q[0] === "GP" ? "Guru Pooja" : q[0] === "Hatha" ? `Hatha Yoga · ${q[1]}` : "Monthly Satsang (free)";
};
const rs = (n: number) => `Rs ${Number(n).toLocaleString("en-IN")}`;

export default function FeesPage() {
  const ed = isAdmin(useMe());
  const [fees, setFees] = useState<Record<string, number>>({});
  const [centres, setCentres] = useState<Centre[]>([]);
  const [over, setOver] = useState<Over[]>([]);
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<"2" | "3">("2");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const [ovAmt, setOvAmt] = useState<Record<string, string>>({});
  const [ovDs, setOvDs] = useState<string[]>([]);
  const [ovCs, setOvCs] = useState<string[]>([]);
  const [qd, setQd] = useState("");
  const [qc, setQc] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    invalidate("fee-ctx");   // these pages reload after every save, so the lists other pages keep in memory are refreshed too
    const [f, c, o] = await Promise.all([
      supabase.from("fees").select("key, amount"),
      supabase.from("centre_settings").select("tier, district, active, cities(name)"),
      supabase.from("fee_overrides").select("scope, name, key, amount"),
    ]);
    const err = f.error ?? c.error ?? o.error;
    if (err) setMsg(err.message);
    setFees(Object.fromEntries(((f.data ?? []) as Fee[]).map((x) => [x.key, Number(x.amount)])));
    setCentres(((c.data ?? []) as unknown as { tier: number | null; district: string | null; active: boolean; cities: { name: string } | null }[]).filter((x) => x.active && x.cities).map((x) => ({ name: x.cities!.name, district: x.district, tier: x.tier })));
    setOver((o.data ?? []) as Over[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  const bases = useMemo(() => {
    const seen = new Set<string>();
    Object.keys(fees).forEach((k) => { const m = k.match(/^(.*)\|T[23]$/); if (m) seen.add(m[1]); });
    const rest = Array.from(seen).filter((b) => !IE_KEYS.includes(b)).sort((a, b) => (a.startsWith("GP") ? -1 : b.startsWith("GP") ? 1 : a.localeCompare(b)));
    return [...IE_KEYS, ...rest];
  }, [fees]);

  const show = (b: string, t: string) => (fees[`${b}|T${t}`] ? rs(fees[`${b}|T${t}`]) : <span className="sub">Not set</span>);

  const openEdit = () => { setDraft(Object.fromEntries(Object.entries(fees).map(([k, v]) => [k, String(v)]))); setEditing(true); };
  const saveTier = async () => {
    const rows = Object.entries(draft).filter(([k, v]) => k.endsWith(`|T${tab}`) && v !== "" && Number(v) !== fees[k] && Number.isFinite(Number(v))).map(([key, v]) => ({ key, amount: Number(v) }));
    const clear = Object.entries(draft).filter(([k, v]) => k.endsWith(`|T${tab}`) && v === "" && fees[k] != null).map(([k]) => k);
    if (rows.length) { const { error } = await supabase.from("fees").upsert(rows); if (error) return setMsg(error.message); }
    if (clear.length) { const { error } = await supabase.from("fees").delete().in("key", clear); if (error) return setMsg(error.message); }
    setMsg(`Tier ${tab} fees saved.`);
    load();
  };

  const tierCentres = centres.filter((c) => String(c.tier) === tab);
  const feeIn = (b: string) => {
    const k = `${b}|T${tab}`;
    return (
      <div key={k}><label htmlFor={`tf_${k}`}>{feeLabel(b).replace("Inner Engineering · ", "IE · ")}</label>
        <input id={`tf_${k}`} inputMode="numeric" value={draft[k] ?? ""} onChange={(e) => setDraft({ ...draft, [k]: e.target.value.replace(/[^\d]/g, "") })} /></div>
    );
  };

  const openAdd = () => {
    setOvAmt(Object.fromEntries(IE_KEYS.map((k) => [k, String(over.find((o) => o.key === k)?.amount ?? "")])));
    setOvDs(Array.from(new Set(over.filter((o) => o.scope === "district").map((o) => o.name))));
    setOvCs(Array.from(new Set(over.filter((o) => o.scope === "centre").map((o) => o.name))));
    setAdding(true);
  };
  const saveOv = async () => {
    const rows: Over[] = [];
    IE_KEYS.forEach((k) => {
      const a = Number(ovAmt[k]);
      if (ovAmt[k] && Number.isFinite(a)) { ovDs.forEach((n) => rows.push({ scope: "district", name: n, key: k, amount: a })); ovCs.forEach((n) => rows.push({ scope: "centre", name: n, key: k, amount: a })); }
    });
    const del = await supabase.from("fee_overrides").delete().in("scope", ["district", "centre"]);
    if (del.error) return setMsg(del.error.message);
    if (rows.length) { const r = await supabase.from("fee_overrides").insert(rows); if (r.error) return setMsg(r.error.message); }
    setAdding(false);
    setMsg("Fee override saved.");
    load();
  };
  const removeOv = async (o: Over) => {
    if (!confirm(`Remove the override for ${o.name}?`)) return;
    const { error } = await supabase.from("fee_overrides").delete().eq("scope", o.scope).eq("name", o.name);
    if (error) setMsg(error.message); else load();
  };

  const districts = useMemo(() => Array.from(new Set(centres.map((c) => c.district).filter(Boolean) as string[])), [centres]);
  const names = useMemo(() => centres.map((c) => c.name), [centres]);
  const addChip = (t: "d" | "c") => {
    const q = (t === "d" ? qd : qc).replace(/\s+/g, " ").trim().toLowerCase();
    if (!q) return;
    const pool = t === "d" ? districts : names, sel = t === "d" ? ovDs : ovCs;
    let hit = pool.find((v) => v.toLowerCase() === q);
    const pre = pool.filter((v) => v.toLowerCase().startsWith(q));
    if (!hit && pre.length === 1) hit = pre[0];
    if (!hit) { setMsg(`No ${t === "d" ? "district" : "centre"} named "${q}". Pick one from the list.`); return; }
    if (!sel.includes(hit)) (t === "d" ? setOvDs : setOvCs)([...sel, hit]);
    (t === "d" ? setQd : setQc)("");
  };
  const chips = (t: "d" | "c") => {
    const sel = t === "d" ? ovDs : ovCs;
    const set = t === "d" ? setOvDs : setOvCs;
    return (
      <>
        <div className="ovadd">
          <input list={`ovl${t}`} autoComplete="off" placeholder={t === "d" ? "District name" : "Centre name"} aria-label={t === "d" ? "District name" : "Centre name"}
            value={t === "d" ? qd : qc} onChange={(e) => (t === "d" ? setQd : setQc)(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addChip(t); } }} />
          <datalist id={`ovl${t}`}>{(t === "d" ? districts : names).filter((v) => !sel.includes(v)).map((v) => <option key={v} value={v} />)}</datalist>
          <button className="o" onClick={() => addChip(t)}>Add</button>
        </div>
        <div className="chs">
          {sel.length ? sel.map((n, i) => <span key={n} className="cc tg">{n}<button type="button" aria-label={`Remove ${n}`} onClick={() => set(sel.filter((_, j) => j !== i))}>×</button></span>) : <span className="sub">None.</span>}
        </div>
      </>
    );
  };

  const ovRows = over.slice().sort((a, b) => a.scope.localeCompare(b.scope) || a.name.localeCompare(b.name) || a.key.localeCompare(b.key));

  return (
    <SetPage title="Fees" sub="Fee tiers by program, with overrides for a district or a centre.">
      {editing && (
        <div className="card">
          <div className="seg" role="tablist" style={{ margin: "0 0 14px" }}>
            {([["2", "Tier 2"], ["3", "Tier 3"]] as const).map(([k, l]) => <button key={k} role="tab" className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}
          </div>
          <h2>Tier {tab} fees (₹)</h2>
          <div className="sub">Applies to these {tierCentres.length} centres. Change a centre&apos;s tier on the Centres screen. Centres with a fee override (Overrides) use that for Inner Engineering instead. Leave blank if not decided.</div>
          <div className="chs">{tierCentres.length ? tierCentres.map((c) => <span key={c.name} className="cc">{c.name}</span>) : <span className="sub">No centres on this tier yet.</span>}</div>
          <h3 style={{ margin: "14px 0 6px", fontSize: 15 }}>Inner Engineering</h3>
          <div className="f">{IE_KEYS.map(feeIn)}</div>
          <h3 style={{ margin: "14px 0 6px", fontSize: 15 }}>Guru Pooja and Hatha Yoga</h3>
          <div className="f">{bases.filter((b) => !IE_KEYS.includes(b)).map(feeIn)}</div>
          <div className="sub" style={{ marginTop: 10 }}>Monthly Satsang is free.</div>
          <div className="acts"><button onClick={saveTier}>Save Tier {tab} fees</button><button className="o" onClick={() => setEditing(false)}>Close</button></div>
        </div>
      )}
      {msg && <div className="sub" role="status">{msg}</div>}
      <div className="card tw">
        <CardH title="Fees" act={ed && !editing ? <button onClick={openEdit}>Edit fees</button> : undefined} />
        <table className="stt">
          <thead><tr><th>Program</th><th>Tier 2</th><th>Tier 3</th><th>Set by</th></tr></thead>
          <tbody>
            {bases.map((b) => <tr key={b}><td data-l="Program">{feeLabel(b)}</td><td data-l="Tier 2">{show(b, "2")}</td><td data-l="Tier 3">{show(b, "3")}</td><td data-l="Set by">Admin</td></tr>)}
            <tr><td data-l="Program">Ashram Visit</td><td data-l="Tier 2">Set by the centre</td><td data-l="Tier 3">Set by the centre</td><td data-l="Set by">Centre</td></tr>
          </tbody>
        </table>
      </div>
      {adding && (
        <div className="card">
          <h2>Inner Engineering fee override</h2>
          <div className="sub">One override fee for the districts and centres chosen below. All other programs, and all other centres, use their tier fee. Leave an amount blank to use the tier fee for it.</div>
          <h3 style={{ margin: "14px 0 6px", fontSize: 15 }}>Override fee (₹)</h3>
          <div className="f">{IE_KEYS.map((k, i) => <div key={k}><label htmlFor={`ra${i}`}>{feeLabel(k).replace("Inner Engineering · ", "IE · ")}</label><input id={`ra${i}`} inputMode="numeric" value={ovAmt[k] ?? ""} onChange={(e) => setOvAmt({ ...ovAmt, [k]: e.target.value.replace(/[^\d]/g, "") })} /></div>)}</div>
          <h3 style={{ margin: "18px 0 6px", fontSize: 15 }}>Districts with fee override</h3>
          <div className="sub">Every centre in the district gets the override, including centres added later.</div>
          {chips("d")}
          <h3 style={{ margin: "18px 0 6px", fontSize: 15 }}>Centres with fee override</h3>
          <div className="sub">Only these centres get it, in any district.</div>
          {chips("c")}
          <div className="acts"><button onClick={saveOv}>Save fee override</button><button className="o" onClick={() => setAdding(false)}>Cancel</button></div>
        </div>
      )}
      <div className="card tw">
        <CardH title="Overrides" sub="A district or centre pays a different amount from the standard fee." act={ed && !adding ? <button className="o sm" onClick={openAdd}>Add override</button> : undefined} />
        <table className="stt">
          <thead><tr><th>Applies to</th><th>Program</th><th>Standard</th><th>Override</th><th /></tr></thead>
          <tbody>
            {ovRows.length === 0 && <tr><td colSpan={5} className="sub">No overrides.</td></tr>}
            {ovRows.map((o) => (
              <tr key={`${o.scope}${o.name}${o.key}`}>
                <td data-l="Applies to">{o.name} ({o.scope})</td><td data-l="Program">{feeLabel(o.key)}</td><td data-l="Standard">Tier fee</td><td data-l="Override">{rs(o.amount)}</td>
                <td style={{ textAlign: "right" }}>{ed && <button className="o sm" onClick={() => removeOv(o)}>Remove</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SetPage>
  );
}
