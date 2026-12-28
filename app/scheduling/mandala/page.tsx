"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { DEFAULT_WINDOW, endsLine, firstTask, MANDALA_TASKS, mandalaTasks, placeLabel, programTitle, readRules, todayIst, type CentrePerson, type Coordinator, type Ishanga, type MandalaProgram, type MandalaRule, type MandalaTask, type TaskItem, type WaGroup } from "@/lib/waGroups";
import { useMe } from "../MeContext";
import { NotAvailableCard } from "../NotAvailableCard";
import Pager, { usePageSize, useUrlState } from "../Pager";
import { errText, loadContacts, loadGroups, refused } from "../waData";
import { useDetailScreen } from "../useDetailScreen";
import Detail from "./Detail";
import type { ContactsDraft } from "./Message";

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
export default function MandalaHomePage() {
  const me = useMe();
  const allowed = !!me?.roles.some((r) => r === "admin" || r === "mandala_scheduling");
  const [d, setD] = useState<Data | null>(null);
  const [first, setFirst] = useState<MandalaTask>("assign");   // the list that opens when the address names none; it does not move while the person works
  const [u, setU] = useUrlState({ t: "", q: "", p: "0" });
  const [size, setSize] = usePageSize();
  const [phone, setPhone] = useState(false);
  const [open, setOpen] = useState("");   // the program chosen in the list; wider screens show the first one until then
  const [drafts, setDrafts] = useState<Record<string, ContactsDraft>>({});
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { try { const x = await loadAll(); setD(x); setErr(null); return x; } catch (e) { setErr(errText(e)); return null; } }, []);
  useEffect(() => { if (allowed) void load().then((x) => { if (x) setFirst(firstTask(mandalaTasks(x.programs, x.groups, x.rules, todayIst(), x.days).lists)); }); }, [allowed, load]);
  useEffect(() => { const m = window.matchMedia("(max-width:719px)"), f = () => setPhone(m.matches); f(); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  const { lists, assigned } = mandalaTasks(d?.programs ?? [], d?.groups ?? [], d?.rules ?? [], todayIst(), d?.days ?? DEFAULT_WINDOW);
  const task = MANDALA_TASKS.find(([k]) => k === u.t)?.[0] ?? first;
  const q = u.q.trim().toLowerCase();
  const found = (x: TaskItem) => !q || `${x.program.centre} ${x.program.place ?? ""} ${programTitle(x.program)}`.toLowerCase().includes(q);
  const list = lists[task].filter(found), done = task === "assign" ? assigned.filter(found) : [];
  const page = Math.min(Number(u.p) || 0, Math.max(0, Math.ceil(list.length / size) - 1));
  const pick = (t: MandalaTask) => { setOpen(""); setMsg(null); setU({ t, p: "0" }); };

  // The chosen program stays open when saving moves it to another list. This list's own entry comes first.
  const all = [...lists[task], ...(task === "assign" ? assigned : []), ...MANDALA_TASKS.flatMap(([k]) => lists[k]), ...assigned];
  const shown = list.slice(page * size, page * size + size);
  const item = all.find((x) => x.program.id === open) ?? (phone ? undefined : shown[0] ?? done[0]);
  const close = useDetailScreen(item && open ? open : "", setOpen);
  if (!allowed) return <NotAvailableCard />;

  const change = async (g: WaGroup, patch: Partial<WaGroup>, ok: string) => {
    setBusy(true); setMsg(null); setOpen(item!.program.id);
    const r = await supabase.from("wa_groups").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", g.id).select("id");
    const bad = r.error?.message ?? refused(r.data);
    if (!bad) { if (patch.state === "merged") close(); await load(); }   // a merged program is finished: back to the list
    setBusy(false); setMsg(bad ?? ok);
  };
  const line = (x: TaskItem) => (
    <button key={x.program.id} type="button" className={`wmi${x.program.id === item?.program.id ? " on" : ""}`} aria-current={x.program.id === item?.program.id} onClick={() => { setMsg(null); setOpen(x.program.id); }}>
      <span><b>{placeLabel(x.program)}</b> · {programTitle(x.program)}</span><span className="sub">{endsLine(x.program, todayIst())}</span>
    </button>
  );
  const quiet = (t: React.ReactNode) => <div className="sub" style={{ padding: 12 }}>{t}</div>;

  return (
    <>
      <div className="pghd"><h1>Mandala Home</h1></div>
      <div className="card ovc cmk wmk">
        <div className="ovst five">
          {MANDALA_TASKS.map(([k, label], i) => (
            <button key={k} type="button" aria-pressed={task === k} className={`ovs s${(i + 1) % 5}${lists[k].length ? "" : " zero"}${task === k ? " on" : ""}`} onClick={() => pick(k)}>
              <span className="ovn">{d ? lists[k].length : "–"}</span><span className="ovl">{label}</span>
            </button>
          ))}
        </div>
      </div>
      {err && <div className="why" role="alert" style={{ marginBottom: 8 }}><div>{err}</div></div>}
      <div className={`wmg${item ? "" : " solo"}`}>
        <div className="card wmli">
          <div className="wmq"><input value={u.q} onChange={(e) => setU({ q: e.target.value, p: "0" })} placeholder="Search centre or program" aria-label="Search" />
            {u.q ? <button type="button" className="wgb" onClick={() => setU({ q: "", p: "0" })}>Clear</button> : null}</div>
          {msg && !item && <div className="sub" role="status" style={{ padding: "0 12px 8px" }}>{msg}</div>}
          {list.length > 0 && <Pager total={list.length} page={page} size={size} onPage={(n) => { setOpen(""); setU({ p: String(n) }); }} onSize={setSize} label="programs" />}
          {!d ? quiet(err ? "" : "Loading…")
            : d.rules.length === 0 ? quiet(<>No program is ticked yet. Choose them in <Link className="lk2" href="/scheduling/settings/mandala">Mandala settings</Link>.</>)
            : <>
              {!list.length && quiet(q && lists[task].length ? "No program matches." : "Nothing to do here.")}
              {shown.map(line)}
              {done.length > 0 && <><div className="mh">Assigned</div>{done.map(line)}</>}
            </>}
        </div>
        {d && item && <Detail key={item.program.id} item={item} merging={lists.merge.some((x) => x.program.id === item.program.id)} busy={busy} note={msg} onBack={close}
          onSaved={async () => { setOpen(item.program.id); await load(); }} onChange={change} draft={drafts[item.program.id]} onDraft={(x) => setDrafts({ ...drafts, [item.program.id]: x })}
          groups={d.groups} ishangas={d.ishangas} people={d.people} coordinators={d.coordinators} cityOf={d.cityOf} districtOf={d.districtOf} rules={d.rules} template={d.template} />}
      </div>
    </>
  );
}
