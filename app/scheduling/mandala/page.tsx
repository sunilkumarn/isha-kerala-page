"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { DEFAULT_WINDOW, endedWithoutGroup, endingWithin, isRunningMandala, longDate, MANDALA_DAYS, mandalaDay, mergeReason, mergeTargets, todayIst, type GroupContact, type Ishanga, type MandalaProgram, type WaGroup } from "@/lib/waGroups";
import { useMe } from "../MeContext";
import { NotAvailableCard } from "../NotAvailableCard";
import { CardH, SetPage } from "../SetPage";
import { errText, loadContacts, loadGroups, refused } from "../waData";
import AssignPanel from "./AssignPanel";
import MandalaSettings, { type WaSettings } from "./MandalaSettings";

type Data = { programs: MandalaProgram[]; groups: WaGroup[]; ishangas: Ishanga[]; contacts: GroupContact[]; settings: WaSettings; choices: string[]; districtOf: Record<string, string> };

async function rows<T>(q: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}
/** The programs the settings offer. Before sql/193 only an admin can read them (Program setup itself). */
async function loadChoices(): Promise<string[]> {
  const r = await supabase.rpc("mandala_program_choices");
  const list = r.error ? (await supabase.from("program_setup").select("name").eq("active", true).order("sort_order").order("name")).data : r.data;
  return ((list ?? []) as { name: string }[]).map((x) => x.name);
}
async function loadAll(): Promise<Data> {
  const [programs, groups, ishangas, contacts, st, choices, cities, ds] = await Promise.all([
    rows<MandalaProgram>(supabase.rpc("mandala_programs")), loadGroups(), rows<Ishanga>(supabase.rpc("mandala_ishangas")), loadContacts(),
    rows<{ key: string; value: unknown }>(supabase.from("wa_settings").select("key, value")), loadChoices(),
    rows<{ id: string; name: string }>(supabase.from("cities").select("id, name")), supabase.rpc("centre_districts"),
  ]);
  const v = Object.fromEntries(st.map((x) => [x.key, x.value])), by = new Map(((ds.data ?? []) as { city_id: string; district: string | null }[]).map((x) => [x.city_id, x.district]));
  return {
    programs, groups, ishangas, contacts, choices,
    settings: { programs: Array.isArray(v.mandala_programs) ? (v.mandala_programs as string[]) : [], days: Number(v.window_days) || DEFAULT_WINDOW, template: String(v.welcome_template ?? "") },
    districtOf: Object.fromEntries(cities.filter((c) => by.get(c.id)).map((c) => [c.name, by.get(c.id)!])),
  };
}

export default function MandalaHomePage() {
  const me = useMe();
  const allowed = !!me?.roles.some((r) => r === "admin" || r === "mandala_scheduling");
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [into, setInto] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { try { setD(await loadAll()); setErr(null); } catch (e) { setErr(errText(e)); } }, []);
  useEffect(() => { if (allowed) void load(); }, [allowed, load]);

  if (!allowed) return <NotAvailableCard />;
  if (!d) return <SetPage title="Mandala Home" sub={err ?? "Loading…"}>{null}</SetPage>;

  const today = todayIst();
  const groupOf = (p: MandalaProgram) => d.groups.find((g) => g.request_id === p.id) ?? null;
  const soon = endingWithin(d.programs, today, d.settings.days);
  const past = endedWithoutGroup(d.programs, d.groups, today);
  // A program opened here stays in its place after Save, when it has a group and would leave the second list.
  const kept = open && !soon.some((p) => p.id === open) && !past.some((p) => p.id === open) ? d.programs.find((p) => p.id === open) ?? null : null;
  const running = d.groups.filter(isRunningMandala).sort((a, b) => a.started_on!.localeCompare(b.started_on!));
  const due = running.map((g) => ({ g, why: mergeReason(g, d.programs, today) })).filter((x): x is { g: WaGroup; why: string } => !!x.why);

  const merge = async (g: WaGroup, target: string) => {
    setBusy(true); setMsg(null);
    const r = await supabase.from("wa_groups").update({ state: "merged", merged_on: today, merge_into: target, updated_at: new Date().toISOString() }).eq("id", g.id).select("id");
    const bad = r.error?.message ?? refused(r.data);
    if (!bad) await load();
    setBusy(false); setMsg(bad ?? `“${g.name}” is marked merged.`);
  };
  const row = (p: MandalaProgram, label: string) => {
    const g = groupOf(p);
    return (
      <div className="wmr" key={p.id}>
        <div className="wmh">
          <div><b>{p.program_name}</b> · {p.centre}<div className="sub">Ends {longDate(p.end_date ?? p.start_date)} · Main: {p.main_name || "not decided"}{p.supporter_names?.length ? ` · Supporting: ${p.supporter_names.join(", ")}` : ""}</div>{g && <div className="sub">Group: {g.name}</div>}</div>
          <button className={g ? "o" : ""} aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? "Close" : label}</button>
        </div>
        {open === p.id && <AssignPanel program={p} group={g} groups={d.groups} ishangas={d.ishangas} contacts={d.contacts} districtOf={d.districtOf} template={d.settings.template} onSaved={load} />}
      </div>
    );
  };

  return (
    <SetPage title="Mandala Home" sub={`${soon.filter((p) => !groupOf(p)).length} to assign, ${due.length} to merge, ${running.length} running`}>
      {err && <div className="why" role="alert">{err}</div>}
      <div className="card">
        <CardH title={`Assign supporters, ends within ${d.settings.days} days`} />
        {soon.length === 0 && <div className="sub">{d.settings.programs.length === 0 ? "Choose which programs create a mandala group, in Settings below." : `No program ends in the next ${d.settings.days} days.`}</div>}
        {soon.map((p) => row(p, "Assign and message"))}
      </div>
      {(past.length > 0 || kept) && (
        <div className="card">
          <CardH title="Already ended, no group marked" sub={`Programs whose ${MANDALA_DAYS} days are not over. If the mandala group is already running, mark it here.`} />
          {(kept ? [kept, ...past] : past).map((p) => row(p, "Mark group"))}
        </div>
      )}
      <div className="card">
        <CardH title="To merge into main group" />
        {msg && <div className="sub" role="status">{msg}</div>}
        {due.length === 0 && <div className="sub">Nothing to merge.</div>}
        {due.map(({ g, why }) => {
          const targets = mergeTargets(g, d.groups), to = targets.some((t) => t.id === into[g.id]) ? into[g.id] : targets[0]?.id ?? "";
          return (
            <div className="wmr" key={g.id}>
              <div className="wmh">
                <div><b>{g.name}</b><div className="sub">{[g.centre, `${g.members} members`, why].filter(Boolean).join(" · ")}</div></div>
                {targets.length > 0 ? (
                  <div className="acts">
                    <select aria-label={`Merge ${g.name} into`} value={to} onChange={(e) => setInto({ ...into, [g.id]: e.target.value })}>{targets.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.members})</option>)}</select>
                    <button disabled={busy} onClick={() => merge(g, to)}>Mark merged</button>
                  </div>
                ) : <span className="sub">No running Meditators group in {g.district ?? g.centre}.</span>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="card">
        <CardH title="Running" />
        {running.length === 0 && <div className="sub">No mandala group is running.</div>}
        {running.map((g) => {
          const n = mandalaDay(g.started_on!, today);
          return <div className="wmr wmh" key={g.id}><div><b>{g.name}</b><div className="sub">{g.centre}</div></div><div className="wmd"><div>{n < 1 ? `Starts ${longDate(g.started_on)}` : n > MANDALA_DAYS ? `Day ${MANDALA_DAYS} is over` : `Day ${n} of ${MANDALA_DAYS}`}</div><div className="sub">{g.members} members</div></div></div>;
        })}
      </div>
      <MandalaSettings key={JSON.stringify(d.settings)} value={d.settings} choices={d.choices} onSaved={load} />
    </SetPage>
  );
}
