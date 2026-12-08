"use client";

import { useCallback, useEffect, useState } from "react";
import Pager, { usePageSize, useUrlState } from "../Pager";
import { supabase } from "@/lib/supabase";
import { isAdmin, PLAN_GROUPS } from "@/lib/scheduling";
import { useMe } from "../MeContext";
import { CardH } from "../SetPage";
import { Ic } from "../Icons";
import { DORDER, useDistricts } from "../CityOptions";
import { invalidate } from "@/lib/refcache";

type U = { email: string; full_name: string | null; phone: string | null; roles: string[]; active: boolean; centre_ids: string[] | null; plans_for: string[] | null };
type City = { id: string; name: string };
type CC = { id: string; city_id: string; name: string; phone: string | null; sort_order: number };
type CF = { id: string | null; name: string; phone: string; city_id: string };
type T = { id: string; name: string; capabilities: string[]; full_time: boolean; tags: string[]; active: boolean };

const PERMS: [string, string][] = [["scheduling", "Program Scheduling"], ["hatha_scheduling", "Hatha Scheduling"], ["web_update", "Web update"], ["communication", "Communication"], ["creative_coordinator", "Creative coordinator"], ["creative_volunteer", "Creative volunteer"], ["requester", "Centre coordinator"], ["admin", "Admin"]];
const PERM_HELP: Record<string, string> = {
  scheduling: "Confirms requests for every program type, edits or cancels them, and assigns ishangas. Plans on the Ishanga and Satsang calendars for the groups ticked under Can plan. Can raise requests for any centre, manage private institutions and share the upcoming programs list.",
  hatha_scheduling: "Confirms, edits or cancels requests of any program type and assigns Hatha teachers. Can see the whole Ishanga Calendar and manage private institutions.",
  web_update: "Updates confirmed programs on the website, publishes or unpublishes them, and adds the registration link and the venue in Malayalam. Can see all requests and the Ishanga Calendar.",
  communication: "Sends the program messages, marks them as delivered, and edits the message templates.",
  creative_coordinator: "Assigns creatives to volunteers, approves them, delivers them to the centre or the communication team, and manages the source files.",
  creative_volunteer: "Sees and makes the creatives assigned to them, and sends them for approval.",
  requester: "Raises requests for the centres chosen below and follows their status. Sees only those centres.",
  admin: "Everything above, plus People, Centres, Venues, Fees, Plan labels and Program setup, and all centres.",
};
const CAPS = ["IE", "Satsang", "Guru Pooja", "SPS", "Hatha teacher"];
const has = (a: string[], v: string) => a.some((x) => x.toLowerCase() === v.toLowerCase());
const initials = (n: string) => { const a = (n || "?").trim().split(/\s+/); return (a[0][0] + (a.length > 1 ? a[a.length - 1][0] : "")).toUpperCase(); };

type UF = { orig: string | null; email: string; name: string; phone: string; active: boolean; roles: string[]; centres: string[]; hadReq: boolean; plans: string[]; fromContact?: string };
type TF = { id: string | null; name: string; active: boolean; full: boolean; d90: boolean; caps: string[] };

export default function PeoplePage() {
  const me = useMe();
  const [users, setUsers] = useState<U[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [ccs, setCcs] = useState<CC[]>([]);
  const [cf, setCf] = useState<CF | null>(null);
  const districts = useDistricts();
  const [u, setU] = useUrlState({ w: "team", q: "", p: "0", k: "" });
  const [size, setSize] = usePageSize();
  const who = (["team", "centre", "ish", "hatha"].includes(u.w) ? u.w : "team") as "team" | "centre" | "ish" | "hatha";
  const pg = Number(u.p) || 0, q = u.q, kind = u.k;
  const setWho = (w: string) => setU({ w, p: "0", k: "" });
  const setQ = (v: string) => setU({ q: v, p: "0" });
  const setPg = (n: number) => setU({ p: String(n) });
  const [ish, setIsh] = useState<T[]>([]);
  const [uf, setUf] = useState<UF | null>(null);
  const [pw, setPw] = useState("");   // sign-in password the admin sets here; never saved in the app tables
  useEffect(() => { setPw(""); }, [uf?.orig, !!uf]);
  const [tf, setTf] = useState<TF | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    invalidate("teachers-");   // these pages reload after every save, so the lists other pages keep in memory are refreshed too
    const [u, t, c] = await Promise.all([
      supabase.from("app_users").select("email, full_name, phone, roles, active, centre_ids, plans_for").order("email").then(async (r) => (r.error ? await supabase.from("app_users").select("email, full_name, phone, roles, active, centre_ids").order("email") : r)),
      supabase.from("teachers").select("id, name, capabilities, full_time, tags, active").order("name"),
      supabase.from("cities").select("id, name").order("name"),
    ]);
    setCities((c.data ?? []) as City[]);
    const cc = await supabase.from("centre_coordinators").select("id, city_id, name, phone, sort_order").order("sort_order");
    setCcs(cc.error ? [] : ((cc.data ?? []) as CC[]));
    const err = u.error ?? t.error;
    if (err) setMsg(err.message);
    setUsers((u.data ?? []) as U[]);
    setIsh((t.data ?? []) as T[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!isAdmin(me)) return <div className="card"><h2>Not available</h2><div className="sub">People are managed by the admin.</div></div>;

  const editing = !!uf || !!tf || !!cf;   // the add / edit form is a page of its own; the list is hidden while it is open
  const s = q.toLowerCase();
  const isCc = (x: U) => (x.roles ?? []).includes("requester") && x.roles.length === 1;   // centre coordinator only
  const cname = (id: string) => cities.find((c) => c.id === id)?.name ?? "";
  const team = users.filter((x) => (who === "centre" ? isCc(x) : !isCc(x)) && (!s || `${x.full_name ?? ""} ${x.email} ${(x.centre_ids ?? []).map(cname).join(" ")}`.toLowerCase().includes(s)));
  const tshown = team.slice(pg * size, pg * size + size);
  const isHatha = (x: T) => has(x.capabilities, "Hatha teacher");
  // A Hatha teacher who can also conduct other programs appears in both lists.
  const ishBase = ish.filter((x) => (who === "hatha" ? isHatha(x) : !isHatha(x) || x.capabilities.some((c) => c.toLowerCase() !== "hatha teacher")) && (!s || x.name.toLowerCase().includes(s)));
  const KINDS: [string, string, (x: T) => boolean][] = [
    ["", "All", () => true],
    ["Full time", "Full time", (x) => x.full_time],
    ["90 day", "90 day", (x) => (x.tags ?? []).some((g) => has([g], "90 day"))],
    ...["IE", "Guru Pooja", "Satsang", "SPS", "Hatha teacher"].map((c): [string, string, (x: T) => boolean] => [c, c === "Hatha teacher" ? "Hatha teachers" : c, (x) => has(x.capabilities, c)]),
    ["none", "No capability set", (x) => !x.full_time && !(x.tags ?? []).length && !x.capabilities.length],
  ];
  const kindOk = KINDS.find((k) => k[0] === kind)?.[2] ?? (() => true);
  const ishs = ishBase.filter(kindOk);
  const ishown = ishs.slice(pg * size, pg * size + size);

  const saveUser = async () => {
    if (!uf || !uf.email.trim()) return setMsg("Enter the Google email.");
    if (uf.roles.includes("requester") && uf.centres.length === 0) return setMsg("Choose at least one centre for the centre coordinator.");
    if (uf.roles.includes("requester") && (!uf.name.trim() || uf.phone.replace(/\D/g, "").length < 10)) return setMsg("A centre coordinator needs a name and a 10 digit mobile number. They are filled in on every request they raise.");
    const body = { email: uf.email.trim().toLowerCase(), full_name: uf.name.trim() || null, phone: uf.phone.replace(/\D/g, "").slice(-10) || null, active: uf.active, roles: uf.roles, centre_ids: uf.roles.includes("requester") ? uf.centres : ([] as string[]), plans_for: uf.roles.some((r) => r === "scheduling") ? uf.plans : ([] as string[]) };
    // Already on the list (for example saved earlier, when the sign-in step failed): update that person instead of adding a second row.
    const orig = uf.orig ?? users.find((x) => x.email.toLowerCase() === body.email)?.email ?? null;
    const res = orig ? await supabase.from("app_users").update({ full_name: body.full_name, phone: body.phone, active: body.active, roles: body.roles, plans_for: body.plans_for, ...(uf.roles.includes("requester") || uf.hadReq ? { centre_ids: body.centre_ids } : {}) }).eq("email", orig) : await supabase.from("app_users").insert(body);
    if (res.error) return setMsg(res.error.message);
    let note: string | null = uf.orig ? null : orig ? "That person was already on the list, so their details were updated." : "Added. They have no sign-in yet: set a password when you edit them.";
    if (pw) {
      const r = await fetch("/api/admin/people-login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: body.email, password: pw }) });
      const j = (await r.json().catch(() => ({}))) as { error?: string; created?: boolean };
      if (!r.ok) return setMsg(`Saved, but the sign-in was not set: ${j.error ?? `the server answered ${r.status}. Open the browser console or the hosting logs for the reason`}`);
      note = j.created ? "Added with a sign-in. Give them the email and the password you set. They can change it from the account menu." : "Password changed. Give them the new one. They can change it from the account menu.";
    }
    if (uf.fromContact) await supabase.from("centre_coordinators").delete().eq("id", uf.fromContact);
    setUf(null); setPw(""); setMsg(note); load();
  };
  const saveCc = async () => {
    if (!cf || !cf.name.trim() || !cf.city_id) return setMsg("Choose the centre and enter a name.");
    const ph = cf.phone.replace(/\D/g, "").slice(-10);
    if (ph && ph.length < 10) return setMsg("The phone number needs 10 digits.");
    const body = { name: cf.name.trim(), phone: ph || null, city_id: cf.city_id };
    const res = cf.id ? await supabase.from("centre_coordinators").update(body).eq("id", cf.id) : await supabase.from("centre_coordinators").insert({ ...body, sort_order: ccs.length + 1 });
    if (res.error) return setMsg(res.error.message);
    setCf(null); setMsg(null); load();
  };
  const delCc = async (id: string) => { const res = await supabase.from("centre_coordinators").delete().eq("id", id); if (res.error) return setMsg(res.error.message); load(); };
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

  const loginGroup = who === "team" || who === "centre";
  const nCc = users.filter(isCc).length;
  const nIsh = ish.filter((x) => !isHatha(x) || x.capabilities.some((c) => c.toLowerCase() !== "hatha teacher")).length;
  const nHat = ish.filter(isHatha).length;
  const tab = (k: "team" | "centre" | "ish" | "hatha", label: string, n: number) => (
    <button key={k} type="button" role="tab" aria-selected={who === k} className={`ptab${who === k ? " on" : ""}`} onClick={() => setWho(k)}>{label}<span>{n}</span></button>
  );
  const subTabs = (
    <div className="ptabs" role="tablist" aria-label={loginGroup ? "Users with login" : "Ishangas and teachers"}>
      {loginGroup ? <>{tab("team", "Team", users.length - nCc)}{tab("centre", "Centre coordinators", nCc + ccs.length)}</> : <>{tab("ish", "Ishangas", nIsh)}{tab("hatha", "Hatha teachers", nHat)}</>}
    </div>
  );

  return (
    <div className="spg">
      {editing && <button type="button" className="back" onClick={() => { setUf(null); setTf(null); setCf(null); setMsg(null); }}><Ic n="back" />Back to people</button>}
      <div className="pghd"><h1>{uf ? (uf.orig ? "Edit team member" : "Add team member") : tf ? (tf.id ? "Edit " : "Add ") + (who === "hatha" ? "Hatha teacher" : "ishanga") : "People"}</h1>{!editing && <div className="sub">Who can sign in, and who can be assigned to programs.</div>}</div>
      {!editing && <div className="cq"><input id="pq" type="search" aria-label="Search people" placeholder="Search name, email or centre" value={q} onChange={(e) => { setQ(e.target.value); setPg(0); }} />{q ? <a className="lk" href="#" onClick={(e) => { e.preventDefault(); setQ(""); }}>Clear search</a> : null}</div>}
      {msg && <div className="sub" role="status">{msg}</div>}
      {!editing && (
        <div className="pswitch" role="tablist" aria-label="Kind of person">
          <button type="button" role="tab" aria-selected={loginGroup} className={`pso${loginGroup ? " on" : ""}`} onClick={() => !loginGroup && setWho("team")}>
            <Ic n="key" /><span><b>Users with login</b><small>{users.length} people. Team and centre coordinators</small></span>
          </button>
          <button type="button" role="tab" aria-selected={!loginGroup} className={`pso${!loginGroup ? " on" : ""}`} onClick={() => loginGroup && setWho("ish")}>
            <Ic n="users" /><span><b>Ishangas and teachers</b><small>{nIsh + nHat} people. Assigned to programs, no login</small></span>
          </button>
        </div>
      )}

      {who !== "ish" && who !== "hatha" && uf && (
        <div className="card">
          <h2>Team member</h2>
          <div className="sub">Volunteers and centre coordinators with a Google login. A centre coordinator's name and mobile number are filled in automatically on every request they raise.</div>
          <div className="f">
            <div><label htmlFor="p_e">Google email</label><input id="p_e" type="email" disabled={!!uf.orig} value={uf.email} onChange={(e) => setUf({ ...uf, email: e.target.value })} /></div>
            <div><label htmlFor="p_n">Name</label><input id="p_n" value={uf.name} onChange={(e) => setUf({ ...uf, name: e.target.value })} /></div>
            <div><label htmlFor="p_ph">Mobile number</label><input id="p_ph" inputMode="numeric" maxLength={10} value={uf.phone} onChange={(e) => setUf({ ...uf, phone: e.target.value })} /></div>
            <div>
              <label htmlFor="p_pw">{uf.orig ? "Set a new password" : "Password"} <span className="sub">{uf.orig ? "leave empty to keep it" : "at least 8 characters"}</span></label>
              <div style={{ display: "flex", gap: 6 }}>
                <input id="p_pw" type="text" autoComplete="off" spellCheck={false} value={pw} onChange={(e) => setPw(e.target.value)} />
                <button type="button" className="o s" onClick={() => { const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; const b = new Uint32Array(12); crypto.getRandomValues(b); setPw(Array.from(b, (n) => a[n % a.length]).join("")); }}>Generate</button>
              </div>
            </div>
            <div><label htmlFor="p_a">Active</label><select id="p_a" value={uf.active ? "Yes" : "No"} onChange={(e) => setUf({ ...uf, active: e.target.value === "Yes" })}><option>Yes</option><option>No</option></select></div>
          </div>
          <label className="lb">Permissions <span className="sub">{uf.roles.length} selected</span></label>
          <div className="pml">
            {PERMS.map(([v, name]) => (
              <label key={v} className={`pmr${uf.roles.includes(v) ? " on" : ""}`}>
                <input type="checkbox" checked={uf.roles.includes(v)} onChange={(e) => setUf({ ...uf, roles: e.target.checked ? [...uf.roles, v] : uf.roles.filter((x) => x !== v) })} />
                <span><b>{name}</b><span className="sub">{PERM_HELP[v]}</span></span>
              </label>
            ))}
          </div>
          {uf.roles.includes("scheduling") && !uf.roles.includes("admin") && (
            <div className="cpk">
              <label className="lb">Can plan <span className="sub">{uf.plans.length} selected</span></label>
              <div className="mini"><button type="button" className="o s" onClick={() => setUf({ ...uf, plans: PLAN_GROUPS.map(([v]) => v) })}>Select all</button><button type="button" className="o s" onClick={() => setUf({ ...uf, plans: [] })}>Clear</button></div>
              <div className="pml">
                {PLAN_GROUPS.map(([v, name]) => (
                  <label key={v} className={`pmr${uf.plans.includes(v) ? " on" : ""}`}>
                    <input type="checkbox" checked={uf.plans.includes(v)} onChange={(e) => setUf({ ...uf, plans: e.target.checked ? [...uf.plans, v] : uf.plans.filter((x) => x !== v) })} />
                    <span><b>{name}</b></span>
                  </label>
                ))}
              </div>
              <div className="sub">This is about adding, changing or removing plans. Everyone with Scheduling or Web update can still see the whole calendar. A full-time ishanga can be planned only by someone with Full-time ishangas ticked, whatever their capabilities. Any other ishanga can be planned by someone who has at least one of that ishanga&rsquo;s capabilities ticked. Admin can plan everyone.</div>
            </div>
          )}
          {uf.roles.includes("requester") && (
            <div className="cpk">
              <label className="lb">Centres they raise requests for <span className="sub">{uf.centres.length} selected</span></label>
              {DORDER.concat(["Other"]).map((d) => {
                const list = cities.filter((c) => (districts[c.id] || "Other") === d).sort((a, b) => a.name.localeCompare(b.name));
                if (!list.length) return null;
                const all = list.every((c) => uf.centres.includes(c.id));
                return (
                  <div key={d} className="cpd">
                    <div className="cph"><b>{d}</b>
                      <button type="button" className="o s" onClick={() => setUf({ ...uf, centres: all ? uf.centres.filter((id) => !list.some((c) => c.id === id)) : Array.from(new Set([...uf.centres, ...list.map((c) => c.id)])) })}>{all ? "Clear" : "Select all"}</button></div>
                    <div className="opt">{list.map((c) => <label key={c.id}><input type="checkbox" checked={uf.centres.includes(c.id)} onChange={(e) => setUf({ ...uf, centres: e.target.checked ? [...uf.centres, c.id] : uf.centres.filter((id) => id !== c.id) })} /> {c.name}</label>)}</div>
                  </div>
                );
              })}
            </div>
          )}
          <div className="acts"><button onClick={saveUser}>Save person</button><button className="o" onClick={() => setUf(null)}>Cancel</button></div>
        </div>
      )}
      {!editing && who === "centre" && (
        <div className="card">
          <CardH title="Without a login" sub="Centre coordinators we have a number for but who do not sign in. Give a login when they need to raise requests." act={<button onClick={() => { setCf({ id: null, name: "", phone: "", city_id: "" }); window.scrollTo(0, 0); }}>Add coordinator</button>} />
          <div className="pgd">
            {ccs.length === 0 && <div className="sub">No one yet.</div>}
            {ccs.filter((x) => !s || `${x.name} ${cname(x.city_id)}`.toLowerCase().includes(s)).map((x) => (
              <div key={x.id} className="pc">
                <span className="av">{initials(x.name)}</span>
                <div className="pb"><b>{x.name}</b><div className="sub">{cname(x.city_id)}{x.phone ? ` · ${x.phone}` : ""} · No login</div></div>
                <button className="o sm" onClick={() => { setUf({ orig: null, email: "", name: x.name, phone: x.phone ?? "", active: true, roles: ["requester"], centres: [x.city_id], hadReq: false, plans: [], fromContact: x.id }); window.scrollTo(0, 0); }}>Give login</button>
                <button className="o sm" onClick={() => { setCf({ id: x.id, name: x.name, phone: x.phone ?? "", city_id: x.city_id }); window.scrollTo(0, 0); }}>Edit</button>
                <button className="o sm" onClick={() => { if (window.confirm(`Remove ${x.name} from the list?`)) delCc(x.id); }}>Remove</button>
              </div>
            ))}
          </div>
        </div>
      )}
      {cf && (
        <div className="card">
          <h2>{cf.id ? "Centre coordinator" : "New centre coordinator"}</h2>
          <div className="sub">No login. They are listed here so admins have their name and number.</div>
          <div className="f">
            <div><label htmlFor="cc_c">Centre</label><select id="cc_c" value={cf.city_id} onChange={(e) => setCf({ ...cf, city_id: e.target.value })}><option value="">Choose a centre</option>{cities.filter((c) => c.name !== "All Kerala").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div><label htmlFor="cc_n">Name</label><input id="cc_n" value={cf.name} onChange={(e) => setCf({ ...cf, name: e.target.value })} /></div>
            <div><label htmlFor="cc_p">Mobile number</label><input id="cc_p" inputMode="numeric" value={cf.phone} onChange={(e) => setCf({ ...cf, phone: e.target.value })} /></div>
          </div>
          <div className="acts"><button onClick={saveCc}>Save</button><button className="o" onClick={() => setCf(null)}>Cancel</button></div>
        </div>
      )}
      {!editing && who !== "ish" && who !== "hatha" && <div className="card">
        {subTabs}
        <CardH title="" sub="Volunteers with a Google login." act={<button onClick={() => { setUf({ orig: null, email: "", name: "", phone: "", active: true, roles: who === "centre" ? ["requester"] : ["scheduling"], centres: [], hadReq: false, plans: ["other"] }); window.scrollTo(0, 0); }}>Add person</button>} />
        <Pager total={team.length} page={pg} size={size} onPage={setPg} onSize={setSize} label={who === "centre" ? "centre coordinators" : "team members"} />
        <div className="pgd">
          {team.length === 0 && <div className="sub">No one found.</div>}
          {tshown.map((x) => (
            <div key={x.email} className={`pc${x.active ? "" : " off"}`}>
              <span className="av">{initials(x.full_name || x.email)}</span>
              <div className="pb"><b>{x.full_name || x.email}</b><div className="sub">{x.email}{x.phone ? ` · ${x.phone}` : ""}{x.active ? "" : " · inactive"}</div>
                {(x.centre_ids ?? []).length > 0 && x.roles.includes("requester") && <div className="sub">Centres: {(x.centre_ids ?? []).map(cname).filter(Boolean).join(", ")}</div>}
                {x.roles.includes("scheduling") && !x.roles.includes("admin") && <div className="sub">Plans for: {PLAN_GROUPS.filter(([v]) => (x.plans_for ?? []).includes(v)).map(([, n]) => n).join(", ") || "no one"}</div>}
                <div className="chs"><span className="sub">Permissions:</span>{x.roles.length ? x.roles.map((c) => <span key={c} className="chip">{PERMS.find((p) => p[0] === c)?.[1] ?? c}</span>) : <span className="sub">None, cannot sign in to anything</span>}</div></div>
              <span className={`pst${x.active ? " yes" : ""}`}>{x.active ? "Can sign in" : "Sign-in off"}</span><button className="o sm" onClick={() => { setUf({ orig: x.email, email: x.email, name: x.full_name ?? "", phone: x.phone ?? "", active: x.active, roles: x.roles, centres: x.centre_ids ?? [], hadReq: x.roles.includes("requester"), plans: x.plans_for ?? [] }); window.scrollTo(0, 0); }}>Edit</button>
            </div>
          ))}
        </div>
      </div>}

      {(who === "ish" || who === "hatha") && tf && (
        <div className="card">
          <h2>{who === "hatha" ? "Hatha teacher" : "Ishanga"}</h2>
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
      {!editing && (who === "ish" || who === "hatha") && <div className="card">
        {subTabs}
        <CardH title="" sub={who === "hatha" ? "Hatha teachers who can be assigned. No login needed." : "Ishangas who can be assigned. No login needed."} act={<button onClick={() => { setTf({ id: null, name: "", active: true, full: false, d90: false, caps: who === "hatha" ? ["Hatha teacher"] : [] }); window.scrollTo(0, 0); }}>{who === "hatha" ? "Add Hatha teacher" : "Add Ishanga"}</button>} />
        {who === "ish" && (
          <div className="fxr" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", margin: "6px 0 10px" }}>
            {KINDS.map(([k, label, f]) => { const n = ishBase.filter(f).length; if (k && !n && kind !== k) return null; return <button key={k || "all"} type="button" className="igchip" aria-pressed={kind === k} onClick={() => setU({ k, p: "0" })}>{label} <span className="sub">{n}</span></button>; })}
            {(kind || q) && <button type="button" className="o s" onClick={() => setU({ k: "", q: "", p: "0" })}>Clear filters</button>}
          </div>
        )}
        <Pager total={ishs.length} page={pg} size={size} onPage={setPg} onSize={setSize} label={who === "hatha" ? "Hatha teachers" : "ishangas"} />
        <div className="pgd pcards">
          {ishs.length === 0 && <div className="sub">No one found.</div>}
          {ishown.map((x) => (
            <div key={x.id} className={`pc${x.active ? "" : " off"}`}>
              <span className="av">{initials(x.name)}</span>
              <div className="pb"><b>{x.name}</b><div className="sub">{x.active ? "Active" : "Inactive"}</div>
                <div className="chs">{x.full_time && <span className="chip">FTV</span>}{(x.tags ?? []).map((g) => <span key={g} className="chip">{g}</span>)}{x.capabilities.map((c) => <span key={c} className="chip cp">{c}</span>)}</div></div>
              <span className="pst">Assignable only</span><button className="o sm" onClick={() => { setTf({ id: x.id, name: x.name, active: x.active, full: x.full_time, d90: (x.tags ?? []).includes("90 day"), caps: x.capabilities }); window.scrollTo(0, 0); }}>Edit</button>
            </div>
          ))}
        </div>
      </div>}
    </div>
  );
}
