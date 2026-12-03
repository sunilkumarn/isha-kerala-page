"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isAdmin } from "@/lib/scheduling";
import { useMe } from "../../MeContext";

type Fee = { key: string; amount: number };
type CentreRow = { city_id: string; tier: number; cities: { name: string } | null };

const OVERRIDE_KEY = "IE|override";
const PROGRAM: Record<string, string> = { IE: "Inner Engineering", GP: "Guru Pooja", Hatha: "Hatha Yoga", Satsang: "Monthly Satsang" };

function describe(key: string) {
  const parts = key.split("|").slice(0, -1); // drop the tier
  const [p, ...rest] = parts;
  const name = PROGRAM[p] ?? p;
  if (p === "IE" && rest.length === 2) return `${name} · ${rest[0]} days · ${rest[1]}`;
  return [name, ...rest].join(" · ");
}

export default function FeesPage() {
  const me = useMe();
  const admin = isAdmin(me);
  const [tab, setTab] = useState<"T2" | "T3" | "override" | "tiers">("T2");
  const [fees, setFees] = useState<Fee[]>([]);
  const [edited, setEdited] = useState<Record<string, string>>({});
  const [centres, setCentres] = useState<CentreRow[]>([]);
  const [members, setMembers] = useState<string[]>([]);
  const [ovAmount, setOvAmount] = useState("");
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState(0);

  const load = useCallback(async () => {
    const [f, c, m] = await Promise.all([
      supabase.from("fees").select("key, amount").order("key"),
      supabase.from("centre_settings").select("city_id, tier, cities(name)"),
      supabase.from("centre_fees").select("city_id").eq("key", OVERRIDE_KEY),
    ]);
    const err = f.error ?? c.error ?? m.error;
    if (err) setMsg({ ok: false, text: err.message });
    const list = (f.data ?? []) as Fee[];
    setFees(list);
    setOvAmount(String(list.find((x) => x.key === OVERRIDE_KEY)?.amount ?? ""));
    setCentres(((c.data ?? []) as unknown as CentreRow[]).sort((a, b) => (a.cities?.name ?? "").localeCompare(b.cities?.name ?? "")));
    setMembers(((m.data ?? []) as { city_id: string }[]).map((x) => x.city_id));
    setEdited({});
  }, []);
  useEffect(() => { load(); }, [load]);

  const tierRows = useMemo(() => fees.filter((f) => f.key.endsWith(`|${tab}`)), [fees, tab]);
  const note = (ok: boolean, text: string) => setMsg({ ok, text });

  const saveTier = async () => {
    const rows = Object.entries(edited).map(([key, v]) => ({ key, amount: Number(v) })).filter((r) => Number.isFinite(r.amount) && r.amount >= 0);
    if (!rows.length) return note(false, "Nothing changed.");
    setBusy(true);
    const { error } = await supabase.from("fees").upsert(rows);
    setBusy(false);
    if (error) return note(false, error.message);
    note(true, `Saved ${rows.length} fee${rows.length > 1 ? "s" : ""}.`);
    load();
  };

  const saveOverride = async () => {
    const amt = Number(ovAmount);
    if (!Number.isFinite(amt) || amt < 0) return note(false, "Enter the reduced Inner Engineering fee.");
    setBusy(true);
    let error = (await supabase.from("fees").upsert({ key: OVERRIDE_KEY, amount: amt })).error;
    if (!error) error = (await supabase.from("centre_fees").delete().eq("key", OVERRIDE_KEY)).error;
    if (!error && members.length) error = (await supabase.from("centre_fees").insert(members.map((id) => ({ city_id: id, key: OVERRIDE_KEY, amount: amt })))).error;
    setBusy(false);
    if (error) return note(false, error.message);
    note(true, "Fee override saved.");
    load();
  };

  const setTier = async (cityId: string, tier: number) => {
    const { error } = await supabase.from("centre_settings").update({ tier }).eq("city_id", cityId);
    if (error) return note(false, error.message);
    setCentres((cs) => cs.map((c) => (c.city_id === cityId ? { ...c, tier } : c)));
  };

  const filteredCentres = centres.filter((c) => (c.cities?.name ?? "").toLowerCase().includes(q.toLowerCase()));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="tabs">
        <button className={tab === "T2" ? "on" : ""} onClick={() => setTab("T2")}>Tier 2</button>
        <button className={tab === "T3" ? "on" : ""} onClick={() => setTab("T3")}>Tier 3</button>
        <button className={tab === "override" ? "on" : ""} onClick={() => setTab("override")}>Fee override</button>
        <button className={tab === "tiers" ? "on" : ""} onClick={() => setTab("tiers")}>Centre tiers</button>
      </div>
      {!admin && <p className="info">Only the admin can change fees. You can view them here.</p>}
      {msg && <p className={msg.ok ? "ok-msg" : "err"}>{msg.text}</p>}

      {(tab === "T2" || tab === "T3") && (
        <div className="card">
          <p className="sub">{tab === "T2" ? "Tier 2: Thiruvananthapuram, Kozhikode and Ernakulam City." : "Tier 3: every other centre."} Amounts are in rupees. The fee is not shown on the public form.</p>
          <table className="lst">
            <thead><tr><th>Program</th><th>Fee (₹)</th></tr></thead>
            <tbody>
              {tierRows.map((f) => (
                <tr key={f.key}>
                  <td>{describe(f.key)}</td>
                  <td><input type="number" min={0} disabled={!admin} value={edited[f.key] ?? String(f.amount)} onChange={(e) => setEdited({ ...edited, [f.key]: e.target.value })} /></td>
                </tr>
              ))}
              {tierRows.length === 0 && <tr><td colSpan={2} className="sub">No fees found for this tier.</td></tr>}
            </tbody>
          </table>
          {admin && <div className="row"><button className="btn" disabled={busy} onClick={saveTier}>Save changes</button></div>}
        </div>
      )}

      {tab === "override" && (
        <div className="card">
          <h2>Fee override</h2>
          <p className="sub">One reduced Inner Engineering fee for the centres ticked below, whatever the variant. Other programs use the tier fee.</p>
          <label className="fld" style={{ maxWidth: 220 }}>Reduced Inner Engineering fee (₹)
            <input type="number" min={0} disabled={!admin} value={ovAmount} onChange={(e) => setOvAmount(e.target.value)} />
          </label>
          <input type="text" placeholder="Search centres" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 260 }} />
          <div className="grid2" style={{ maxHeight: 320, overflow: "auto" }}>
            {filteredCentres.map((c) => (
              <label key={c.city_id} className="hrow" style={{ alignItems: "center" }}>
                <input type="checkbox" disabled={!admin} checked={members.includes(c.city_id)}
                  onChange={(e) => setMembers(e.target.checked ? [...members, c.city_id] : members.filter((x) => x !== c.city_id))} />
                {c.cities?.name}
              </label>
            ))}
          </div>
          <p className="sub">{members.length} centre{members.length === 1 ? "" : "s"} selected.</p>
          {admin && <div className="row"><button className="btn" disabled={busy} onClick={saveOverride}>Save fee override</button></div>}
        </div>
      )}

      {tab === "tiers" && (
        <div className="card">
          <p className="sub">The tier decides which fee list a centre uses.</p>
          <input type="text" placeholder="Search centres" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} style={{ maxWidth: 260 }} />
          <table className="lst">
            <thead><tr><th>Centre</th><th>Tier</th></tr></thead>
            <tbody>
              {filteredCentres.slice(page * 15, page * 15 + 15).map((c) => (
                <tr key={c.city_id}>
                  <td>{c.cities?.name}</td>
                  <td>
                    <select disabled={!admin} value={c.tier} onChange={(e) => setTier(c.city_id, Number(e.target.value))}>
                      <option value={2}>Tier 2</option>
                      <option value={3}>Tier 3</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row">
            <button className="btn o" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
            <span className="sub">Page {page + 1} of {Math.max(1, Math.ceil(filteredCentres.length / 15))}</span>
            <button className="btn o" disabled={(page + 1) * 15 >= filteredCentres.length} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </div>
      )}
    </div>
  );
}
