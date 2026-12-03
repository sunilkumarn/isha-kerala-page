"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isAdmin } from "@/lib/scheduling";
import { useMe } from "../../MeContext";

type C = { city_id: string; tier: number; group_email: string | null; active: boolean; cities: { name: string } | null };
type Person = { id: string; city_id: string; kind: string; name: string | null; phone: string | null };
const KIND: Record<string, string> = { coordinator: "Centre coordinator", meditators: "Communication coordinator (meditators)", potential_meditators: "Communication coordinator (potential meditators)" };
const PAGE = 12;

export default function CentresPage() {
  const me = useMe();
  const admin = isAdmin(me);
  const [rows, setRows] = useState<C[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const [c, p] = await Promise.all([
      supabase.from("centre_settings").select("city_id, tier, group_email, active, cities(name)"),
      supabase.from("centre_people").select("id, city_id, kind, name, phone"),
    ]);
    const err = c.error ?? p.error;
    if (err) setMsg({ ok: false, text: err.message });
    setRows(((c.data ?? []) as unknown as C[]).sort((a, b) => (a.cities?.name ?? "").localeCompare(b.cities?.name ?? "")));
    setPeople((p.data ?? []) as Person[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  const patch = async (id: string, p: Partial<C>) => {
    setRows((rs) => rs.map((r) => (r.city_id === id ? { ...r, ...p } : r)));
    const { error } = await supabase.from("centre_settings").update(p).eq("city_id", id);
    if (error) { setMsg({ ok: false, text: error.message }); load(); }
  };
  const patchPerson = async (id: string, p: Partial<Person>) => {
    setPeople((ps) => ps.map((x) => (x.id === id ? { ...x, ...p } : x)));
    const { error } = await supabase.from("centre_people").update(p).eq("id", id);
    if (error) { setMsg({ ok: false, text: error.message }); load(); }
  };
  const addPerson = async (city_id: string, kind: string) => {
    const { error } = await supabase.from("centre_people").insert({ city_id, kind, name: "", phone: "" });
    if (error) setMsg({ ok: false, text: error.message }); else load();
  };
  const delPerson = async (id: string) => {
    const { error } = await supabase.from("centre_people").delete().eq("id", id);
    if (error) setMsg({ ok: false, text: error.message }); else load();
  };

  const list = rows.filter((r) => (r.cities?.name ?? "").toLowerCase().includes(q.toLowerCase()));
  const coord = (id: string) => people.filter((p) => p.city_id === id && p.kind === "coordinator").map((p) => p.name).filter(Boolean).join(" / ");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="bar">
        <div style={{ marginRight: "auto" }}>
          <h2 style={{ fontSize: 20, color: "var(--ink)" }}>Centres</h2>
          <p className="sub">Centre email, tier and the people the scheduling volunteers contact. Phone numbers are private to volunteers.</p>
        </div>
        <input type="text" placeholder="Search centres" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
      </div>
      {!admin && <p className="info">Only the admin can change centres.</p>}
      {msg && <p className={msg.ok ? "ok-msg" : "err"}>{msg.text}</p>}
      <div className="card">
        <div className="scroll-x">
          <table className="lst">
            <thead><tr><th>Centre</th><th>Tier</th><th>Email</th><th>Coordinator</th><th>In use</th><th /></tr></thead>
            <tbody>
              {list.slice(page * PAGE, page * PAGE + PAGE).flatMap((r) => {
                const out = [
                  <tr key={r.city_id}>
                    <td>{r.cities?.name}</td>
                    <td>Tier {r.tier}</td>
                    <td><input type="text" disabled={!admin} defaultValue={r.group_email ?? ""} style={{ width: 200 }} onBlur={(e) => e.target.value !== (r.group_email ?? "") && patch(r.city_id, { group_email: e.target.value || null })} /></td>
                    <td>{coord(r.city_id) || "—"}</td>
                    <td><input type="checkbox" disabled={!admin} checked={r.active} onChange={(e) => patch(r.city_id, { active: e.target.checked })} /></td>
                    <td><button className="btn o" style={{ minHeight: 34 }} onClick={() => setOpen(open === r.city_id ? null : r.city_id)}>{open === r.city_id ? "Close" : "People"}</button></td>
                  </tr>,
                ];
                if (open === r.city_id)
                  out.push(
                    <tr key={`${r.city_id}-p`}>
                      <td colSpan={6}>
                        {Object.entries(KIND).map(([k, label]) => (
                          <div key={k} style={{ marginBottom: 10 }}>
                            <strong style={{ fontSize: 13 }}>{label}</strong>
                            {people.filter((p) => p.city_id === r.city_id && p.kind === k).map((p) => (
                              <div className="row" key={p.id} style={{ margin: "6px 0" }}>
                                <input type="text" disabled={!admin} defaultValue={p.name ?? ""} placeholder="Name" onBlur={(e) => patchPerson(p.id, { name: e.target.value })} />
                                <input type="text" disabled={!admin} defaultValue={p.phone ?? ""} placeholder="Phone" onBlur={(e) => patchPerson(p.id, { phone: e.target.value })} />
                                {admin && <button className="btn danger" style={{ minHeight: 34 }} onClick={() => delPerson(p.id)}>Remove</button>}
                              </div>
                            ))}
                            {admin && <button className="btn o" style={{ minHeight: 34 }} onClick={() => addPerson(r.city_id, k)}>Add a person</button>}
                          </div>
                        ))}
                      </td>
                    </tr>
                  );
                return out;
              })}
            </tbody>
          </table>
        </div>
        <div className="row">
          <button className="btn o" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="sub">Page {page + 1} of {Math.max(1, Math.ceil(list.length / PAGE))}</span>
          <button className="btn o" disabled={(page + 1) * PAGE >= list.length} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      </div>
    </div>
  );
}
