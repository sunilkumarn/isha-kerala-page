"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isAdmin } from "@/lib/scheduling";
import { useMe } from "../MeContext";

type T = { id: string; name: string; email: string | null; capabilities: string[]; full_time: boolean; tags: string[]; active: boolean };
type U = { email: string; full_name: string | null; roles: string[]; active: boolean };
const CAPS = ["IE", "Satsang", "Guru Pooja", "Hatha teacher"];
const ROLES: [string, string][] = [
  ["scheduling", "Program Scheduling"],
  ["hatha_scheduling", "Hatha Scheduling"],
  ["web_update", "Web update"],
  ["communication", "Communication"],
  ["admin", "Admin"],
];
const has = (arr: string[], v: string) => arr.some((x) => x.toLowerCase() === v.toLowerCase());
const PAGE = 12;

export default function PeoplePage() {
  const me = useMe();
  const admin = isAdmin(me);
  const [tab, setTab] = useState<"ishangas" | "volunteers">("ishangas");
  const [rows, setRows] = useState<T[]>([]);
  const [users, setUsers] = useState<U[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [page, setPage] = useState(0);

  const load = useCallback(async () => {
    const [t, u] = await Promise.all([
      supabase.from("teachers").select("id, name, email, capabilities, full_time, tags, active").order("name"),
      supabase.from("app_users").select("email, full_name, roles, active").order("email"),
    ]);
    const err = t.error ?? u.error;
    if (err) setMsg({ ok: false, text: err.message });
    setRows((t.data ?? []) as T[]);
    setUsers((u.data ?? []) as U[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!admin) return <div className="card"><h2>Not available</h2><p className="sub">People are managed by the admin.</p></div>;

  const patch = async (id: string, p: Partial<T>) => {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));
    const { error } = await supabase.from("teachers").update(p).eq("id", id);
    if (error) { setMsg({ ok: false, text: error.message }); load(); }
  };
  const patchUser = async (em: string, p: Partial<U>) => {
    setUsers((us) => us.map((r) => (r.email === em ? { ...r, ...p } : r)));
    const { error } = await supabase.from("app_users").update(p).eq("email", em);
    if (error) { setMsg({ ok: false, text: error.message }); load(); }
  };
  const addTeacher = async () => {
    if (!name.trim()) return;
    const { error } = await supabase.from("teachers").insert({ name: name.trim(), capabilities: [], tags: [] });
    if (error) return setMsg({ ok: false, text: error.message });
    setName(""); setMsg({ ok: true, text: "Added." }); load();
  };
  const addUser = async () => {
    if (!email.trim()) return;
    const { error } = await supabase.from("app_users").insert({ email: email.trim().toLowerCase(), roles: ["scheduling"], centre_ids: [], active: true });
    if (error) return setMsg({ ok: false, text: error.message });
    setEmail(""); setMsg({ ok: true, text: "Added with Program Scheduling. Create the same email under Authentication → Users so they can sign in." }); load();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <h1>People</h1>
      <div className="tabs">
        <button className={tab === "ishangas" ? "on" : ""} onClick={() => { setTab("ishangas"); setPage(0); }}>Ishangas and teachers</button>
        <button className={tab === "volunteers" ? "on" : ""} onClick={() => { setTab("volunteers"); setPage(0); }}>Volunteers who sign in</button>
      </div>
      {msg && <p className={msg.ok ? "ok-msg" : "err"}>{msg.text}</p>}

      {tab === "ishangas" && (
        <>
          <div className="card">
            <p className="sub">Ishangas and Hatha teachers are one list, told apart by what they can take. Full time and 90 day are labels only: they never stop anyone being assigned.</p>
            <table className="lst">
              <thead><tr><th>Name</th><th>Can take</th><th>Full time</th><th>90 day</th><th>Active</th></tr></thead>
              <tbody>
                {rows.slice(page * PAGE, page * PAGE + PAGE).map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td>
                      <div className="row" style={{ gap: 10 }}>
                        {CAPS.map((c) => (
                          <label key={c} className="hrow" style={{ alignItems: "center", gap: 6 }}>
                            <input type="checkbox" checked={has(r.capabilities, c)}
                              onChange={(e) => patch(r.id, { capabilities: e.target.checked ? [...r.capabilities, c] : r.capabilities.filter((x) => x.toLowerCase() !== c.toLowerCase()) })} />
                            {c}
                          </label>
                        ))}
                      </div>
                    </td>
                    <td><input type="checkbox" checked={r.full_time} onChange={(e) => patch(r.id, { full_time: e.target.checked })} /></td>
                    <td><input type="checkbox" checked={r.tags.includes("90 day")}
                      onChange={(e) => patch(r.id, { tags: e.target.checked ? [...r.tags, "90 day"] : r.tags.filter((x) => x !== "90 day") })} /></td>
                    <td><input type="checkbox" checked={r.active} onChange={(e) => patch(r.id, { active: e.target.checked })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager page={page} setPage={setPage} total={rows.length} />
          </div>
          <div className="card">
            <h2>Add an Ishanga or teacher</h2>
            <div className="row">
              <input type="text" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
              <button className="btn" onClick={addTeacher}>Add</button>
            </div>
          </div>
        </>
      )}

      {tab === "volunteers" && (
        <>
          <div className="card">
            <p className="sub">Volunteers who sign in to this app and what they can do. Centre coordinators do not sign in for now.</p>
            <table className="lst">
              <thead><tr><th>Volunteer</th><th>Can do</th><th>Active</th></tr></thead>
              <tbody>
                {users.slice(page * PAGE, page * PAGE + PAGE).map((u) => (
                  <tr key={u.email}>
                    <td>{u.full_name ?? ""}<div className="sub">{u.email}</div></td>
                    <td>
                      <div className="row" style={{ gap: 10 }}>
                        {ROLES.map(([k, l]) => (
                          <label key={k} className="hrow" style={{ alignItems: "center", gap: 6 }}>
                            <input type="checkbox" checked={u.roles.includes(k)} disabled={u.email === me?.email && k === "admin"}
                              onChange={(e) => patchUser(u.email, { roles: e.target.checked ? [...u.roles, k] : u.roles.filter((x) => x !== k) })} />
                            {l}
                          </label>
                        ))}
                      </div>
                    </td>
                    <td><input type="checkbox" checked={u.active} disabled={u.email === me?.email} onChange={(e) => patchUser(u.email, { active: e.target.checked })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager page={page} setPage={setPage} total={users.length} />
          </div>
          <div className="card">
            <h2>Add a volunteer</h2>
            <div className="row">
              <input type="text" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <button className="btn" onClick={addUser}>Add</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Pager({ page, setPage, total }: { page: number; setPage: (n: number) => void; total: number }) {
  return (
    <div className="row">
      <button className="btn o" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
      <span className="sub">Page {page + 1} of {Math.max(1, Math.ceil(total / PAGE))}</span>
      <button className="btn o" disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)}>Next</button>
    </div>
  );
}
