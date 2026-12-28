"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { PROGRAM_OFFERINGS } from "@/lib/scheduling";
import { DEFAULT_WINDOW, DEFAULT_NAME, defaultGroupName, isRepeated, MAX_DAYS, NAME_WORDS, newRule, ruleProblem, toDrafts, toSaved, WELCOME_WORDS, type RuleDraft } from "@/lib/waGroups";
import { CardH, SetPage } from "../../SetPage";
import { refused } from "../../waData";

type Draft = { rules: RuleDraft[]; days: string; template: string };

/** Which programs start a group, for how many days and how it is named; the days window and the welcome message (table wa_settings), with one Save. */
export default function MandalaSettingsPage() {
  const [d, setD] = useState<Draft | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [tried, setTried] = useState(false);   // Save was pressed with a row to fix
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void Promise.all([supabase.from("wa_settings").select("key, value"), supabase.rpc("mandala_program_choices")]).then(([s, c]) => {
      if (s.error) return setMsg(s.error.message);
      if (c.error) setMsg(c.error.message);
      const v = Object.fromEntries(((s.data ?? []) as { key: string; value: unknown }[]).map((x) => [x.key, x.value])), rules = toDrafts(v.mandala_programs);
      const list = ((c.data ?? []) as { name: string }[]).map((x) => x.name);
      // One switched off in Program setup stays in the list while a rule has it.
      setNames([...new Set([...list, ...rules.map((x) => x.program)])]);
      setD({ rules, days: String(Number(v.window_days) || DEFAULT_WINDOW), template: String(v.welcome_template ?? "") });
    });
  }, []);
  if (!d) return <SetPage title="Mandala" sub={msg ?? "Loading…"}>{null}</SetPage>;

  const set = (i: number, patch: Partial<RuleDraft>) => { setMsg(null); setD({ ...d, rules: d.rules.map((x, n) => (n === i ? { ...x, ...patch } : x)) }); };
  const row = (r: RuleDraft, i: number) => {
    // Shown right away for a repeat; what is still empty or wrong is said when Save is pressed.
    const id = `mr_${i}`, offers = PROGRAM_OFFERINGS[r.program] ?? [], bad = tried || isRepeated(d.rules, i) ? ruleProblem(d.rules, i) : null;
    return (
      <div key={i} className="wru">
        <div className="wrp"><label htmlFor={`${id}_p`}>Program</label><select id={`${id}_p`} value={r.program} onChange={(e) => set(i, { program: e.target.value, offering: "" })}><option value="">Choose the program</option>{names.map((n) => <option key={n}>{n}</option>)}</select></div>
        {offers.length > 0 && <div className="wro"><label htmlFor={`${id}_o`}>Offering</label><select id={`${id}_o`} value={r.offering} onChange={(e) => set(i, { offering: e.target.value })}><option value="">Any</option>{[...new Set([...offers, ...(r.offering ? [r.offering] : [])])].map((o) => <option key={o}>{o}</option>)}</select></div>}
        <div className="wrd"><label htmlFor={`${id}_d`}>Runs for (days)</label><input id={`${id}_d`} type="number" inputMode="numeric" min={1} max={MAX_DAYS} value={r.days} onChange={(e) => set(i, { days: e.target.value })} /></div>
        <div className="wrw"><label htmlFor={`${id}_w`}>Group name</label><input id={`${id}_w`} maxLength={80} placeholder={DEFAULT_NAME} value={r.name} onChange={(e) => set(i, { name: e.target.value })} /></div>
        <button type="button" className="o sm wrx" aria-label={`Remove ${r.program || "this rule"}`} onClick={() => { setMsg(null); setD({ ...d, rules: d.rules.filter((_, n) => n !== i) }); }}>Remove</button>
        <div className="wrk"><label htmlFor={`${id}_k`}>After the last day</label><select id={`${id}_k`} value={r.keep ? "keep" : "merge"} onChange={(e) => set(i, { keep: e.target.value === "keep" })}><option value="merge">Merge into the main group</option><option value="keep">The group stays</option></select></div>
        <div className="wrn sub">For example: {defaultGroupName({ centre: "Kollam", start_date: "2027-01-05", end_date: null }, r.name.trim() || undefined)}</div>
        {bad && <div className="wre" role="alert">{bad}</div>}
      </div>
    );
  };
  const save = async () => {
    const days = Number(d.days);
    if (!Number.isInteger(days) || days < 1 || days > 90) return setMsg("“Show programs that end within” must be a whole number of days, from 1 to 90.");
    const saved = toSaved(d.rules);
    setTried(!saved);
    if (!saved) return setMsg("Not saved. See the note under the rule.");
    if (!d.template.trim()) return setMsg("The welcome message is empty.");
    setBusy(true); setMsg(null);
    const res = await Promise.all(([["mandala_programs", saved], ["window_days", days], ["welcome_template", d.template]] as [string, unknown][]).map(([key, v]) => supabase.from("wa_settings").update({ value: v }).eq("key", key).select("key")));
    setBusy(false); setMsg(res.map((r) => r.error?.message ?? refused(r.data)).find(Boolean) ?? "Saved.");
  };
  return (
    <SetPage title="Mandala" sub="Which programs start a WhatsApp group, how long it runs, and the welcome message to the centre's coordinator.">
      <div className="card">
        <CardH title="Programs that start a WhatsApp group when they end" sub={`Filled in the group name: ${NAME_WORDS.map((w) => `{${w}}`).join(" ")}`} />
        {d.rules.length === 0 && <div className="sub">No program starts a group yet. Add a rule.</div>}
        {d.rules.map(row)}
        <div className="acts"><button type="button" className="o" onClick={() => { setMsg(null); setTried(false); setD({ ...d, rules: [...d.rules, newRule()] }); }}>Add rule</button></div>
      </div>
      <div className="card">
        <CardH title="Assigning and the welcome message" />
        <div className="f">
          <div><label htmlFor="ms_d">Show programs that end within (days)</label><input id="ms_d" inputMode="numeric" maxLength={2} value={d.days} onChange={(e) => setD({ ...d, days: e.target.value })} /></div>
        </div>
        <div><label className="lb" htmlFor="ms_t">Welcome message</label>
          <textarea id="ms_t" rows={7} maxLength={3000} value={d.template} onChange={(e) => setD({ ...d, template: e.target.value })} />
          <div className="sub">These words are filled in: {WELCOME_WORDS.map((w) => `{${w}}`).join(" ")}</div>
        </div>
        <div className="acts"><button disabled={busy} onClick={save}>Save</button>{msg && <span className="sub" role="status">{msg}</span>}</div>
      </div>
    </SetPage>
  );
}
