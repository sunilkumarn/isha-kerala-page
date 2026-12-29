"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Pager, { usePageSize, useUrlState } from "../Pager";
import { supabase } from "@/lib/supabase";
import { isAdmin, PLAN_GROUPS } from "@/lib/scheduling";
import { useMe } from "../MeContext";
import { CardH } from "../SetPage";
import Volunteers from "./Volunteers";
import { Ic } from "../Icons";
import { DORDER, useDistricts } from "../CityOptions";
import { invalidate } from "@/lib/refcache";

type U = { email: string; full_name: string | null; phone: string | null; roles: string[]; active: boolean; centre_ids: string[] | null; plans_for: string[] | null };
type City = { id: string; name: string; med_name?: string | null; med_phone?: string | null; pot_name?: string | null; pot_phone?: string | null };
type CC = { id: string; city_id: string | null; city_ids: string[]; name: string; phone: string | null; sort_order: number; vertical: string };
type CF = { id: string | null; name: string; phone: string; city_ids: string[]; vertical: string };
const VERTICALS = ["Team", "Centre coordination", "Centre communication", "Centre program coordination", "Creatives"];   // add a vertical here and it gets its own tab
const VLABEL: Record<string, string> = { "Centre coordination": "Centre coordinators" };
const CENTRE_V = ["Centre coordination", "Centre communication", "Centre program coordination"];   // grouped and filled by centre; add future centre verticals here too
const SUB_V = ["Centre communication", "Centre program coordination"];   // the Verticals menu: information-only groups. Add a new one here and in VERTICALS
const FROM_ROLES = ["Team"];   // comes only from sign-in roles, never picked by hand
const vertOfRoles = (roles: string[]) => VERTICALS.filter((v) => (v === "Team" && roles.some((r) => ["admin", "scheduling", "hatha_scheduling", "web_update", "communication", "creative_coordinator", "website_admin", "mandala_scheduling"].includes(r))) || (v === "Creatives" && roles.includes("creative_volunteer")) || (v === "Centre coordination" && roles.includes("requester")));
type Row = { key: string; name: string; kind: "user" | "cc" | "ish" | "comm"; city?: string; verts: string[]; login: boolean; hatha?: boolean; text: string };
type T = { id: string; name: string; capabilities: string[]; full_time: boolean; tags: string[]; active: boolean; email?: string | null; phone?: string | null; centre_id?: string | null };

const PERMS: [string, string][] = [["scheduling", "Program Scheduling"], ["hatha_scheduling", "Hatha Scheduling"], ["web_update", "Web update"], ["website_admin", "Website admin"], ["communication", "Communication"], ["creative_coordinator", "Creative coordinator"], ["creative_volunteer", "Creative volunteer"], ["requester", "Centre coordinator"], ["mandala_scheduling", "Mandala Scheduling"], ["admin", "Admin"]];
const PERM_HELP: Record<string, string> = {
  scheduling: "Confirms requests for every program type, edits or cancels them, and assigns ishangas. Plans on the Ishanga and Satsang calendars for the groups ticked under Can plan. Can raise requests for any centre, manage private institutions and share the upcoming programs list.",
  hatha_scheduling: "Sees and handles only Hatha Yoga requests: confirms, edits or cancels them, and assigns Hatha teachers. Manages private institutions. Has no calendar.",
  web_update: "Updates confirmed programs on the website, publishes or unpublishes them, and adds the registration link and the venue in Malayalam. Can see all requests and the Ishanga Calendar.",
  website_admin: "Manages the public website: its sessions, programs, centre images and the volunteering interest list. Dates that came from a request are still changed in the request.",
  communication: "Sends the program messages, marks them as delivered, edits the message templates, and updates the member counts of the WhatsApp groups.",
  creative_coordinator: "Assigns creatives to volunteers, approves them, delivers them to the centre or the communication team, and manages the source files.",
  creative_volunteer: "Sees and makes the creatives assigned to them, and sends them for approval.",
  requester: "Raises requests for the centres chosen below and follows their status. Updates the member count of those centres' WhatsApp groups, and is their point of contact. Sees only those centres.",
  mandala_scheduling: "Assigns supporting Ishangas to each mandala group, sends its welcome message to the centre's coordinator, and manages all WhatsApp groups. Sees no requests or calendars.",
  admin: "Everything above, plus People, Centres, Venues, Fees, Plan labels and Program setup, and all centres.",
};
const CAPS = ["IE", "Satsang", "Guru Pooja", "SPS", "Hatha teacher"];
const has = (a: string[], v: string) => a.some((x) => x.toLowerCase() === v.toLowerCase());
const initials = (n: string) => { const a = (n || "?").trim().split(/\s+/); return (a[0][0] + (a.length > 1 ? a[a.length - 1][0] : "")).toUpperCase(); };

type UF = { orig: string | null; email: string; name: string; phone: string; active: boolean; roles: string[]; centres: string[]; hadReq: boolean; plans: string[]; fromContact?: string };
type TF = { id: string | null; name: string; active: boolean; full: boolean; d90: boolean; caps: string[]; email: string; phone: string; centre: string };

export default function PeoplePage() {
  const me = useMe();
  const mayVol = isAdmin(me) || !!me?.roles.includes("scheduling");   // the volunteers: the scheduling team and admins
  const volOnly = mayVol && !isAdmin(me) && !me?.roles.includes("communication");   // the scheduling team sees no other part of People
  const commOnly = !isAdmin(me) && !!me?.roles.includes("communication");   // the Communication role sees only the Centre communication tab, to edit the centre contacts
  const [users, setUsers] = useState<U[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [ccs, setCcs] = useState<CC[]>([]);
  const [cf, setCf] = useState<CF | null>(null);
  const [am, setAm] = useState(false);
  useEffect(() => { if (!am) return; const h = () => setAm(false); document.addEventListener("click", h); return () => document.removeEventListener("click", h); }, [am]);
  const [vm, setVm] = useState(false);
  useEffect(() => { if (!vm) return; const h = () => setVm(false); document.addEventListener("click", h); return () => document.removeEventListener("click", h); }, [vm]);
  const [ce, setCe] = useState<{ city: string; mn: string; mp: string; pn: string; pp: string } | null>(null);
  const districts = useDistricts();
  const [u, setU] = useUrlState({ w: "Team", q: "", p: "0", k: "" });
  const [size, setSize] = usePageSize();
  const who = (volOnly || (mayVol && u.w === "vol") ? "vol" : commOnly ? "Centre communication" : ["ish", "hatha", ...VERTICALS].includes(u.w) ? u.w : "Team") as string;
  const pg = Number(u.p) || 0, q = u.q, kind = u.k;
  const setWho = (w: string) => setU({ w, p: "0", k: "" });
  const onlyLogin = u.k === "login" && who !== "ish";
  const setQ = (v: string) => setU({ q: v, p: "0" });
  const setPg = (n: number) => setU({ p: String(n) });
  const [ish, setIsh] = useState<T[]>([]);
  const [uf, setUf] = useState<UF | null>(null);
  const [pw, setPw] = useState("");   // sign-in password the admin sets here; never saved in the app tables
  useEffect(() => { setPw(""); }, [uf?.orig, !!uf]);
  const [tf, setTf] = useState<TF | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (volOnly) return;
    invalidate("teachers-");   // these pages reload after every save, so the lists other pages keep in memory are refreshed too
    if (commOnly) { const c0 = await supabase.from("cities").select("id, name, med_name, med_phone, pot_name, pot_phone").order("name"); if (c0.error) setMsg(c0.error.message); setCities((c0.data ?? []) as City[]); return; }
    const [u, t, c] = await Promise.all([
      supabase.from("app_users").select("email, full_name, phone, roles, active, centre_ids, plans_for").order("email").then(async (r) => (r.error ? await supabase.from("app_users").select("email, full_name, phone, roles, active, centre_ids").order("email") : r)),
      supabase.from("teachers").select("id, name, capabilities, full_time, tags, active, email, phone, centre_id").order("name").then(async (r) => (r.error ? await supabase.from("teachers").select("id, name, capabilities, full_time, tags, active").order("name") : r)),
      supabase.from("cities").select("id, name, med_name, med_phone, pot_name, pot_phone").order("name"),
    ]);
    setCities((c.data ?? []) as City[]);
    const cc = await supabase.from("centre_coordinators").select("id, city_id, city_ids, name, phone, sort_order, vertical").order("sort_order");
    const cc2 = cc.error ? await supabase.from("centre_coordinators").select("id, city_id, name, phone, sort_order").order("sort_order") : cc;
    setCcs(cc2.error ? [] : ((cc2.data ?? []) as CC[]).map((x) => ({ ...x, vertical: x.vertical ?? "Centre coordination", city_ids: x.city_ids?.length ? x.city_ids : x.city_id ? [x.city_id] : [] })));
    const err = u.error ?? t.error;
    if (err) setMsg(err.message);
    setUsers((u.data ?? []) as U[]);
    setIsh((t.data ?? []) as T[]);
  }, [commOnly, volOnly]);
  useEffect(() => { load(); }, [load]);

  if (!isAdmin(me) && !commOnly && !volOnly) return <div className="card"><h2>Not available</h2><div className="sub">People are managed by the admin.</div></div>;

  const editing = !!uf || !!tf || !!cf || !!ce;   // the add / edit form is a page of its own; the list is hidden while it is open
  const s = q.toLowerCase();
  const isCc = (x: U) => (x.roles ?? []).includes("requester") && x.roles.length === 1;   // centre coordinator only
  const cname = (id: string) => cities.find((c) => c.id === id)?.name ?? "";
  const isHatha = (x: T) => has(x.capabilities, "Hatha teacher");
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
    if (!cf || !cf.name.trim()) return setMsg("Enter a name.");
    if (CENTRE_V.includes(cf.vertical) && cf.city_ids.length === 0) return setMsg("Choose at least one centre.");
    const ph = cf.phone.replace(/\D/g, "").slice(-10);
    if (ph && ph.length < 10) return setMsg("The phone number needs 10 digits.");
    const body = { name: cf.name.trim(), phone: ph || null, city_id: CENTRE_V.includes(cf.vertical) ? (cf.city_ids[0] ?? null) : null, city_ids: CENTRE_V.includes(cf.vertical) ? cf.city_ids : [], vertical: cf.vertical };
    const res = cf.id ? await supabase.from("centre_coordinators").update(body).eq("id", cf.id) : await supabase.from("centre_coordinators").insert({ ...body, sort_order: ccs.length + 1 });
    if (res.error) return setMsg(res.error.message);
    setCf(null); setMsg(null); load();
  };
  const saveCe = async () => {
    if (!ce) return;
    const res = await supabase.rpc("save_centre_contacts", { p_city: ce.city, p_med_name: ce.mn, p_med_phone: ce.mp, p_pot_name: ce.pn, p_pot_phone: ce.pp });
    if (res.error) return setMsg(res.error.message);
    setCe(null); setMsg("Saved"); load();
  };
  const delCc = async (id: string) => { const res = await supabase.from("centre_coordinators").delete().eq("id", id); if (res.error) return setMsg(res.error.message); load(); };
  const saveIsh = async () => {
    if (!tf || !tf.name.trim()) return setMsg("Enter a name.");
    const body = { name: tf.name.trim(), active: tf.active, full_time: tf.full, tags: tf.d90 ? ["90 day"] : [], capabilities: tf.caps, email: tf.email.trim() || null, phone: tf.phone.trim() || null, centre_id: tf.centre || null };
    const res = tf.id ? await supabase.from("teachers").update(body).eq("id", tf.id) : await supabase.from("teachers").insert(body);
    if (res.error) return setMsg(res.error.message);
    setTf(null); setMsg(null); load();
  };
  const chk = (list: string[], sel: string[], on: (v: string, c: boolean) => void, label: (v: string) => string = (v) => v) => (
    <div className="opt">{list.map((x) => <label key={x}><input type="checkbox" checked={has(sel, x)} onChange={(e) => on(x, e.target.checked)} /> {label(x)}</label>)}</div>
  );
  const rows: Row[] = [
    ...users.map((x): Row => ({ key: "u:" + x.email, name: x.full_name || x.email, kind: "user", verts: vertOfRoles(x.roles ?? []), login: !!x.active, text: `${x.email} ${x.phone ?? ""} ${(x.centre_ids ?? []).map(cname).join(" ")}` })),
    ...ccs.map((x): Row => ({ key: "c:" + x.id, name: x.name, kind: "cc", verts: [x.vertical], login: false, text: `${x.phone ?? ""} ${x.city_ids.map(cname).join(" ")}` })),
    ...cities.flatMap((c): Row[] => [
      ...(c.med_name || c.med_phone ? [{ key: "m:" + c.id, name: c.med_name || "Meditators coordinator", kind: "comm" as const, city: c.id, verts: ["Centre communication"], login: false, text: `${c.name} ${c.med_phone ?? ""} meditators` }] : []),
      ...(c.pot_name || c.pot_phone ? [{ key: "p:" + c.id, name: c.pot_name || "Potential meditators coordinator", kind: "comm" as const, city: c.id, verts: ["Centre communication"], login: false, text: `${c.name} ${c.pot_phone ?? ""} potential meditators` }] : []),
      ...(!(c.med_name || c.med_phone || c.pot_name || c.pot_phone) && c.name !== "All Kerala" && c.name !== "Isha Yoga Center Coimbatore" ? [{ key: "n:" + c.id, name: "Contacts not set", kind: "comm" as const, city: c.id, verts: ["Centre communication"], login: false, text: `${c.name} not set` }] : []),
    ]),
    ...ish.map((x): Row => ({ key: "t:" + x.id, name: x.name, kind: "ish", verts: [], login: false, hatha: isHatha(x), text: x.capabilities.join(" ") })),
  ];
  const inFilter = (r: Row, w: string) => (!r.key.startsWith("n:") && w === "all") || (w === "ish" ? r.kind === "ish" && !r.hatha : w === "hatha" ? r.kind === "ish" && !!r.hatha : w === "Team" ? (r.kind === "user" && (r.verts.includes("Team") || r.verts.length === 0)) : r.verts.includes(w));
  const matches = (r: Row) => !s || `${r.name} ${r.text}`.toLowerCase().includes(s);
  const FILTERS: [string, string][] = [["Team", "Team"], ["Centre coordination", "Centre coordinators"], ["verticals", "Verticals"], ["Creatives", "Creatives"], ["ish", "Ishangas"], ["vol", "Volunteers"], ["hatha", "Hatha teachers"]];
  const SUBS: [string, string][] = SUB_V.map((v) => [v, VLABEL[v] ?? v]);
  const inCentres = SUB_V.includes(who);
  const countOf = (w: string) => rows.filter((r) => !r.key.startsWith("n:") && (w === "verticals" ? SUB_V.some((v) => inFilter(r, v)) : inFilter(r, w)) && matches(r)).length;
  const otherTags = Array.from(new Set(ish.flatMap((x) => x.tags ?? []).filter((g) => !has(["90 day"], g))));
  const KINDS: [string, string, (x: T) => boolean][] = [
    ["", "All", () => true],
    ["Full time", "Full time", (x) => x.full_time],
    ["90 day", "90 day", (x) => (x.tags ?? []).some((g) => has([g], "90 day"))],
    ...CAPS.filter((c) => c !== "Hatha teacher").map((c): [string, string, (x: T) => boolean] => [c, c, (x) => has(x.capabilities, c)]),
    ...otherTags.map((g): [string, string, (x: T) => boolean] => ["tag:" + g, g, (x) => has(x.tags ?? [], g)]),
    ["none", "No capability set", (x) => !x.full_time && !(x.tags ?? []).length && !x.capabilities.length],
  ];
  const kindOk = (r: Row) => { if (who !== "ish" || !kind) return true; const tt = ish.find((y) => "t:" + y.id === r.key); const f = KINDS.find((k) => k[0] === kind)?.[2]; return !tt || !f || f(tt); };
  const OTHER = "Other";
  const GORDER = [...VERTICALS.map((v) => VLABEL[v] ?? v), OTHER, "Ishangas", "Hatha teachers"];
  const centreOf = (r: Row) => (r.kind === "comm" ? r.city : r.kind === "cc" ? ccs.find((y) => "c:" + y.id === r.key)?.city_ids[0] : r.kind === "user" ? users.find((y) => "u:" + y.email === r.key)?.centre_ids?.[0] : null) ?? null;
  const groupOf = (r: Row) => who === "all" ? (VLABEL[r.verts[0]] ?? r.verts[0] ?? (r.kind === "ish" ? (r.hatha ? "Hatha teachers" : "Ishangas") : OTHER)) : (CENTRE_V.includes(who) ? (centreOf(r) ? cname(centreOf(r) as string) : "No centre") : "");
  const list = rows.filter((r) => inFilter(r, who) && matches(r) && kindOk(r) && (!onlyLogin || r.login))
    .sort((a, b) => who === "all" ? GORDER.indexOf(groupOf(a)) - GORDER.indexOf(groupOf(b)) : groupOf(a).localeCompare(groupOf(b)));
  const grouped = CENTRE_V.includes(who);   // grouped by centre: show them all, so a centre never splits across pages
  const shown = grouped ? list : list.slice(pg * size, pg * size + size);
  const [addKind, setAddKind] = useState("");
  const addPerson = (k: string) => {
    setAddKind("");
    if (k === "login") setUf({ orig: null, email: "", name: "", phone: "", active: true, roles: ["scheduling"], centres: [], hadReq: false, plans: ["other"] });
    else if (k === "nologin") setCf({ id: null, name: "", phone: "", city_ids: [], vertical: VERTICALS.includes(who) && !FROM_ROLES.includes(who) ? who : "Centre coordination" });
    else if (k === "ish" || k === "hatha") setTf({ id: null, name: "", active: true, full: false, d90: false, caps: k === "hatha" ? ["Hatha teacher"] : [], email: "", phone: "", centre: "" });
    window.scrollTo(0, 0);
  };
  const ishBase = ish.filter((x) => !s || x.name.toLowerCase().includes(s));
  void ishBase;
  const row = (r: Row) => {
    const x = r.kind === "user" ? users.find((y) => "u:" + y.email === r.key) : undefined;
    const c = r.kind === "cc" ? ccs.find((y) => "c:" + y.id === r.key) : undefined;
    const tt = r.kind === "ish" ? ish.find((y) => "t:" + y.id === r.key) : undefined;
    if (r.kind === "comm") {
      const cc = cities.find((y) => y.id === r.city);
      const med = r.key.startsWith("m:"), unset = r.key.startsWith("n:");
      return (
        <div key={r.key} className="pc">
          <span className="av">{initials(r.name)}</span>
          <div className="pb"><b>{r.name}</b><div className="sub">{unset ? "No centre contacts yet" : med ? "Meditators coordinator" : "Potential meditators coordinator"}{!unset && (med ? cc?.med_phone : cc?.pot_phone) ? ` · ${med ? cc?.med_phone : cc?.pot_phone}` : ""}</div></div>
          <span className="pst">No login</span>
          <button className="o sm" onClick={() => { setCe({ city: r.city as string, mn: cc?.med_name ?? "", mp: cc?.med_phone ?? "", pn: cc?.pot_name ?? "", pp: cc?.pot_phone ?? "" }); window.scrollTo(0, 0); }}>Edit</button>
        </div>
      );
    }
    return (
      <div key={r.key} className={`pc${(x ? x.active : tt ? tt.active : true) ? "" : " off"}`}>
        <span className="av">{initials(r.name)}</span>
        <div className="pb"><b>{r.name}</b>
          {x && <><div className="sub">{x.email}{x.phone ? ` · ${x.phone}` : ""}</div>
            {(x.centre_ids ?? []).length > 0 && x.roles.includes("requester") && <div className="sub">Centres: {(x.centre_ids ?? []).map(cname).filter(Boolean).join(", ")}</div>}
            {x.roles.includes("scheduling") && !x.roles.includes("admin") && <div className="sub">Plans for: {PLAN_GROUPS.filter(([v]) => (x.plans_for ?? []).includes(v)).map(([, n]) => n).join(", ") || "no one"}</div>}
            <div className="chs">{r.verts.map((v) => <span key={v} className="sub">{VLABEL[v] ?? v}</span>)}{x.roles.map((cc) => <span key={cc} className="chip">{PERMS.find((p) => p[0] === cc)?.[1] ?? cc}</span>)}</div></>}
          {c && <div className="sub">{[c.phone, c.city_ids.length > 1 ? c.city_ids.map(cname).join(", ") : ""].filter(Boolean).join(" · ") || "No number"}</div>}
          {tt && <><div className="sub">{isHatha(tt) ? "Hatha teacher" : "Ishanga"}{tt.centre_id && cname(tt.centre_id) ? ` · ${cname(tt.centre_id)}` : ""}{tt.active ? "" : " · inactive"}</div>
            {(tt.email || tt.phone) && <div className="sub">{[tt.email, tt.phone].filter(Boolean).join(" · ")}</div>}
            <div className="chs">{tt.full_time && <span className="chip">FTV</span>}{(tt.tags ?? []).map((g) => <span key={g} className="chip">{g}</span>)}{tt.capabilities.map((cc) => <span key={cc} className="chip cp">{cc}</span>)}</div></>}
        </div>
        <span className={`pst${x && x.active ? " yes" : ""}`}>{x ? (x.active ? "Can sign in" : "Sign-in off") : "No login"}</span>
        {c && <button type="button" className="lk" style={{ background: "none", border: 0, padding: 0, font: "inherit", cursor: "pointer", whiteSpace: "nowrap" }} onClick={() => { setUf({ orig: null, email: "", name: c.name, phone: c.phone ?? "", active: true, roles: c.vertical === "Centre coordination" ? ["requester"] : [], centres: c.city_ids, hadReq: false, plans: [], fromContact: c.id }); window.scrollTo(0, 0); }}>Give login</button>}
        {x && <button className="o sm" onClick={() => { setUf({ orig: x.email, email: x.email, name: x.full_name ?? "", phone: x.phone ?? "", active: x.active, roles: x.roles, centres: x.centre_ids ?? [], hadReq: x.roles.includes("requester"), plans: x.plans_for ?? [] }); window.scrollTo(0, 0); }}>Edit</button>}
        {c && <button className="o sm" onClick={() => { setCf({ id: c.id, name: c.name, phone: c.phone ?? "", city_ids: c.city_ids, vertical: c.vertical }); window.scrollTo(0, 0); }}>Edit</button>}
        {tt && <button className="o sm" onClick={() => { setTf({ id: tt.id, name: tt.name, active: tt.active, full: tt.full_time, d90: (tt.tags ?? []).includes("90 day"), caps: tt.capabilities, email: tt.email ?? "", phone: tt.phone ?? "", centre: tt.centre_id ?? "" }); window.scrollTo(0, 0); }}>Edit</button>}
      </div>
    );
  };

  return (
    <div className="spg">
      {editing && <button type="button" className="back" onClick={() => { setUf(null); setTf(null); setCf(null); setCe(null); setMsg(null); }}><Ic n="back" />Back to people</button>}
      <div className="pghd"><h1>{uf ? (uf.orig ? "Edit person with login" : "Add person with login") : tf ? (tf.id ? "Edit " : "Add ") + "teacher or ishanga" : "People"}</h1>{!editing && !volOnly && <div className="sub">Everyone in one list, and whether they can sign in. Verticals are for information.</div>}</div>
      {msg && <div className="sub" role="status">{msg}</div>}
      {uf && (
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
      {ce && (
        <div className="card">
          <h2>{cname(ce.city)}: centre contacts</h2>
          <div className="sub">The two WhatsApp contacts for this centre. The share screen shows one button for each person. Two people can share a field: “Aparna / Manu” with “9526789699 / 9207918703”.</div>
          <div className="f">
            <div><label htmlFor="ce_mn">Meditators coordinator</label><input id="ce_mn" maxLength={60} value={ce.mn} onChange={(e) => setCe({ ...ce, mn: e.target.value })} /></div>
            <div><label htmlFor="ce_mp">Phone(s)</label><input id="ce_mp" inputMode="tel" maxLength={40} value={ce.mp} onChange={(e) => setCe({ ...ce, mp: e.target.value })} /></div>
            <div><label htmlFor="ce_pn">Potential meditators coordinator</label><input id="ce_pn" maxLength={60} value={ce.pn} onChange={(e) => setCe({ ...ce, pn: e.target.value })} /></div>
            <div><label htmlFor="ce_pp">Phone(s)</label><input id="ce_pp" inputMode="tel" maxLength={40} value={ce.pp} onChange={(e) => setCe({ ...ce, pp: e.target.value })} /></div>
          </div>
          <div className="acts"><button onClick={saveCe}>Save contacts</button><button className="o" onClick={() => setCe(null)}>Cancel</button></div>
        </div>
      )}
      {cf && (
        <div className="card">
          <h2>{cf.id ? "Centre coordinator" : "New centre coordinator"}</h2>
          <div className="sub">No login. They are listed here so admins have their name and number.</div>
          <div className="f">
            <div><label htmlFor="cc_v">Vertical</label><select id="cc_v" value={cf.vertical} onChange={(e) => setCf({ ...cf, vertical: e.target.value })}>{VERTICALS.filter((v) => !FROM_ROLES.includes(v)).map((v) => <option key={v} value={v}>{VLABEL[v] ?? v}</option>)}</select></div>
            {CENTRE_V.includes(cf.vertical) && <div style={{ gridColumn: "1 / -1" }}><label className="lb">Centres <span className="sub">{cf.city_ids.length} selected</span></label>
              <div className="opt">{cities.filter((c) => c.name !== "All Kerala").map((c) => <label key={c.id}><input type="checkbox" checked={cf.city_ids.includes(c.id)} onChange={(e) => setCf({ ...cf, city_ids: e.target.checked ? [...cf.city_ids, c.id] : cf.city_ids.filter((id) => id !== c.id) })} /> {c.name}</label>)}</div></div>}
            <div><label htmlFor="cc_n">Name</label><input id="cc_n" value={cf.name} onChange={(e) => setCf({ ...cf, name: e.target.value })} /></div>
            <div><label htmlFor="cc_p">Mobile number</label><input id="cc_p" inputMode="numeric" value={cf.phone} onChange={(e) => setCf({ ...cf, phone: e.target.value })} /></div>
          </div>
          <div className="acts"><button onClick={saveCc}>Save</button><button className="o" onClick={() => setCf(null)}>Cancel</button>{cf.id && <button type="button" className="o" style={{ marginLeft: "auto" }} onClick={() => { if (window.confirm(`Remove ${cf.name} from the list?`)) { delCc(cf.id as string); setCf(null); } }}>Remove</button>}</div>
        </div>
      )}
      {tf && (
        <div className="card">
          <h2>{has(tf.caps, "Hatha teacher") && tf.caps.length === 1 ? "Hatha teacher" : "Ishanga"}</h2>
          <div className="sub">No login needed. Capabilities decide who is offered for each program. Full-time is a tag, not a limit.</div>
          <div className="f">
            <div><label htmlFor="i_n">Name</label><input id="i_n" value={tf.name} onChange={(e) => setTf({ ...tf, name: e.target.value })} /></div>
            <div><label htmlFor="i_a">Active</label><select id="i_a" value={tf.active ? "Yes" : "No"} onChange={(e) => setTf({ ...tf, active: e.target.value === "Yes" })}><option>Yes</option><option>No</option></select></div>
            <div><label htmlFor="i_p">Phone</label><input id="i_p" inputMode="tel" value={tf.phone} onChange={(e) => setTf({ ...tf, phone: e.target.value })} /></div>
            <div><label htmlFor="i_c">Centre</label><select id="i_c" value={tf.centre} onChange={(e) => setTf({ ...tf, centre: e.target.value })}><option value="">No centre</option>{cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div><label htmlFor="i_e">Email</label><input id="i_e" type="email" value={tf.email} onChange={(e) => setTf({ ...tf, email: e.target.value })} /></div>
          </div>
          <label className="sw" style={{ margin: "8px 0" }}><input type="checkbox" checked={tf.full} onChange={(e) => setTf({ ...tf, full: e.target.checked })} /> Full-time volunteer (FTV)</label>{" "}
          <label className="sw" style={{ margin: "8px 0 8px 16px" }}><input type="checkbox" checked={tf.d90} onChange={(e) => setTf({ ...tf, d90: e.target.checked })} /> 90 day</label>
          <label className="lb">Can conduct</label>
          {chk(CAPS, tf.caps, (v, c) => setTf({ ...tf, caps: c ? [...tf.caps, v] : tf.caps.filter((x) => x.toLowerCase() !== v.toLowerCase()) }))}
          <div className="acts"><button onClick={saveIsh}>Save person</button><button className="o" onClick={() => setTf(null)}>Cancel</button></div>
        </div>
      )}
      {!editing && <div className="card">
        {commOnly && mayVol && <div className="ptabs" role="tablist" aria-label="People">{([["Centre communication", "Centre communication"], ["vol", "Volunteers"]] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={who === k} className={`ptab${who === k ? " on" : ""}`} onClick={() => setWho(k)}>{l}</button>)}</div>}
        {!commOnly && !volOnly && <div className="ptabs" role="tablist" aria-label="People" style={{ overflow: "visible", flexWrap: "wrap" }}>
          {FILTERS.map(([k, label]) => {
            if (k === "verticals") return (
              <span key={k} style={{ position: "relative", display: "inline-flex" }}>
                <button type="button" role="tab" aria-haspopup="menu" aria-expanded={vm} aria-selected={inCentres} className={`ptab${inCentres ? " on" : ""}`} style={{ display: "inline-flex", alignItems: "center", gap: 2, whiteSpace: "nowrap" }} onClick={(e) => { e.stopPropagation(); setVm(!vm); }}>Verticals<span>{countOf("verticals")}</span><Ic n="down" /></button>
                {vm && (
                  <div className="acm" role="menu" style={{ left: 0, right: "auto", top: "100%", minWidth: 260 }}>
                    {SUBS.map(([v, l]) => <button key={v} role="menuitem" onClick={() => { setWho(v); setVm(false); }}>{l}<span className="sub" style={{ marginLeft: "auto" }}>{countOf(v)}</span></button>)}
                  </div>
                )}
              </span>
            );
            return <button key={k} type="button" role="tab" aria-selected={who === k} className={`ptab${who === k ? " on" : ""}`} onClick={() => setWho(k)}>{label}{k !== "vol" && <span>{countOf(k)}</span>}</button>;
          })}
        </div>}
        {who === "vol" ? <Volunteers /> : <>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", margin: "6px 0 10px" }}>
          <input id="pq" type="search" aria-label="Search people" placeholder="Search name, email or centre" style={{ flex: 1, minWidth: 200 }} value={q} onChange={(e) => { setQ(e.target.value); setPg(0); }} />
          {!commOnly && who !== "ish" && <label className="sub" style={{ display: "inline-flex", gap: 6, alignItems: "center", whiteSpace: "nowrap" }}><input type="checkbox" checked={onlyLogin} onChange={() => setU({ k: onlyLogin ? "" : "login", p: "0" })} /> Can sign in only</label>}
          {!commOnly && (
            <span style={{ position: "relative", display: "inline-flex" }}>
              <button type="button" aria-haspopup="menu" aria-expanded={am} style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }} onClick={(e) => { e.stopPropagation(); setAm(!am); }}>Add person<Ic n="down" /></button>
              {am && (
                <div className="acm" role="menu" style={{ right: 0, left: "auto", top: "100%", marginTop: 4, minWidth: 220 }}>
                  {([["login", "Person with a login"], ["nologin", "Person without a login"], ["ish", "Ishanga"], ["hatha", "Hatha teacher"]] as [string, string][]).map(([k, l]) => <button key={k} role="menuitem" onClick={() => { setAm(false); addPerson(k); }}>{l}</button>)}
                </div>
              )}
            </span>
          )}
        </div>
        {who === "ish" && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", margin: "0 0 10px" }}>
            {KINDS.map(([k, label, f]) => { const n = ish.filter((x) => (!s || x.name.toLowerCase().includes(s)) && !isHatha(x) && f(x)).length; if (k && !n && kind !== k) return null; return <button key={k || "all"} type="button" className="igchip" aria-pressed={kind === k} onClick={() => setU({ k, p: "0" })}>{label} <span className="sub">{n}</span></button>; })}
          </div>
        )}
        {commOnly && <div className="sub">The two WhatsApp contacts for each centre. The share screen shows one button for each person.</div>}
        {inCentres && !commOnly && <div className="sub" style={{ fontWeight: 600, margin: "10px 0 0" }}>Verticals · {VLABEL[who] ?? who}</div>}
        {grouped ? <div className="sub" style={{ margin: "4px 0" }}>{list.length} {list.length === 1 ? "person" : "people"}</div> : <Pager total={list.length} page={pg} size={size} onPage={setPg} onSize={setSize} label="people" />}
        <div className="pgd">
          {list.length === 0 && <div className="sub">No one found.</div>}
          {shown.map((r, i) => {
            const g = groupOf(r);
            return <Fragment key={r.key}>{g && (i === 0 || groupOf(shown[i - 1]) !== g) && <div className="sub" style={{ fontWeight: 600, fontSize: 12, margin: "14px 0 2px" }}>{g}</div>}{row(r)}</Fragment>;
          })}
        </div>
        </>}
      </div>}
    </div>
  );
}
