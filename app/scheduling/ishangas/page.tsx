"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Pager from "../Pager";
import { supabase } from "@/lib/supabase";
import { ACTIVE_STATUSES, daysBetween, canPlanFor, isAdmin, isoAddDays, isStaff } from "@/lib/scheduling";
import { useMe } from "../MeContext";
import { Ic } from "../Icons";
import SatsangPlan from "./SatsangPlan";

type Teacher = { id: string; name: string; capabilities: string[]; full_time: boolean; tags: string[] };
type Label = { id: string; name: string; colour: string; kind: string; days: number; program: string; progDays: number; language: string };
type Plan = { id: string; teacher_id: string; label_id: string | null; start_date: string; end_date: string | null; place: string | null; status: "Planned" | "Confirmed" };
type Req = { id: string; program_name: string; status: string; start_date: string | null; end_date: string | null; language: string | null; teacher_id: string | null; cities: { name: string } | null };
type Log = { id: number; at: string; by_email: string | null; kind: string; text: string };
type Entry = { key: string; plan?: Plan; req?: Req; label: string; place: string; colour: string; status: "Planned" | "Confirmed"; noRequest: boolean; start: string; end: string };
type Comp = { mode: "new" | "edit"; id: string; label: string; place: string; start: string; end: string; touched: boolean; status: "Planned" | "Confirmed"; people: string[]; req?: Req; noRequest?: boolean };

const IGN = 71;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONF = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const base = (n: string) => n.replace(/\s*\(Private institution\)\s*$/i, "");
const endOf = (s: string, e: string | null) => e ?? s;
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const short = (s: string) => { const p = s.split("-"); return `${+p[2]} ${MON[+p[1] - 1]}`; };
const rng = (a: string, b: string) => (a === b ? short(a) : `${short(a)} to ${short(b)}`);
const tags = (p: Teacher) => { const o: string[] = []; if (p.full_time) o.push("Full time"); (p.tags ?? []).forEach((x) => o.push(x)); if (p.capabilities.some((c) => c.toLowerCase() === "ie")) o.push("IE"); return o; };
const typeOf = (p: Teacher) => { const a = tags(p); return a.length ? a.join(" · ") : p.capabilities[0] || "Other"; };
const ini = (n: string) => n.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
const txt = (e: { label: string; place: string }) => (e.place ? `${e.label} at ${e.place}` : e.label);
const KIND_ICON: Record<string, [string, string]> = { a: ["check", "a"], p: ["calendar", "p"], e: ["edit", ""], r: ["trash", "r"] };

function labelForRequest(r: Req, labels: Label[]): Label | null {
  if (!r.start_date) return null;
  const days = daysBetween(r.start_date, endOf(r.start_date, r.end_date)) + 1;
  const c = labels.filter((l) => l.program === base(r.program_name));
  return c.find((l) => (!l.language || l.language === r.language) && (!l.progDays || l.progDays === days)) ?? (c.length === 1 ? c[0] : null);
}

export default function IshangaScheduling() {
  const me = useMe();
  const canPlan = isStaff(me) && (isAdmin(me) || !!me?.roles.includes("scheduling"));
  const okFor = (t?: Pick<Teacher, "capabilities" | "full_time" | "tags"> | null) => canPlan && !!t && canPlanFor(me, t);
  const [tab, setTab] = useState<"cal" | "sat" | "log">(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "sat" ? "sat" : "cal"));
  const [type, setType] = useState("All");
  const [prog, setProg] = useState<string | null>(null);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [places, setPlaces] = useState<string[]>([]);
  const [log, setLog] = useState<Log[]>([]);
  const [logPage, setLogPage] = useState(0);
  const [comp, setComp] = useState<Comp | null>(null);
  const [sel, setSel] = useState<{ p: string; a: string; b: string } | null>(null);
  const [toast, setToast] = useState("");
  const [jump, setJump] = useState<{ a: string; b: string; t: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const drag = useRef<{ p: string; a: string; b: string; moved: boolean } | null>(null);
  const sup = useRef(false);

  const today = iso(new Date());
  const day = useCallback((i: number) => isoAddDays(today, i), [today]);
  const last = day(IGN - 1);

  // Opened from a request: ?date=2027-01-10&to=2027-01-12&teacher=<id> scrolls the calendar to that date and teacher.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const a = q.get("date");
    if (!a || q.get("view") === "sat") return;
    setJump({ a, b: q.get("to") || a, t: q.get("teacher") ?? "" });
  }, []);

  const load = useCallback(async () => {
    const [t, l, p, r, c, g] = await Promise.all([
      supabase.from("teachers").select("id, name, capabilities, full_time, tags").eq("active", true).order("name"),
      supabase.from("plan_labels").select("id, label, colour, kind, default_days, program_name, days, language").order("label"),
      supabase.from("teacher_plans").select("id, teacher_id, label_id, start_date, end_date, place, status").lte("start_date", last),
      supabase.from("requests").select("id, program_name, status, start_date, end_date, language, teacher_id, cities(name)").not("teacher_id", "is", null).in("status", ACTIVE_STATUSES).lte("start_date", last).limit(2000),
      supabase.from("cities").select("name").order("name"),
      supabase.from("plan_log").select("id, at, by_email, kind, text").order("at", { ascending: false }).limit(200),
    ]);
    const e = t.error ?? l.error ?? p.error ?? r.error ?? c.error ?? g.error;
    setErr(e ? e.message : null);
    setTeachers((t.data ?? []) as Teacher[]);
    setLabels(((l.data ?? []) as { id: string; label: string; colour: string | null; kind: string | null; default_days: number | null; program_name: string | null; days: number | null; language: string | null }[]).map((x) => ({ id: x.id, name: x.label, colour: x.colour ?? "#E6E6E6", kind: x.kind ?? "c", days: x.default_days ?? 1, program: x.program_name ?? "", progDays: x.days ?? 0, language: x.language ?? "" })));
    setPlans(((p.data ?? []) as Plan[]).filter((x) => endOf(x.start_date, x.end_date) >= today));
    setReqs(((r.data ?? []) as unknown as Req[]).filter((x) => x.start_date && endOf(x.start_date, x.end_date) >= today));
    setPlaces(((c.data ?? []) as { name: string }[]).map((x) => x.name));
    setLog((g.data ?? []) as Log[]);
  }, [last, today]);
  useEffect(() => { load(); }, [load]);

  const labelById = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels]);

  // one entry per Ishanga per day: assigned requests (Confirmed) replace the plan they fulfil
  const cells = useMemo(() => {
    const map = new Map<string, Entry>();
    const fulfilled = (p: Plan, lab?: Label) => reqs.some((r) => r.teacher_id === p.teacher_id && lab?.program && base(r.program_name) === lab.program && r.start_date! <= endOf(p.start_date, p.end_date) && endOf(r.start_date!, r.end_date) >= p.start_date);
    const put = (tid: string, from: string, to: string, e: Entry) => { for (let d = from < today ? today : from; d <= (to > last ? last : to); d = isoAddDays(d, 1)) map.set(`${tid}|${d}`, e); };
    const soon = isoAddDays(today, 30);
    for (const p of plans) {
      const lab = p.label_id ? labelById.get(p.label_id) : undefined;
      if (fulfilled(p, lab)) continue;
      const end = endOf(p.start_date, p.end_date);
      put(p.teacher_id, p.start_date, end, { key: `p${p.id}`, plan: p, label: lab?.name ?? "Planned", place: p.place ?? "", colour: lab?.colour ?? "#E6E6E6", status: p.status, noRequest: lab?.kind === "c" && !!lab.program && end >= today && p.start_date <= soon, start: p.start_date, end });
    }
    for (const r of reqs) {
      const lab = labelForRequest(r, labels);
      const end = endOf(r.start_date!, r.end_date);
      put(r.teacher_id!, r.start_date!, end, { key: `r${r.id}`, req: r, label: lab?.name ?? base(r.program_name), place: r.cities?.name ?? "", colour: lab?.colour ?? "#E6E6E6", status: "Confirmed", noRequest: false, start: r.start_date!, end });
    }
    return map;
  }, [plans, reqs, labels, labelById, today, last]);

  const types = useMemo(() => ["All", ...["Full time", "90 day", "IE"].filter((k) => teachers.some((p) => tags(p).includes(k)))], [teachers]);
  const jumped = useRef(false);
  useEffect(() => {
    if (!jump || jumped.current) return;
    const row = document.querySelector(`tr[data-d="${jump.a}"]`);
    if (!row) return;
    jumped.current = true;
    const cell = jump.t ? row.querySelector(`td[data-t="${jump.t}"]`) : null;
    (cell ?? row).scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
    window.setTimeout(() => setJump(null), 4000);
  });
  const shown = teachers.filter((p) => type === "All" || tags(p).includes(type));
  const usedLabels = useMemo(() => { const u = new Map<string, Label>(); cells.forEach((e) => { const l = labels.find((x) => x.name === e.label); if (l) u.set(l.name, l); }); return Array.from(u.values()); }, [cells, labels]);

  const planAt = (tid: string, d: string) => cells.get(`${tid}|${d}`) ?? null;
  const busyFor = (tid: string, a: string, b: string, ex?: string) => {
    const o = new Map<string, Entry>();
    for (let d = a; d <= b; d = isoAddDays(d, 1)) { const e = cells.get(`${tid}|${d}`); if (e && e.key !== ex) o.set(e.key, e); }
    return Array.from(o.values());
  };
  const say = (m: string) => { setToast(m); setTimeout(() => setToast(""), 2600); };

  const writeLog = async (kind: string, text: string) => { await supabase.from("plan_log").insert({ by_email: me?.email, kind, text }); };

  const openNew = (o?: { p: string; a: string; b: string; touched?: boolean }) => {
    setComp({ mode: "new", id: "", label: "", place: "", start: o?.a ?? today, end: o?.b ?? o?.a ?? today, touched: !!o?.touched, status: "Planned", people: o ? [o.p] : [] });
    setSel(o ? { p: o.p, a: o.a, b: o.b } : null);
  };
  const openEntry = (e: Entry, name: string) => {
    setComp({ mode: "edit", id: e.plan?.id ?? "", label: e.label, place: e.place, start: e.start, end: e.end, touched: true, status: e.status, people: [name], req: e.req, noRequest: e.noRequest });
    setSel({ p: name, a: e.start, b: e.end });
  };
  const close = () => { setComp(null); setSel(null); };

  const pick = (n: string) => {
    if (!comp) return;
    const l = labels.find((q) => q.name === n);
    const c = { ...comp, label: n };
    if (c.mode === "new" && !c.touched && c.start === c.end && l) c.end = isoAddDays(c.start, (l.days || 1) - 1);
    setComp(c);
  };

  const save = async () => {
    if (!comp) return;
    if (!comp.label) return alert("Choose a program first.");
    if (!comp.people.length) return alert("Choose at least one ishanga.");
    const blocked = comp.people.filter((n) => !okFor(teachers.find((x) => x.name === n)));
    if (blocked.length) return alert(`You are not set up to plan for ${blocked.join(", ")}. Full-time and Satsang ishangas are planned by specific people.`);
    const lab = labels.find((l) => l.name === comp.label);
    if (!lab) return alert("Choose the label from the list.");
    if (daysBetween(comp.start, comp.end) > 60) return alert("A plan longer than 60 days? Please check the dates.");
    // check everybody first, so nothing is half saved
    const release: Plan[] = [];
    for (const name of comp.people) {
      const t = teachers.find((x) => x.name === name)!;
      for (const e of busyFor(t.id, comp.start, comp.end, comp.id ? `p${comp.id}` : undefined)) {
        if (e.req) return alert(`${name} is already on ${e.label} at ${e.place} (${rng(e.start, e.end)}), which is a centre request. Change the person from that request first.`);
        if (e.plan) release.push(e.plan);
      }
    }
    if (release.length && !confirm(`Someone you chose is already planned on these dates.\n\nRelease them from it and add this plan?\nDo this only after agreeing it with the scheduling admin.`)) return;
    if (release.length) await supabase.from("teacher_plans").delete().in("id", Array.from(new Set(release.map((p) => p.id))));
    for (const name of comp.people) {
      const t = teachers.find((x) => x.name === name)!;
      const body = { teacher_id: t.id, label_id: lab.id, start_date: comp.start, end_date: comp.end, place: comp.place || null, status: comp.status, days: daysBetween(comp.start, comp.end) + 1 };
      const res = comp.id ? await supabase.from("teacher_plans").update(body).eq("id", comp.id).select("id") : await supabase.from("teacher_plans").insert(body).select("id");
      if (res.error) return alert(res.error.message);
      if (!res.data?.length) return alert("The plan was not saved. Reload the page and try again; if it keeps happening, tell the admin.");
      await writeLog(comp.id ? "e" : comp.status === "Confirmed" ? "a" : "p", comp.id ? `Updated ${name}: ${txt({ label: lab.name, place: comp.place })} (${comp.status.toLowerCase()}).` : `${comp.status === "Confirmed" ? "Confirmed" : "Planned"} ${txt({ label: lab.name, place: comp.place })} for ${name}, ${rng(comp.start, comp.end)}.`);
    }
    close();
    await load();
    say("Saved. The calendar is up to date.");
  };

  const remove = async () => {
    if (!comp || !comp.id || !confirm(`Remove this plan? ${comp.people[0]} will be free again.`)) return;
    const { error } = await supabase.from("teacher_plans").delete().eq("id", comp.id);
    if (error) return alert(error.message);
    await writeLog("r", `Removed ${txt({ label: comp.label, place: comp.place })} for ${comp.people[0]}.`);
    close();
    load();
  };

  // drag across one Ishanga's days to plan a range
  useEffect(() => {
    const up = () => {
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      if (d.moved) { sup.current = true; setTimeout(() => (sup.current = false), 0); const a = d.a < d.b ? d.a : d.b, b = d.a < d.b ? d.b : d.a; openNew({ p: d.p, a, b, touched: true }); }
    };
    document.addEventListener("mouseup", up);
    return () => document.removeEventListener("mouseup", up);
  });

  if (!isStaff(me)) return <div className="card"><h2>Not available</h2><div className="sub">Ishanga scheduling is for the scheduling volunteers.</div></div>;

  const person0 = comp?.mode === "edit" ? teachers.find((x) => x.name === comp.people[0]) : null;
  const ro = !canPlan || (comp?.mode === "edit" && !okFor(person0));
  const canSave = !ro;
  const linked = !!comp?.req;
  const lab7 = comp ? labels.find((l) => l.name === comp.label) : null;
  const wd = (s: string) => new Date(`${s}T00:00:00Z`).getUTCDay();
  const warn = comp && lab7?.progDays === 7 && comp.start && comp.end && (wd(comp.start) !== 3 || wd(comp.end) !== 2) ? "A 7 day Inner Engineering program usually runs from Wednesday to Tuesday." : "";
  const len = comp ? `${rng(comp.start, comp.end)} · ${daysBetween(comp.start, comp.end) + 1} ${daysBetween(comp.start, comp.end) === 0 ? "day" : "days"}` : "";
  const pageLog = log.slice(logPage * 20, logPage * 20 + 20);

  const drawer = comp && (
    <>
      <div className="dh"><h2>{comp.mode === "edit" ? "Edit plan" : "Add program to the calendar"}</h2><button className="x" aria-label="Close" onClick={close}>×</button></div>
      <div className="db">
        {comp.mode === "edit" && (
          <>
            <div className="info"><b>{comp.people[0]}</b> · {typeOf(teachers.find((p) => p.name === comp.people[0]) ?? ({ capabilities: [], tags: [], full_time: false } as unknown as Teacher))}</div>
            {linked ? (
              <div className="info" style={{ justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                <div>Centre request <b>{comp.req!.id.slice(0, 8)}</b><br />{comp.req!.program_name} · {comp.req!.cities?.name}<br /><span className="mut">Change the person or dates from the request.</span></div>
                <Link href={`/scheduling/${comp.req!.id}`} className="o" style={{ textDecoration: "none", padding: "9px 14px", border: "1.5px solid var(--line)", borderRadius: 10, fontWeight: 600 }}>Open request</Link>
              </div>
            ) : <div className="mut">Not linked to a centre request.</div>}
            {canPlan && ro && <div className="info warnb">You can see this plan but not change it. Planning for full-time and Satsang ishangas is done by specific people.</div>}
            {comp.noRequest && <div className="info warnb">No request yet. A centre usually asks a month ahead.</div>}
          </>
        )}
        {warn && <div className="info warnb">{warn}</div>}
        <div><span className="lb">Program</span>
          <div className="pg">
            {([["c", "Centre programs (a centre asks for these)"], ["r", "Regional or central programs"], ["o", "Ishanga’s own time"]] as const).map(([k, t]) => (
              <Fragment key={k}><h4>{t}</h4>
                {labels.filter((l) => l.kind === k).map((l) => <button key={l.id} className="pc" disabled={ro || linked} style={{ ["--c" as string]: l.colour }} aria-pressed={comp.label === l.name} onClick={() => pick(l.name)}>{l.name}</button>)}
              </Fragment>
            ))}
          </div>
        </div>
        <div><label className="lb" htmlFor="pl_pl">Place</label>
          <select id="pl_pl" disabled={ro || linked} value={comp.place} onChange={(e) => setComp({ ...comp, place: e.target.value })}>
            <option value="">No place</option>{places.map((p) => <option key={p}>{p}</option>)}
          </select>
          {linked && <div className="mut" style={{ marginTop: 6 }}>This entry comes from a centre request, so its place is the request&rsquo;s centre. Change it from the request.</div>}</div>
        <div>
          <div className="two">
            <label>From<input type="date" value={comp.start} disabled={ro || linked} onChange={(e) => { const a = e.target.value; if (!a) return; const b = comp.end < a ? a : comp.end; setComp({ ...comp, start: a, end: b, touched: true }); if (comp.people[0]) setSel({ p: comp.people[0], a, b }); }} /></label>
            <label>To<input type="date" value={comp.end} disabled={ro || linked} onChange={(e) => { const b = e.target.value; if (!b) return; const a = b < comp.start ? b : comp.start; setComp({ ...comp, start: a, end: b < a ? a : b, touched: true }); }} /></label>
          </div>
          <div className="mut" style={{ marginTop: 6 }}>{len}</div>
        </div>
        {!linked && !ro && (
          <div><span className="lb">Status</span>
            <div className="igseg" role="group">
              <button aria-pressed={comp.status === "Planned"} onClick={() => setComp({ ...comp, status: "Planned" })}>Planned</button>
              <button aria-pressed={comp.status === "Confirmed"} onClick={() => setComp({ ...comp, status: "Confirmed" })}>Confirmed</button>
            </div>
          </div>
        )}
        {comp.mode === "new" && !ro && (
          <div><span className="lb">Who <em>(free on these dates are shown first)</em></span>
            <div className="mini">
              <button onClick={() => setComp({ ...comp, people: teachers.filter((p) => okFor(p) && !busyFor(p.id, comp.start, comp.end).length).map((p) => p.name) })}>Select free only</button>
              <button onClick={() => setComp({ ...comp, people: teachers.filter((p) => okFor(p)).map((p) => p.name) })}>Everyone</button>
              <button onClick={() => setComp({ ...comp, people: [] })}>Clear</button>
            </div>
            <div className="who">
              {teachers.slice().sort((a, b) => Number(busyFor(a.id, comp.start, comp.end).length > 0) - Number(busyFor(b.id, comp.start, comp.end).length > 0)).map((p) => {
                const b = busyFor(p.id, comp.start, comp.end), on = comp.people.includes(p.name);
                return (
                  <label key={p.id} className={`wr${on ? " on" : ""}`} style={okFor(p) ? undefined : { opacity: 0.55 }}>
                    <input type="checkbox" checked={on} disabled={!okFor(p)} onChange={() => { const ppl = on ? comp.people.filter((x) => x !== p.name) : [...comp.people, p.name]; setComp({ ...comp, people: ppl }); setSel(ppl.length === 1 ? { p: ppl[0], a: comp.start, b: comp.end } : null); }} />
                    <span className="av">{ini(p.name)}</span>
                    <span className="nm"><b>{p.name}</b><small className={b.length ? "bz" : ""}>{!okFor(p) ? "Planned by someone else" : b.length ? `On ${txt(b[0])}${b.length > 1 ? ` +${b.length - 1} more` : ""}` : typeOf(p)}</small></span>
                    <span className={`st ${b.length ? "b" : "f"}`}>{b.length ? "Busy" : "Free"}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </div>
      <div className="df">
        {canSave && !linked && <button className="pri" onClick={save}>{comp.mode === "edit" ? "Save changes" : "Add to calendar"}</button>}
        {comp.mode === "edit" && canSave && !linked && <button className="dng" onClick={remove}>Remove</button>}
        <button className="o" onClick={close}>Cancel</button>
      </div>
    </>
  );

  return (
    <div className="igpage">
      <div className="igtop">
        <div><h1>Ishanga scheduling</h1><div className="sub">Plan where each ishanga goes. Everyone’s availability is in one view, and requests the scheduler assigns appear here.</div></div>
        {canPlan && tab !== "sat" && <button className="igadd" onClick={() => openNew()}><Ic n="plus" />Add program</button>}
      </div>
      <div className="igtabs" role="tablist">
        <button role="tab" aria-selected={tab === "cal"} onClick={() => setTab("cal")}><Ic n="calendar" />Calendar</button>
        <button role="tab" aria-selected={tab === "sat"} onClick={() => setTab("sat")}><Ic n="person" />Satsang by Sunday</button>
        <button role="tab" aria-selected={tab === "log"} onClick={() => setTab("log")}><Ic n="clock" />Changes</button>
      </div>
      {err && <div className="err" role="alert">{err}</div>}

      {tab === "sat" ? (
        <SatsangPlan okFor={(t) => okFor(t)} canPlan={canPlan} canSlots={isAdmin(me) || (!!me?.roles.includes("scheduling") && (me?.plans_for ?? []).includes("Satsang"))} email={me?.email} initialDate={typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("date") ?? undefined : undefined} initialCentre={typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("centre") ?? undefined : undefined} />
      ) : tab === "cal" ? (
        <>
          <div className="igtools">
            <div className="igchips">{types.map((k) => <button key={k} className="igchip" aria-pressed={type === k} onClick={() => setType(k)}>{k}</button>)}</div>
            <div className="iglegend"><span><i className="igsw" />Confirmed</span><span><i className="igsw pl" />Planned, not confirmed yet</span><span>{canPlan ? "Tap or drag on a date to plan. " : ""}Number under a date = ishangas free.</span></div>
          </div>
          <div className="igchips igprog">
            {usedLabels.map((l) => <button key={l.id} className="igchip" style={{ ["--c" as string]: l.colour }} aria-pressed={prog === l.name} onClick={() => setProg(prog === l.name ? null : l.name)}><i />{l.name}</button>)}
          </div>
          <div className="iggrid">
            <table className="igt">
              <thead><tr><th className="corner">Date</th>{shown.map((p) => <th key={p.id}><b>{p.name}</b><i>{typeOf(p)}</i></th>)}</tr></thead>
              <tbody>
                {Array.from({ length: IGN }, (_, i) => {
                  const d = day(i);
                  const dt = new Date(`${d}T00:00:00Z`);
                  const w = dt.getUTCDay(), we = w === 0 || w === 6;
                  const free = shown.filter((p) => !planAt(p.id, d)).length;
                  return (
                    <FragmentRow key={d} header={i === 0 || dt.getUTCDate() === 1 ? `${MONF[dt.getUTCMonth()]} ${dt.getUTCFullYear()}` : null} cols={shown.length + 1}>
                      <tr data-d={d} className={`${we ? "we " : ""}${i === 0 ? "today" : ""}`}>
                        <th className="dc" scope="row"><b>{dt.getUTCDate()} {MON[dt.getUTCMonth()]}</b><span>{WD[w]}{i === 0 && <i className="igtb">Today</i>}</span><em className={free ? "" : "z"}>{free} free</em></th>
                        {shown.map((p) => {
                          const x = planAt(p.id, d);
                          const inSel = sel && sel.p === p.name && d >= sel.a && d <= sel.b;
                          return (
                            <td key={p.id} data-t={p.id} className={`c ${x ? "has" : "free"}${jump && (!jump.t || jump.t === p.id) && d >= jump.a && d <= jump.b ? " jmp" : ""}${inSel ? " sel" : ""}${x && prog && x.label !== prog ? " dim" : ""}`} tabIndex={0} role="button"
                              style={x ? ({ ["--c" as string]: x.colour } as React.CSSProperties) : undefined}
                              aria-label={x ? `${p.name}, ${short(d)}, ${txt(x)}, ${x.status}` : `${p.name}, ${short(d)}, free`}
                              onMouseDown={(e) => { if (e.button !== 0 || !okFor(p) || x) return; drag.current = { p: p.name, a: d, b: d, moved: false }; }}
                              onMouseEnter={() => { const g = drag.current; if (!g || g.p !== p.name || g.b === d) return; g.b = d; g.moved = true; setSel({ p: g.p, a: g.a < g.b ? g.a : g.b, b: g.a < g.b ? g.b : g.a }); }}
                              onClick={() => { if (sup.current) return; if (x) openEntry(x, p.name); else if (okFor(p)) openNew({ p: p.name, a: d, b: d }); }}
                              onKeyDown={(e) => { if (e.key !== "Enter" && e.key !== " ") return; e.preventDefault(); if (x) openEntry(x, p.name); else if (okFor(p)) openNew({ p: p.name, a: d, b: d }); }}>
                              {x && (
                                <div className={`ch ${x.status === "Planned" ? "pl" : "cf"}${x.noRequest ? " nrq" : ""}`}>
                                  <b>{x.label}</b>{x.place && <small>{x.place}</small>}
                                  {x.status === "Confirmed" ? <svg className="ck" viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5" /></svg> : <span className="pd" title="Planned" />}
                                  {x.noRequest && <em className="nr">No request yet</em>}
                                </div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    </FragmentRow>
                  );
                })}
              </tbody>
            </table>
          </div>
          {shown.length === 0 && <div className="sub">No Ishangas match this filter.</div>}
        </>
      ) : log.length === 0 ? (
        <div className="card"><div className="sub">Nothing has changed yet. Plans you add, confirm or remove will be listed here.</div></div>
      ) : (
        <>
          <Pager total={log.length} page={logPage} size={20} onPage={setLogPage} label="changes" />
          <div className="iglog">
            {pageLog.map((l) => { const k = KIND_ICON[l.kind] ?? KIND_ICON.e; return (
              <div className="ev" key={l.id}><span className={`icn ${k[1]}`}><Ic n={k[0]} /></span><div className="bd"><time>{new Date(l.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</time><b>{l.by_email ?? ""}</b> {l.text}</div></div>
            ); })}
          </div>
        </>
      )}

      <div className={`igbk${comp ? " on" : ""}`} onClick={close} />
      <aside className={`igdr${comp ? " on" : ""}`} role="dialog" aria-label="Plan a program">{drawer}</aside>
      <div className={`igtoast${toast ? " on" : ""}`} role="status">{toast}</div>
    </div>
  );
}

function FragmentRow({ header, cols, children }: { header: string | null; cols: number; children: React.ReactNode }) {
  return (
    <>
      {header && <tr className="mrow"><td colSpan={cols}>{header}</td></tr>}
      {children}
    </>
  );
}
