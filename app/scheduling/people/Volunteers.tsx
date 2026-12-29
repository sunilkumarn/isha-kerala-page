"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

type V = { id: string; name: string; phone: string | null; active: boolean };
type Form = { id: string | null; name: string; phone: string; active: boolean };

/** The volunteers who can be put on a program whose label allows them (SQL 202): name and phone only, no login. Deactivated, never deleted. */
export default function Volunteers() {
  const [rows, setRows] = useState<V[] | null>(null);
  const [state, setState] = useState<"" | "missing">("");
  const [msg, setMsg] = useState("");
  const [f, setF] = useState<Form | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = await supabase.from("volunteers").select("id, name, phone, active").order("name");
    if (r.error) { setState("missing"); return; }
    setRows((r.data ?? []) as V[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!f?.name.trim()) return setMsg("Enter a name.");
    const phone = f.phone.replace(/\D/g, "").slice(-10);
    if (phone && phone.length < 10) return setMsg("The phone number needs 10 digits.");
    setBusy(true);
    const body = { name: f.name.trim(), phone: phone || null, active: f.active };
    const r = f.id ? await supabase.from("volunteers").update(body).eq("id", f.id) : await supabase.from("volunteers").insert(body);
    setBusy(false);
    if (r.error) return setMsg(r.error.message);
    setF(null); setMsg("Saved."); load();
  };

  if (state === "missing") return <div className="sub">Volunteers are not available yet.</div>;
  const s = q.trim().toLowerCase();
  const list = (rows ?? []).filter((v) => !s || `${v.name} ${v.phone ?? ""}`.toLowerCase().includes(s)).sort((a, b) => Number(b.active) - Number(a.active));
  return (
    <>
      <div className="sub" style={{ margin: "6px 0" }}>People other than Ishangas who can be added to a program. No login.</div>
      {msg && <div className="sub" role="status">{msg}</div>}
      {f ? (
        <div>
          <div className="f">
            <div><label htmlFor="v_n">Name</label><input id="v_n" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
            <div><label htmlFor="v_p">Phone</label><input id="v_p" inputMode="tel" maxLength={16} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
            <div><label htmlFor="v_a">Active</label><select id="v_a" value={f.active ? "Yes" : "No"} onChange={(e) => setF({ ...f, active: e.target.value === "Yes" })}><option>Yes</option><option>No</option></select></div>
          </div>
          <div className="acts" style={{ marginTop: 10 }}><button type="button" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save volunteer"}</button><button type="button" className="o" onClick={() => { setF(null); setMsg(""); }}>Cancel</button></div>
        </div>
      ) : (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, margin: "6px 0 10px" }}>
            <input type="search" aria-label="Search volunteers" placeholder="Search name or phone" style={{ flex: 1, minWidth: 180 }} value={q} onChange={(e) => setQ(e.target.value)} />
            <button type="button" onClick={() => { setMsg(""); setF({ id: null, name: "", phone: "", active: true }); }}>Add volunteer</button>
          </div>
          <div className="pgd">
            {rows && !list.length && <div className="sub">{rows.length ? "No one found." : "No volunteers yet."}</div>}
            {list.map((v) => (
              <div key={v.id} className={`pc${v.active ? "" : " off"}`}>
                <div className="pb"><b>{v.name}</b><div className="sub">{[v.phone ?? "No number", v.active ? "" : "inactive"].filter(Boolean).join(" · ")}</div></div>
                <button type="button" className="o sm" onClick={() => { setMsg(""); setF({ id: v.id, name: v.name, phone: v.phone ?? "", active: v.active }); }}>Edit</button>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
