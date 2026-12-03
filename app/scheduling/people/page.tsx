"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isAdmin } from "@/lib/scheduling";
import { useMe } from "../MeContext";
import { CardH } from "../SetPage";

type U = { email: string; full_name: string | null; roles: string[]; active: boolean };
type T = { id: string; name: string; capabilities: string[]; full_time: boolean; tags: string[]; active: boolean };

const PERMS: [string, string][] = [["scheduling", "Program Scheduling"], ["hatha_scheduling", "Hatha Scheduling"], ["web_update", "Web update"], ["communication", "Communication"], ["creative_coordinator", "Creative coordinator"], ["creative_volunteer", "Creative volunteer"], ["admin", "Admin"]];
const CAPS = ["IE", "Satsang", "Guru Pooja", "SPS", "Hatha teacher"];
const has = (a: string[], v: string) => a.some((x) => x.toLowerCase() === v.toLowerCase());
const initials = (n: string) => { const a = (n || "?").trim().split(/\s+/); return (a[0][0] + (a.length > 1 ? a[a.length - 1][0] : "")).toUpperCase(); };

type UF = { orig: string | null; email: string; name: string; active: boolean; roles: string[] };
type TF = { id: string | null; name: string; active: boolean; full: boolean; d90: boolean; caps: string[] };

export default function PeoplePage() {
  const me = useMe();
  const [users, setUsers] = useState<U[]>([]);
  const [ish, setIsh] = useState<T[]>([]);
  const [q, setQ] = useState("");
  const [uf, setUf] = useState<UF | null>(null);
  const [tf, setTf] = useState<TF | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [u, t] = await Promise.all([
      supabase.from("app_users").select("email, full_name, roles, active").order("email"),
      supabase.from("teachers").select("id, name, capabilities, full_time, tags, active").order("name"),
    ]);
    const err = u.error ?? t.error;
    if (err) setMsg(err.message);
    setUsers(((u.data ?? []) as U[]).filter((x) => !(x.roles ?? []).includes("requester") || x.roles.length > 1));
    setIsh((t.data ?? []) as T[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!isAdmin(me)) return <div className="card"><h2>Not available</h2><div className="sub">People are managed by the admin.</div></div>;

  const s = q.toLowerCase();
  const team = users.filter((x) => !s || `${x.full_name ?? ""} ${x.email}`.toLowerCase().includes(s));
  const ishs = ish.filter((x) => !s || x.name.toLowerCase().includes(s));

  const saveUser = async () => {
    if (!uf || !uf.email.trim()) return setMsg("Enter the Google email.");
    const body = { email: uf.email.trim().toLowerCase(), full_name: uf.name.trim() || null, active: uf.active, roles: uf.roles, centre_ids: [] as string[] };
    const res = uf.orig ? await supabase.from("app_users").update({ full_name: body.full_name, active: body.active, roles: body.roles }).eq("email", uf.orig) : await supabase.from("app_users").insert(body);
    if (res.error) return setMsg(res.error.message);
    setUf(null); setMsg(uf.orig ? null : "Added. Create the same email under Authentication → Users so they can sign in."); load();
  };
  const saveIsh = async () => {
    if (!tf || !tf.name.trim()) return setMsg("Enter a name.");
    const body = { name: tf.name.trim(), active: tf.active, full_time: tf.full, tags: tf.d90 ? ["90 day"] : [], capabilities: tf.caps };
    const res = tf.id ? await supabase.from("teachers").update(body).eq("id", tf.id) : await supabase.from("teachers").insert(body);
    if (res.error) return setMsg(res.error.message);
    setTf(null); setMsg(null); load();
  };
  const chk = (list: string[], sel: string[], on: (v: string, c: boolean) => void, label: (v: string) => string = (v) => v) => (
    <div className="opt">{list.map((x) => <label key={x}><input type="checkbox" checked={has(sel, x)} onChange={(e) => on(x, e.target.checked)} /> {label(x)}</label>)}</div>
  );

  return (
    <div className="spg">
      <div className="pghd"><h1>People</h1><div className="sub">Who can sign in, and who can be assigned to programs.</div></div>
      <div className="cq"><input id="pq" type="search" aria-label="Search people" placeholder="Search by name or email" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {msg && <div className="sub" role="status">{msg}</div>}

      {uf && (
        <div className="card">
          <h2>Team member</h2>
          <div className="sub">Volunteers with a Google login: program scheduling, web update, communication coordinator and admins.</div>
          <div className="f">
            <div><label htmlFor="p_e">Google email</label><input id="p_e" type="email" disabled={!!uf.orig} value={uf.email} onChange={(e) => setUf({ ...uf, email: e.target.value })} /></div>
            <div><label htmlFor="p_n">Name</label><input id="p_n" value={uf.name} onChange={(e) => setUf({ ...uf, name: e.target.value })} /></div>
            <div><label htmlFor="p_a">Active</label><select id="p_a" value={uf.active ? "Yes" : "No"} onChange={(e) => setUf({ ...uf, active: e.target.value === "Yes" })}><option>Yes</option><option>No</option></select></div>
          </div>
          <label className="lb">What they can do</label>
          {chk(PERMS.map((p) => p[0]), uf.roles, (v, c) => setUf({ ...uf, roles: c ? [...uf.roles, v] : uf.roles.filter((x) => x !== v) }), (v) => PERMS.find((p) => p[0] === v)![1])}
          <div className="acts"><button onClick={saveUser}>Save person</button><button className="o" onClick={() => setUf(null)}>Cancel</button></div>
        </div>
      )}
      <div className="card">
        <CardH title={<>Team <span className="sub">{team.length}</span></>} sub="Volunteers with a Google login." act={<button onClick={() => { setUf({ orig: null, email: "", name: "", active: true, roles: ["scheduling"] }); window.scrollTo(0, 0); }}>Add person</button>} />
        <div className="pgd">
          {team.length === 0 && <div className="sub">No one found.</div>}
          {team.map((x) => (
            <div key={x.email} className={`pc${x.active ? "" : " off"}`}>
              <span className="av">{initials(x.full_name || x.email)}</span>
              <div className="pb"><b>{x.full_name || x.email}</b><div className="sub">{x.email}{x.active ? "" : " · inactive"}</div>
                <div className="chs">{x.roles.length ? x.roles.map((c) => <span key={c} className="chip">{PERMS.find((p) => p[0] === c)?.[1] ?? c}</span>) : <span className="sub">No access</span>}</div></div>
              <button className="o sm" onClick={() => { setUf({ orig: x.email, email: x.email, name: x.full_name ?? "", active: x.active, roles: x.roles }); window.scrollTo(0, 0); }}>Edit</button>
            </div>
          ))}
        </div>
      </div>

      {tf && (
        <div className="card">
          <h2>Ishanga or Hatha teacher</h2>
          <div className="sub">No login needed. Capabilities decide who is offered for each program. Full-time is a tag, not a limit.</div>
          <div className="f">
            <div><label htmlFor="i_n">Name</label><input id="i_n" value={tf.name} onChange={(e) => setTf({ ...tf, name: e.target.value })} /></div>
            <div><label htmlFor="i_a">Active</label><select id="i_a" value={tf.active ? "Yes" : "No"} onChange={(e) => setTf({ ...tf, active: e.target.value === "Yes" })}><option>Yes</option><option>No</option></select></div>
          </div>
          <label className="sw" style={{ margin: "8px 0" }}><input type="checkbox" checked={tf.full} onChange={(e) => setTf({ ...tf, full: e.target.checked })} /> Full-time volunteer (FTV)</label>{" "}
          <label className="sw" style={{ margin: "8px 0 8px 16px" }}><input type="checkbox" checked={tf.d90} onChange={(e) => setTf({ ...tf, d90: e.target.checked })} /> 90 day</label>
          <label className="lb">Can conduct</label>
          {chk(CAPS, tf.caps, (v, c) => setTf({ ...tf, caps: c ? [...tf.caps, v] : tf.caps.filter((x) => x.toLowerCase() !== v.toLowerCase()) }))}
          <div className="acts"><button onClick={saveIsh}>Save person</button><button className="o" onClick={() => setTf(null)}>Cancel</button></div>
        </div>
      )}
      <div className="card">
        <CardH title={<>Ishangas and Hatha teachers <span className="sub">{ishs.length}</span></>} sub="Everyone who can be assigned. No login needed." act={<button onClick={() => { setTf({ id: null, name: "", active: true, full: false, d90: false, caps: [] }); window.scrollTo(0, 0); }}>Add Ishanga</button>} />
        <div className="pgd">
          {ishs.length === 0 && <div className="sub">No one found.</div>}
          {ishs.map((x) => (
            <div key={x.id} className={`pc${x.active ? "" : " off"}`}>
              <span className="av">{initials(x.name)}</span>
              <div className="pb"><b>{x.name}</b><div className="sub">{x.active ? "Active" : "Inactive"}</div>
                <div className="chs">{x.full_time && <span className="chip">FTV</span>}{(x.tags ?? []).map((g) => <span key={g} className="chip">{g}</span>)}{x.capabilities.map((c) => <span key={c} className="chip cp">{c}</span>)}</div></div>
              <button className="o sm" onClick={() => { setTf({ id: x.id, name: x.name, active: x.active, full: x.full_time, d90: (x.tags ?? []).includes("90 day"), caps: x.capabilities }); window.scrollTo(0, 0); }}>Edit</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
