"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isAdmin } from "@/lib/scheduling";
import { useMe } from "../../MeContext";
import { CardH, SetPage } from "../../SetPage";
import { invalidate } from "@/lib/refcache";

type P = { name: string; active: boolean; conducted_by: string | null; fee: string | null; assignment: string | null; capabilities: string[]; internal_portal: boolean; note: string | null };

const GROUPS = ["Programs", "Annual offerings", "Live streaming", "Free offerings", "Visits", "Other"];
const GT: Record<string, number> = {
  "Inner Engineering": 0, "Monthly Satsang": 0, "Guru Pooja": 0, "Hatha Yoga": 0,
  "Isha Sangamam": 3, "Samyama Satsang": 3, "Bhairavi Sadhana": 1, "Shivanga Sadhana": 1,
  "Guru Purnima": 2, "Enlightenment Day": 2, "Sadhguru Satsang": 2,
  "Free Yoga": 3, "Free Inner Engineering Intro": 3, "Temple offerings": 3, "Ananda Alai Meet": 3, "Practice Correction Session": 3,
  "Ashram Visit": 4, "Temple visit": 4, "Maha Shivaratri at Isha": 4,
};
const NOTE =
  "Admin sets how each program is handled. Assignment says whether a person is needed. Assignment None means nobody is assigned and the Ishanga picker is not shown. Can be assigned to: a person qualifies if they have any one of the ticked capabilities. None ticked means anyone. Paid or free is fixed for each program. Change Registration portal to move a program between sections.";
const CAPL = ["IE", "90 day", "Satsang", "Guru Pooja", "SPS", "Hatha teacher"];
const base = (n: string) => n.replace(/ \(Private institution\)$/, "");
const grp = (n: string) => GT[base(n)] ?? 5;
const has = (a: string[], v: string) => a.some((x) => x.toLowerCase() === v.toLowerCase());
const web = (p: P) => (p.conducted_by === "Per request" ? "Per request" : p.conducted_by === "Ashram" ? "Ashram" : p.internal_portal ? "Internal" : "None");

export default function ProgramSetupPage() {
  const ed = isAdmin(useMe());
  const [rows, setRows] = useState<P[]>([]);
  const [orig, setOrig] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    invalidate("ps-");   // these pages reload after every save, so the lists other pages keep in memory are refreshed too
    const { data, error } = await supabase.from("program_setup").select("name, active, conducted_by, fee, assignment, capabilities, internal_portal, note").order("name");
    if (error) setMsg(error.message);
    const list = (data ?? []) as P[];
    setRows(list);
    setOrig(Object.fromEntries(list.map((r) => [r.name, JSON.stringify(r)])));
  }, []);
  useEffect(() => { load(); }, [load]);

  const set = (name: string, p: Partial<P>) => setRows((rs) => rs.map((r) => (r.name === name ? { ...r, ...p } : r)));
  const dirty = rows.filter((r) => orig[r.name] !== JSON.stringify(r));

  const save = async () => {
    setBusy(true);
    let err: string | null = null;
    for (const r of dirty) {
      const { error } = await supabase.from("program_setup").update({ active: r.active, conducted_by: r.conducted_by, assignment: r.assignment, capabilities: r.capabilities, internal_portal: r.internal_portal }).eq("name", r.name);
      if (error) { err = error.message; break; }
    }
    setBusy(false);
    if (err) return setMsg(err);
    setMsg("Program setup saved.");
    load();
  };

  const card = (title: string, sub: string, by: string, cols: number) => {
    const list = rows.filter((r) => (r.conducted_by ?? "Per request") === by).sort((a, b) => grp(a.name) - grp(b.name) || (base(a.name) === base(b.name) ? Number(a.name !== base(a.name)) - Number(b.name !== base(b.name)) : 0));
    let last = -1;
    return (
      <div className="card tw">
        <CardH title={title} />
        <div className="sub" style={{ margin: "0 0 8px" }}>{sub}</div>
        <table className="mx">
          <thead>
            <tr><th>Program</th><th>Show in request form</th><th>Registration portal</th><th>Paid or free</th><th>Assignment</th><th>Can be assigned to (any one)</th>{cols > 7 && <th>Internal portal</th>}<th>Web update</th></tr>
          </thead>
          <tbody>
            {list.length === 0 && <tr><td colSpan={cols} className="sub">None.</td></tr>}
            {list.map((p) => {
              const g = grp(p.name);
              const header = g !== last;
              last = g;
              return (
                <Fragment key={p.name}>
                  {header && <tr className="gh"><td colSpan={cols}>{GROUPS[g]}</td></tr>}
                  <tr>
                    <td data-l="Program"><b>{p.name}</b>{p.note && <div className="sub">{p.note}</div>}</td>
                    <td data-l="Show in request form"><input type="checkbox" aria-label="Show in request form" checked={p.active} disabled={!ed} onChange={(e) => set(p.name, { active: e.target.checked })} /></td>
                    <td data-l="Registration portal">
                      <select aria-label="Registration portal" disabled={!ed} value={p.conducted_by ?? "Per request"}
                        onChange={(e) => set(p.name, { conducted_by: e.target.value, internal_portal: e.target.value === "Ashram" ? p.internal_portal !== false : p.internal_portal })}>
                        <option>Ashram</option><option>Centre</option><option>Per request</option>
                      </select>
                    </td>
                    <td data-l="Paid or free"><select disabled aria-label="Paid or free"><option>{p.fee}</option></select></td>
                    <td data-l="Assignment">
                      <select aria-label="Assignment" disabled={!ed} value={p.assignment ?? "Optional"} onChange={(e) => set(p.name, { assignment: e.target.value })}>
                        <option>Required</option><option>Optional</option><option>None</option>
                      </select>
                    </td>
                    <td data-l="Can be assigned to">
                      {CAPL.map((c) => (
                        <button key={c} type="button" className={`cap${has(p.capabilities, c) ? " on" : ""}`} disabled={!ed || p.assignment === "None"}
                          onClick={() => set(p.name, { capabilities: has(p.capabilities, c) ? p.capabilities.filter((x) => x.toLowerCase() !== c.toLowerCase()) : [...p.capabilities, c] })}>
                          {c}
                        </button>
                      ))}
                    </td>
                    {cols > 7 && <td data-l="Internal portal"><input type="checkbox" aria-label="Internal portal" checked={p.internal_portal} disabled={!ed} onChange={(e) => set(p.name, { internal_portal: e.target.checked })} /></td>}
                    <td data-l="Web update">{web(p)}</td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <SetPage title="Program setup" sub="How each program is handled: who registers people, paid or free, who can be assigned, and where it is web updated.">
      <div className="sub" style={{ padding: "0 2px" }}>{NOTE}</div>
      {ed ? (
        <div className="acts" style={{ justifyContent: "flex-end" }}>
          {dirty.length > 0 && <span className="sub">Unsaved changes</span>}
          <button disabled={busy || dirty.length === 0} onClick={save}>Save changes</button>
        </div>
      ) : (
        <div className="sub">You can see how each program is handled. Only an Admin can change it.</div>
      )}
      {msg && <div className="sub" role="status">{msg}</div>}
      {card("Registration by Ashram", "Web update ticks Accounts, Registration and Events for paid programs, and Registration and Events for free programs. Only the Internal portal is chosen here. After web update the program is published on our website.", "Ashram", 8)}
      {card("Registration by Centre", "Only the Internal portal applies. Ticked: Confirm publishes it on our website straight away. Unticked: Confirm completes it, with no web update.", "Centre", 8)}
      {card("Per request", "The scheduler decides for each request.", "Per request", 7)}
    </SetPage>
  );
}
