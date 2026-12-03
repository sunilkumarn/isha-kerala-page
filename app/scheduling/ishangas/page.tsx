"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { ACTIVE_STATUSES, daysBetween, isAdmin, isoAddDays, isStaff } from "@/lib/scheduling";
import { useMe } from "../MeContext";

type Teacher = { id: string; name: string; capabilities: string[]; full_time: boolean; tags: string[] };
type Label = { id: string; label: string; colour: string | null; kind: string | null; default_days: number | null; program_name: string | null; days: number | null; language: string | null };
type Plan = { id: string; teacher_id: string; label_id: string | null; start_date: string; end_date: string | null; note: string | null; days: number | null };
type Req = { id: string; program_name: string; status: string; start_date: string | null; end_date: string | null; language: string | null; teacher_id: string | null; cities: { name: string } | null };

type Entry = {
  key: string;
  kind: "request" | "plan";
  text: string;
  colour: string;
  href?: string;
  planId?: string;
  flag?: string;
};

const FILTERS = ["Everyone", "Full time", "90 day", "IE"] as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const baseName = (n: string) => n.replace(/\s*\(Private institution\)\s*$/i, "");
const endOf = (start: string, end: string | null) => end ?? start;

function labelForRequest(r: Req, labels: Label[]): Label | null {
  if (!r.start_date) return null;
  const days = daysBetween(r.start_date, endOf(r.start_date, r.end_date)) + 1;
  const c = labels.filter((l) => l.program_name === baseName(r.program_name));
  return (
    c.find((l) => (l.language == null || l.language === r.language) && (l.days == null || l.days === days)) ??
    (c.length === 1 ? c[0] : null)
  );
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export default function IshangaCalendar() {
  const me = useMe();
  const canEdit = isStaff(me) && (isAdmin(me) || me?.roles.includes("scheduling"));
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("Everyone");
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selPlan, setSelPlan] = useState<string | null>(null);

  const first = `${ym.y}-${pad(ym.m + 1)}-01`;
  const dim = new Date(ym.y, ym.m + 1, 0).getDate();
  const last = `${ym.y}-${pad(ym.m + 1)}-${pad(dim)}`;
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

  const load = useCallback(async () => {
    setLoading(true);
    const [t, l, p, r] = await Promise.all([
      supabase.from("teachers").select("id, name, capabilities, full_time, tags").eq("active", true).order("name"),
      supabase.from("plan_labels").select("id, label, colour, kind, default_days, program_name, days, language").order("label"),
      supabase.from("teacher_plans").select("id, teacher_id, label_id, start_date, end_date, note, days").lte("start_date", last).order("start_date"),
      supabase
        .from("requests")
        .select("id, program_name, status, start_date, end_date, language, teacher_id, cities(name)")
        .not("teacher_id", "is", null)
        .in("status", ACTIVE_STATUSES)
        .lte("start_date", last)
        .limit(2000),
    ]);
    const err = t.error ?? l.error ?? p.error ?? r.error;
    if (err) setError(err.message);
    else setError(null);
    setTeachers((t.data ?? []) as Teacher[]);
    setLabels((l.data ?? []) as Label[]);
    setPlans(((p.data ?? []) as Plan[]).filter((x) => endOf(x.start_date, x.end_date) >= first));
    setReqs(((r.data ?? []) as unknown as Req[]).filter((x) => x.start_date && endOf(x.start_date, x.end_date) >= first));
    setLoading(false);
  }, [last, first]);
  useEffect(() => {
    load();
  }, [load]);

  const labelById = useMemo(() => new Map(labels.map((l) => [l.id, l])), [labels]);

  const shown = useMemo(
    () =>
      teachers.filter((t) =>
        filter === "Everyone" ? true : filter === "Full time" ? t.full_time : filter === "90 day" ? t.tags.includes("90 day") : t.capabilities.includes("IE")
      ),
    [teachers, filter]
  );

  // Build entries per teacher per day. A confirmed request replaces the plan it fulfils (same Ishanga, same program, overlapping dates).
  const cells = useMemo(() => {
    const map = new Map<string, Entry>();
    const planMatched = (p: Plan, lab: Label | undefined) =>
      reqs.some(
        (r) =>
          r.teacher_id === p.teacher_id &&
          lab?.program_name != null &&
          baseName(r.program_name) === lab.program_name &&
          r.start_date! <= endOf(p.start_date, p.end_date) &&
          endOf(r.start_date!, r.end_date) >= p.start_date
      );
    const put = (teacherId: string, from: string, to: string, e: Entry) => {
      for (let d = from < first ? first : from; d <= (to > last ? last : to); d = isoAddDays(d, 1)) {
        map.set(`${teacherId}|${d}`, e);
      }
    };
    for (const p of plans) {
      const lab = p.label_id ? labelById.get(p.label_id) : undefined;
      if (planMatched(p, lab)) continue;
      const daysAhead = daysBetween(today, p.start_date);
      const needsRequest = lab?.kind === "c" && lab.program_name != null;
      put(p.teacher_id, p.start_date, endOf(p.start_date, p.end_date), {
        key: `p${p.id}`,
        kind: "plan",
        planId: p.id,
        text: `${lab?.label ?? "Planned"}${p.note ? ` · ${p.note}` : ""}`,
        colour: lab?.colour ?? "#E5E7EB",
        flag: needsRequest && daysAhead <= 30 && daysAhead >= -1 ? "No request yet" : undefined,
      });
    }
    for (const r of reqs) {
      const lab = labelForRequest(r, labels);
      put(r.teacher_id!, r.start_date!, endOf(r.start_date!, r.end_date), {
        key: `r${r.id}`,
        kind: "request",
        href: `/scheduling/${r.id}`,
        text: `${r.program_name}${r.cities ? ` · ${r.cities.name}` : ""}`,
        colour: lab?.colour ?? "#E5E7EB",
        flag: r.status === "Submitted" ? "Not confirmed yet" : undefined,
      });
    }
    return map;
  }, [plans, reqs, labels, labelById, first, last, today]);

  const days = useMemo(() => Array.from({ length: dim }, (_, i) => `${ym.y}-${pad(ym.m + 1)}-${pad(i + 1)}`), [dim, ym]);

  const usedLabels = useMemo(() => {
    const seen = new Set<string>();
    cells.forEach((e) => seen.add(`${e.colour}|${e.text.split(" · ")[0]}`));
    return Array.from(seen).slice(0, 14);
  }, [cells]);

  const planSel = plans.find((p) => p.id === selPlan) ?? null;

  const shift = (n: number) => {
    const d = new Date(ym.y, ym.m + n, 1);
    setYm({ y: d.getFullYear(), m: d.getMonth() });
    setSelPlan(null);
  };

  const removePlan = async (id: string) => {
    const { error } = await supabase.from("teacher_plans").delete().eq("id", id);
    if (error) setError(error.message);
    else {
      setSelPlan(null);
      await load();
    }
  };

  if (!isStaff(me)) return <div className="card"><h2>Not available</h2><p className="sub">The Ishanga calendar is for the scheduling volunteers.</p></div>;

  return (
    <div className="stack" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="bar">
        <h1 style={{ marginRight: "auto" }}>Ishanga scheduling</h1>
        <div className="seg" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>{f}</button>
          ))}
        </div>
      </div>

      <div className="bar">
        <button className="btn o" onClick={() => shift(-1)} aria-label="Previous month">‹</button>
        <strong style={{ minWidth: 150, textAlign: "center", fontSize: 17 }}>{MONTHS[ym.m]} {ym.y}</strong>
        <button className="btn o" onClick={() => shift(1)} aria-label="Next month">›</button>
        <button className="btn o" onClick={() => { setYm({ y: now.getFullYear(), m: now.getMonth() }); setSelPlan(null); }}>This month</button>
        <span className="sub">{shown.length} Ishangas shown</span>
      </div>

      {error && <p className="err">{error}</p>}

      <div className="calwrap">
        <table className="cal">
          <thead>
            <tr>
              <th>Date</th>
              {shown.map((t) => <th key={t.id}>{t.name}</th>)}
            </tr>
          </thead>
          <tbody>
            {days.map((d) => {
              const wd = new Date(`${d}T00:00:00`).getDay();
              const prev = isoAddDays(d, -1);
              return (
                <tr key={d} className={`${wd === 0 ? "sun" : ""} ${d === today ? "today" : ""}`}>
                  <td className="dcell">{WD[wd]} {Number(d.slice(8))}</td>
                  {shown.map((t) => {
                    const e = cells.get(`${t.id}|${d}`);
                    if (!e) return <td key={t.id} />;
                    const cont = d !== first && cells.get(`${t.id}|${prev}`)?.key === e.key;
                    const cls = `ent ${e.kind === "plan" ? "plan" : ""} ${cont ? "cont" : ""} ${e.planId && e.planId === selPlan ? "sel" : ""}`;
                    const title = `${e.text}${e.flag ? ` — ${e.flag}` : ""}`;
                    const label = `${e.flag && !cont ? "! " : ""}${e.text}`;
                    return (
                      <td key={t.id} style={{ background: e.colour }}>
                        {e.href ? (
                          <Link href={e.href} className={cls} title={title}>{label}</Link>
                        ) : (
                          <button className={cls} title={title} onClick={() => setSelPlan(e.planId ?? null)}>{label}</button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {loading && <p className="sub">Loading…</p>}
      {!loading && shown.length === 0 && <p className="sub">No Ishangas match this filter.</p>}

      <div className="legend">
        {usedLabels.map((u) => {
          const [c, n] = u.split("|");
          return <span key={u}><i style={{ background: c }} />{n}</span>;
        })}
        <span>Dashed edge = planned, not yet linked to a request. “!” = needs attention.</span>
      </div>

      {planSel && (
        <div className="card">
          <h2>{labelById.get(planSel.label_id ?? "")?.label ?? "Planned entry"}</h2>
          <p className="sub">
            {teachers.find((t) => t.id === planSel.teacher_id)?.name} · {planSel.start_date}
            {planSel.end_date && planSel.end_date !== planSel.start_date ? ` to ${planSel.end_date}` : ""}
            {planSel.note ? ` · ${planSel.note}` : ""}
          </p>
          <p className="sub">Planned only. It links to a request once the scheduling volunteer assigns this Ishanga on that request.</p>
          {canEdit && <div className="row"><button className="btn danger" onClick={() => removePlan(planSel.id)}>Remove from calendar</button></div>}
        </div>
      )}

      {canEdit && <AddPlan teachers={teachers} labels={labels} onDone={load} />}
    </div>
  );
}

function AddPlan({ teachers, labels, onDone }: { teachers: Teacher[]; labels: Label[]; onDone: () => void }) {
  const [teacherId, setTeacherId] = useState("");
  const [labelId, setLabelId] = useState("");
  const [start, setStart] = useState("");
  const [days, setDays] = useState(1);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ kind: "err" | "ok" | "warn"; text: string } | null>(null);
  const [replace, setReplace] = useState<Plan[] | null>(null);
  const [busy, setBusy] = useState(false);

  const insert = async (end: string) => {
    const { error } = await supabase.from("teacher_plans").insert({ teacher_id: teacherId, label_id: labelId, start_date: start, end_date: end, days, note: note || null });
    if (error) setMsg({ kind: "err", text: error.message });
    else {
      setMsg({ kind: "ok", text: "Added to the calendar." });
      setNote("");
      setReplace(null);
      onDone();
    }
  };

  const submit = async (force: boolean) => {
    if (!teacherId || !labelId || !start) {
      setMsg({ kind: "err", text: "Pick an Ishanga, a plan label and a start date." });
      return;
    }
    setBusy(true);
    setMsg(null);
    const end = isoAddDays(start, Math.max(1, days) - 1);
    const [rq, pl] = await Promise.all([
      supabase.from("requests").select("id, program_name, start_date, end_date").eq("teacher_id", teacherId).in("status", ACTIVE_STATUSES).lte("start_date", end),
      supabase.from("teacher_plans").select("id, teacher_id, label_id, start_date, end_date, note, days").eq("teacher_id", teacherId).lte("start_date", end),
    ]);
    const clash = (rq.data ?? []).filter((r) => endOf(r.start_date as string, r.end_date as string | null) >= start);
    if (clash.length) {
      setMsg({ kind: "err", text: `Already confirmed on ${clash[0].program_name} (${clash[0].start_date}). Change that request first.` });
      setBusy(false);
      return;
    }
    const pclash = ((pl.data ?? []) as Plan[]).filter((p) => endOf(p.start_date, p.end_date) >= start);
    if (pclash.length && !force) {
      setReplace(pclash);
      setMsg({ kind: "warn", text: "This Ishanga is already planned on some of these dates. Replacing removes the earlier plan completely." });
      setBusy(false);
      return;
    }
    if (pclash.length) await supabase.from("teacher_plans").delete().in("id", pclash.map((p) => p.id));
    await insert(end);
    setBusy(false);
  };

  return (
    <div className="card">
      <h2>Plan an Ishanga</h2>
      <div className="grid2">
        <label className="fld">Ishanga
          <select value={teacherId} onChange={(e) => { setTeacherId(e.target.value); setReplace(null); }}>
            <option value="">Choose…</option>
            {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        <label className="fld">Plan label
          <select value={labelId} onChange={(e) => { setLabelId(e.target.value); const l = labels.find((x) => x.id === e.target.value); if (l?.default_days) setDays(l.default_days); setReplace(null); }}>
            <option value="">Choose…</option>
            {labels.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </label>
        <label className="fld">Start date
          <input type="date" value={start} onChange={(e) => { setStart(e.target.value); setReplace(null); }} />
        </label>
        <label className="fld">Days
          <input type="number" min={1} max={60} value={days} onChange={(e) => { setDays(Number(e.target.value) || 1); setReplace(null); }} />
        </label>
      </div>
      <label className="fld">Note (optional)
        <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Place or detail" />
      </label>
      {msg && <p className={msg.kind === "ok" ? "ok-msg" : msg.kind === "warn" ? "info" : "err"}>{msg.text}</p>}
      <div className="row">
        {replace ? (
          <>
            <button className="btn" disabled={busy} onClick={() => submit(true)}>Replace and add</button>
            <button className="btn o" disabled={busy} onClick={() => { setReplace(null); setMsg(null); }}>Cancel</button>
          </>
        ) : (
          <button className="btn" disabled={busy} onClick={() => submit(false)}>Add to calendar</button>
        )}
      </div>
    </div>
  );
}
