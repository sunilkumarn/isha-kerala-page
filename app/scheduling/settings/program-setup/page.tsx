"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isAdmin } from "@/lib/scheduling";
import { useMe } from "../../MeContext";

type P = { name: string; active: boolean; conducted_by: string | null; fee: string | null; assignment: string | null; capabilities: string[]; internal_portal: boolean; note: string | null };
const CAPS = ["IE", "Satsang", "Guru Pooja", "Hatha teacher"];
const SECTIONS: [string, string, string][] = [
  ["Ashram", "Registration by Ashram", "Web update ticks Accounts, Registration and Events for paid programs, and Registration and Events for free programs. Only the Internal portal is chosen here."],
  ["Centre", "Registration by Centre", "Registered by the centre itself. Only the Internal portal is chosen here."],
  ["Per request", "Registration decided per request", "The scheduling volunteer decides for each request."],
];
const has = (a: string[], v: string) => a.some((x) => x.toLowerCase() === v.toLowerCase());

export default function ProgramSetupPage() {
  const me = useMe();
  const admin = isAdmin(me);
  const [rows, setRows] = useState<P[]>([]);
  const [orig, setOrig] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("program_setup").select("name, active, conducted_by, fee, assignment, capabilities, internal_portal, note").order("name");
    if (error) setMsg({ ok: false, text: error.message });
    const list = (data ?? []) as P[];
    setRows(list);
    setOrig(Object.fromEntries(list.map((r) => [r.name, JSON.stringify(r)])));
  }, []);
  useEffect(() => { load(); }, [load]);

  const set = (name: string, p: Partial<P>) => setRows((rs) => rs.map((r) => (r.name === name ? { ...r, ...p } : r)));
  const changed = rows.filter((r) => orig[r.name] !== JSON.stringify(r));

  const save = async () => {
    setBusy(true);
    let err: string | null = null;
    for (const r of changed) {
      const { error } = await supabase.from("program_setup").update({
        active: r.active, conducted_by: r.conducted_by, assignment: r.assignment, capabilities: r.capabilities, internal_portal: r.internal_portal,
      }).eq("name", r.name);
      if (error) { err = error.message; break; }
    }
    setBusy(false);
    if (err) return setMsg({ ok: false, text: err });
    setMsg({ ok: true, text: `Saved ${changed.length} program${changed.length > 1 ? "s" : ""}.` });
    load();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="bar">
        <div style={{ marginRight: "auto" }}>
          <h2 style={{ fontSize: 20, color: "var(--ink)" }}>Program setup</h2>
          <p className="sub">How each program is handled: who registers people, paid or free, who can be assigned, and where it is web updated.</p>
        </div>
        {admin && <button className="btn" disabled={busy || changed.length === 0} onClick={save}>Save changes</button>}
      </div>
      <p className="info">
        Assignment says whether a person is needed. None means nobody is assigned and the Ishanga picker is not shown. Can be assigned to: a person qualifies with any one ticked
        capability; none ticked means anyone. Paid or free is fixed for each program. Change Registration portal to move a program between sections.
        {!admin && " Only the admin can change this page."}
      </p>
      {msg && <p className={msg.ok ? "ok-msg" : "err"}>{msg.text}</p>}

      {SECTIONS.map(([key, title, hint]) => {
        const list = rows.filter((r) => (r.conducted_by ?? "Per request") === key);
        if (!list.length) return null;
        return (
          <div className="card" key={key}>
            <h2>{title}</h2>
            <p className="sub">{hint}</p>
            <div className="scroll-x">
              <table className="lst" style={{ minWidth: 820 }}>
                <thead>
                  <tr><th>Program</th><th>Show in request form</th><th>Registration portal</th><th>Paid or free</th><th>Assignment</th><th>Can be assigned to (any one)</th><th>Internal portal</th><th>Web update</th></tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.name}>
                      <td><strong>{r.name}</strong>{r.note && <div className="sub">{r.note}</div>}</td>
                      <td><input type="checkbox" disabled={!admin} checked={r.active} onChange={(e) => set(r.name, { active: e.target.checked })} /></td>
                      <td>
                        <select disabled={!admin} value={r.conducted_by ?? "Per request"} onChange={(e) => set(r.name, { conducted_by: e.target.value })}>
                          <option>Ashram</option><option>Centre</option><option>Per request</option>
                        </select>
                      </td>
                      <td><select disabled value={r.fee ?? ""}><option>{r.fee ?? "—"}</option></select></td>
                      <td>
                        <select disabled={!admin} value={r.assignment ?? "Optional"} onChange={(e) => set(r.name, { assignment: e.target.value })}>
                          <option>Required</option><option>Optional</option><option>None</option>
                        </select>
                      </td>
                      <td>
                        {CAPS.map((c) => (
                          <button key={c} type="button" disabled={!admin} className={`cap ${has(r.capabilities, c) ? "on" : ""}`}
                            onClick={() => set(r.name, { capabilities: has(r.capabilities, c) ? r.capabilities.filter((x) => x.toLowerCase() !== c.toLowerCase()) : [...r.capabilities, c] })}>
                            {c}
                          </button>
                        ))}
                      </td>
                      <td><input type="checkbox" disabled={!admin} checked={r.internal_portal} onChange={(e) => set(r.name, { internal_portal: e.target.checked })} /></td>
                      <td>{r.conducted_by === "Ashram" || r.internal_portal ? "Yes" : "No"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}
