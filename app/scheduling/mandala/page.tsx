"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { DEFAULT_WINDOW, firstTask, MANDALA_TASKS, mandalaTasks, programTitle, readRules, todayIst, type CentrePerson, type Coordinator, type Ishanga, type MandalaProgram, type MandalaRule, type MandalaTask, type TaskItem, type WaGroup } from "@/lib/waGroups";
import { useMe } from "../MeContext";
import { NotAvailableCard } from "../NotAvailableCard";
import Pager, { usePageSize, useUrlState } from "../Pager";
import { errText, loadContacts, loadGroups, refused } from "../waData";
import TaskRow from "./TaskRow";

type Data = { programs: MandalaProgram[]; groups: WaGroup[]; ishangas: Ishanga[]; people: CentrePerson[]; coordinators: Coordinator[]; rules: MandalaRule[]; days: number; template: string; cityOf: Record<string, string>; districtOf: Record<string, string> };

async function rows<T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}
async function loadAll(): Promise<Data> {
  const [programs, groups, ishangas, contacts, st, cities, ds] = await Promise.all([
    rows<MandalaProgram>(supabase.rpc("mandala_confirmed_programs")), loadGroups(), rows<Ishanga>(supabase.rpc("mandala_ishangas")), loadContacts(),
    rows<{ key: string; value: unknown }>(supabase.from("wa_settings").select("key, value")),
    rows<{ id: string; name: string }>(supabase.from("cities").select("id, name")), supabase.rpc("centre_districts"),
  ]);
  const v = Object.fromEntries(st.map((x) => [x.key, x.value])), by = new Map(((ds.data ?? []) as { city_id: string; district: string | null }[]).map((x) => [x.city_id, x.district]));
  return {
    programs, groups, ishangas, ...contacts, rules: readRules(v.mandala_programs), days: Number(v.window_days) || DEFAULT_WINDOW, template: String(v.welcome_template ?? ""),
    cityOf: Object.fromEntries(cities.map((c) => [c.name, c.id])),
    districtOf: Object.fromEntries(cities.filter((c) => by.get(c.id)).map((c) => [c.name, by.get(c.id)!])),
  };
}
const SUBS: Record<MandalaTask, string> = { assign: "programs about to end", create: "ended, no group yet", welcome: "to the centre's coordinator", merge: "into the main group", running: "their days are going on" };

export default function MandalaHomePage() {
  const me = useMe();
  const allowed = !!me?.roles.some((r) => r === "admin" || r === "mandala_scheduling");
  const [d, setD] = useState<Data | null>(null);
  const [first, setFirst] = useState<MandalaTask>("assign");   // the list that opens when the address names none; it does not move while the person works
  const [u, setU] = useUrlState({ t: "", q: "", p: "0" });
  const [size, setSize] = usePageSize();
  const [phone, setPhone] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { try { const x = await loadAll(); setD(x); setErr(null); return x; } catch (e) { setErr(errText(e)); return null; } }, []);
  useEffect(() => { if (allowed) void load().then((x) => { if (x) setFirst(firstTask(mandalaTasks(x.programs, x.groups, x.rules, todayIst(), x.days).lists)); }); }, [allowed, load]);
  useEffect(() => { const m = window.matchMedia("(max-width:719px)"), f = () => setPhone(m.matches); f(); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  if (!allowed) return <NotAvailableCard />;

  const { lists, assigned } = mandalaTasks(d?.programs ?? [], d?.groups ?? [], d?.rules ?? [], todayIst(), d?.days ?? DEFAULT_WINDOW);
  const task = MANDALA_TASKS.find(([k]) => k === u.t)?.[0] ?? first;
  const q = u.q.trim().toLowerCase();
  const found = (x: TaskItem) => !q || `${x.program.centre} ${x.program.place ?? ""} ${programTitle(x.program)}`.toLowerCase().includes(q);
  const list = lists[task].filter(found), done = task === "assign" ? assigned.filter(found) : [];
  const page = Math.min(Number(u.p) || 0, Math.max(0, Math.ceil(list.length / size) - 1));
  const pick = (t: MandalaTask) => { setOpen(null); setMsg(null); setU({ t, p: "0" }); };

  const change = async (g: WaGroup, patch: Partial<WaGroup>, ok: string) => {
    setBusy(true); setMsg(null);
    const r = await supabase.from("wa_groups").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", g.id).select("id");
    const bad = r.error?.message ?? refused(r.data);
    if (!bad) await load();
    setBusy(false); setMsg(bad ?? ok);
  };
  const row = (x: TaskItem, isDone = false) => (
    <TaskRow key={`${task}${x.program.id}`} item={x} task={task} assigned={isDone} open={open === x.program.id} phone={phone} busy={busy} onToggle={() => setOpen(open === x.program.id ? null : x.program.id)} onSaved={async () => { await load(); }}
      onChange={change} groups={d!.groups} ishangas={d!.ishangas} people={d!.people} coordinators={d!.coordinators} cityOf={d!.cityOf} districtOf={d!.districtOf} rules={d!.rules} template={d!.template} />
  );
  // One array, so an open row keeps what was typed when saving moves it under Assigned.
  const body = !d ? [<div key="wait" className="sub" style={{ padding: 12 }}>{err ? "" : "Loading…"}</div>]
    : d.rules.length === 0 ? [<div key="none" className="sub" style={{ padding: 12 }}>No program is ticked yet. Choose them in <Link className="lk2" href="/scheduling/settings/mandala">Mandala settings</Link>.</div>]
    : [
      ...(list.length ? [] : [<div key="empty" className="sub" style={{ padding: 12 }}>{q && lists[task].length ? "No program matches." : "Nothing to do here."}</div>]),
      ...list.slice(page * size, page * size + size).map((x) => row(x)),
      ...(done.length ? [<div key="done" className="mh">Assigned</div>, ...done.map((x) => row(x, true))] : []),
    ];

  return (
    <>
      <div className="pghd"><h1>Mandala Home</h1><div className="sub">The WhatsApp group of each program that ends, from the supporting Ishangas to the merge into the centre&apos;s main group.</div></div>
      <div className="card ovc cmk" style={{ marginBottom: 12 }}>
        <div className="cardh"><h2>Mandala</h2><span className="sub">Select a number to see that list</span></div>
        <div className="ovst five">
          {MANDALA_TASKS.map(([k, label], i) => (
            <button key={k} type="button" aria-pressed={task === k} className={`ovs s${(i + 1) % 5}${lists[k].length ? "" : " zero"}${task === k ? " on" : ""}`} onClick={() => pick(k)}>
              <span className="ovn">{d ? lists[k].length : "–"}</span><span className="ovl">{label}</span><span className="ovsb">{SUBS[k]}</span>
            </button>
          ))}
        </div>
      </div>
      {err && <div className="why" role="alert" style={{ marginBottom: 8 }}><div>{err}</div></div>}
      <div className="card rql">
        <div className="cardh cmflt">
          <input value={u.q} onChange={(e) => setU({ q: e.target.value, p: "0" })} placeholder="Search centre or program" aria-label="Search" />
          {u.q ? <a className="lk" href="#" onClick={(e) => { e.preventDefault(); setU({ q: "", p: "0" }); }}>Clear</a> : null}
        </div>
        {msg && <div className="sub" role="status" style={{ padding: "0 12px 8px" }}>{msg}</div>}
        {list.length > 0 && <Pager total={list.length} page={page} size={size} onPage={(n) => setU({ p: String(n) })} onSize={setSize} label="programs" />}
        <div className="rqlist">{body}</div>
      </div>
    </>
  );
}
