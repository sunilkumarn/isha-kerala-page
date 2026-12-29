"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isAdmin } from "@/lib/scheduling";
import { useMe } from "../../MeContext";
import { CardH, SetPage } from "../../SetPage";
import { invalidate } from "@/lib/refcache";

type L = { id: string; name: string; colour: string; days: number; kind: string; program: string; progDays: number; language: string; vols: boolean; prog: boolean; travel: number; inUse: number; isNew?: boolean };
const KINDS: Record<string, string> = { c: "Centre asks", r: "Regional or central", o: "Other" };

export default function PlanLabelsPage() {
  const ed = isAdmin(useMe());
  const [rows, setRows] = useState<L[]>([]);
  const [progs, setProgs] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);   // the volunteers and travel days columns exist (SQL 202)

  const [flag, setFlag] = useState(false);   // "Show on Program calendar" exists (SQL 204)

  const load = useCallback(async () => {
    invalidate("plan-labels");   // these pages reload after every save, so the lists other pages keep in memory are refreshed too
    const cols = "id, label, colour, kind, default_days, program_name, days, language", labelsOf = (c: string) => supabase.from("plan_labels").select(c).order("kind").order("label");
    const [l, p, t, r] = await Promise.all([
      labelsOf(`${cols}, allow_volunteers, travel_days, is_program`).then(async (x) => (x.error ? await labelsOf(`${cols}, allow_volunteers, travel_days`) : x)).then(async (x) => (x.error ? await labelsOf(cols) : x)),
      supabase.from("program_setup").select("name").order("name"),
      supabase.from("teacher_plans").select("label_id"),
      supabase.from("requests").select("id").limit(1),
    ]);
    void r;
    const err = l.error ?? p.error ?? t.error;
    if (err) setMsg(err.message);
    const got = (l.data ?? []) as unknown as object[];
    setMore(got.some((x) => "travel_days" in x)); setFlag(got.some((x) => "is_program" in x));
    const used = new Map<string, number>();
    ((t.data ?? []) as { label_id: string | null }[]).forEach((x) => x.label_id && used.set(x.label_id, (used.get(x.label_id) ?? 0) + 1));
    setRows((got as { id: string; label: string; colour: string | null; kind: string | null; default_days: number | null; program_name: string | null; days: number | null; language: string | null; allow_volunteers?: boolean | null; travel_days?: number | null; is_program?: boolean | null }[]).map((x) => ({
      id: x.id, name: x.label, colour: x.colour ?? "#E6E6E6", days: x.default_days ?? 1, kind: x.kind ?? "c", program: x.program_name ?? "", progDays: x.days ?? 0, language: x.language ?? "", vols: !!x.allow_volunteers, prog: !!x.is_program, travel: x.travel_days ?? 1, inUse: used.get(x.id) ?? 0,
    })));
    const names: string[] = [];
    ((p.data ?? []) as { name: string }[]).forEach((x) => { const n = x.name.replace(/ \(Private institution\)$/, ""); if (!names.includes(n)) names.push(n); });
    setProgs(names);
    setDirty(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const set = (i: number, p: Partial<L>) => {
    setRows((rs) => rs.map((r, j) => {
      if (j !== i) return r;
      const n = { ...r, ...p };
      if (p.program !== undefined && p.program !== "Inner Engineering") { n.progDays = 0; if (p.program !== "Free Inner Engineering Intro") n.language = ""; }
      return n;
    }));
    setDirty(true);
  };

  const add = () => { setRows((rs) => [...rs, { id: "", name: "", colour: "#E6E6E6", days: 1, kind: "c", program: "", progDays: 0, language: "", vols: false, prog: true, travel: 1, inUse: 0, isNew: true }]); setDirty(true); };

  const del = async (i: number) => {
    const r = rows[i];
    if (!r.id) { setRows((rs) => rs.filter((_, j) => j !== i)); return; }
    if (!confirm(`Remove the label "${r.name}"?`)) return;
    const { error } = await supabase.from("plan_labels").delete().eq("id", r.id);
    if (error) return setMsg(error.message.includes("foreign key") ? "This label is on the calendar, so it cannot be removed." : error.message);
    load();
  };

  const save = async () => {
    if (rows.some((r) => !r.name.trim())) return setMsg("Every label needs a name.");
    setBusy(true);
    let err: string | null = null;
    for (const r of rows) {
      const body = { label: r.name.trim(), colour: r.colour, kind: r.kind, default_days: r.days || 1, program_name: r.program || null, days: r.progDays || null, language: r.language || null, ...(more ? { allow_volunteers: r.vols, travel_days: Math.min(14, Math.max(0, r.travel)) } : {}), ...(flag ? { is_program: r.prog } : {}) };
      const { error } = r.id ? await supabase.from("plan_labels").update(body).eq("id", r.id) : await supabase.from("plan_labels").insert(body);
      if (error) { err = error.message; break; }
    }
    setBusy(false);
    if (err) return setMsg(err);
    setMsg("Plan labels saved.");
    load();
  };

  const d = !ed;
  return (
    <SetPage title="Plan labels" sub="The labels used on the Ishanga calendar, and which requests each one stands for.">
      <div className="card tw">
        <CardH title="Plan labels" act={ed ? <button disabled={busy || !dirty} onClick={save}>Save labels</button> : undefined} />
        <div className="sub" style={{ margin: "0 0 10px" }}>
          The labels the scheduling admin picks on the Ishanga calendar. Each one can stand for a request, so a request finds its planned entry on its own. Days and language apply to Inner Engineering (for example Malayalam 7 days, Hindi 7 days, English 4 days). Language alone applies to the Free Inner Engineering Intro. Labels with no program are for meetings, training and breaks.{flag && " Only labels shown on the Program calendar are programs there; the Ishanga calendar shows them all."} Travel days are how many days before and after a request its sheet plan may run without counting as a difference. A label that is on the calendar cannot be removed. Renaming one renames it on the calendar too.
        </div>
        {msg && <div className="sub" role="status" style={{ margin: "0 0 8px" }}>{msg}</div>}
        {ed && <div style={{ margin: "0 0 10px" }}><button className="o" onClick={add}>Add label</button></div>}
        <table className="mx mxpl">
          <thead><tr><th>Calendar label</th><th>Colour</th><th>Default days</th><th>Kind</th><th>Matches requests for</th><th>Days</th><th>Language</th>{flag && <th>Show on Program calendar</th>}{more && <><th>Travel days before/after</th><th>Allow volunteers other than ishangas</th></>}<th /></tr></thead>
          <tbody>
            {rows.map((l, i) => {
              const ie = l.program === "Inner Engineering", fi = l.program === "Free Inner Engineering Intro";
              return (
                <tr key={l.id || `n${i}`}>
                  <td data-l="Calendar label"><input aria-label="Label name" maxLength={40} value={l.name} disabled={d} onChange={(e) => set(i, { name: e.target.value })} /></td>
                  <td data-l="Colour"><input type="color" aria-label="Colour" value={l.colour} disabled={d} onChange={(e) => set(i, { colour: e.target.value })} /></td>
                  <td data-l="Default days"><input aria-label="Default days" type="number" min={1} max={30} value={l.days} disabled={d} onChange={(e) => set(i, { days: Number(e.target.value) || 0 })} /></td>
                  <td data-l="Kind">
                    <select aria-label="Kind" disabled={d} value={l.kind} onChange={(e) => set(i, { kind: e.target.value })}>
                      {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </td>
                  <td data-l="Matches requests for">
                    <select aria-label="Request program it stands for" disabled={d} value={l.program} onChange={(e) => set(i, { program: e.target.value })}>
                      <option value="">No request program</option>
                      {progs.map((p) => <option key={p}>{p}</option>)}
                    </select>
                  </td>
                  <td data-l="Days">
                    <select aria-label="Days" disabled={!(ie && ed)} value={ie ? String(l.progDays) : "0"} onChange={(e) => set(i, { progDays: Number(e.target.value) })}>
                      {ie ? (<><option value="0">Any days</option><option value="4">4 days</option><option value="7">7 days</option></>) : <option value="0">Any</option>}
                    </select>
                  </td>
                  <td data-l="Language">
                    <select aria-label="Language" disabled={!((ie || fi) && ed)} value={ie || fi ? l.language : ""} onChange={(e) => set(i, { language: e.target.value })}>
                      {ie || fi ? (<><option value="">Any language</option>{["English", "Hindi", "Malayalam"].map((g) => <option key={g}>{g}</option>)}</>) : <option value="">Any</option>}
                    </select>
                  </td>
                  {flag && <td data-l="Show on Program calendar"><input type="checkbox" aria-label={`Show ${l.name || "this label"} on the Program calendar`} checked={l.prog} disabled={d} onChange={(e) => set(i, { prog: e.target.checked })} /></td>}
                  {more && <>
                    <td data-l="Travel days before/after"><input aria-label="Travel days before and after" type="number" min={0} max={14} value={l.travel} disabled={d} onChange={(e) => set(i, { travel: Number(e.target.value) || 0 })} /></td>
                    <td data-l="Allow volunteers other than ishangas"><input type="checkbox" aria-label="Allow volunteers other than ishangas" checked={l.vols} disabled={d} onChange={(e) => set(i, { vols: e.target.checked })} /></td>
                  </>}
                  <td style={{ textAlign: "right" }}>{!ed ? null : l.inUse ? <span className="sub">{l.inUse} on calendar</span> : <button className="o sm" onClick={() => del(i)}>Remove</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </SetPage>
  );
}
