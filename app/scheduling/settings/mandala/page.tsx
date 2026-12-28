"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { PROGRAM_OFFERINGS } from "@/lib/scheduling";
import { DEFAULT_DAYS, DEFAULT_WINDOW, DEFAULT_WORD, findRule, MAX_DAYS, parseDays, readRules, setRule, WELCOME_WORDS } from "@/lib/waGroups";
import { CardH, SetPage } from "../../SetPage";
import { refused } from "../../waData";

type RuleDraft = { program: string; offering?: string; days: string; word: string };   // days as typed
type Draft = { rules: RuleDraft[]; days: string; template: string };

/** Which programs start a group, for how many days and with which word in its name; the days window and the welcome message (table wa_settings), with one Save. */
export default function MandalaSettingsPage() {
  const [d, setD] = useState<Draft | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void Promise.all([supabase.from("wa_settings").select("key, value"), supabase.rpc("mandala_program_choices")]).then(([s, c]) => {
      if (s.error) return setMsg(s.error.message);
      if (c.error) setMsg(c.error.message);
      const v = Object.fromEntries(((s.data ?? []) as { key: string; value: unknown }[]).map((x) => [x.key, x.value])), rules = readRules(v.mandala_programs).map((r) => ({ ...r, days: String(r.days) }));
      const list = ((c.data ?? []) as { name: string }[]).map((x) => x.name);
      // One switched off in Program setup stays visible while it is ticked, so it can be unticked.
      setNames([...new Set([...list, ...rules.map((x) => x.program)])]);
      setD({ rules, days: String(Number(v.window_days) || DEFAULT_WINDOW), template: String(v.welcome_template ?? "") });
    });
  }, []);
  if (!d) return <SetPage title="Mandala" sub={msg ?? "Loading…"}>{null}</SetPage>;

  const tick = (on: boolean, program: string, offering?: string) => setD({ ...d, rules: setRule(d.rules, on, { program, ...(offering ? { offering } : {}), days: String(DEFAULT_DAYS), word: DEFAULT_WORD }) });
  const title = (r: RuleDraft) => r.offering ?? r.program;
  // A ticked rule's own length and word, right under it.
  const fields = (r: RuleDraft | undefined) => {
    if (!r) return null;
    const id = `mr_${[r.program, r.offering].join("_").replace(/\W+/g, "_")}`, set = (patch: Partial<RuleDraft>) => setD({ ...d, rules: d.rules.map((x) => (x === r ? { ...x, ...patch } : x)) });
    return (
      <div className={`wpr${r.offering ? " wpo" : ""}`}>
        <div><label htmlFor={`${id}_d`}>Group runs for (days)</label><input id={`${id}_d`} type="number" inputMode="numeric" min={1} max={MAX_DAYS} value={r.days} onChange={(e) => set({ days: e.target.value })} /></div>
        <div><label htmlFor={`${id}_w`}>Group name word</label><input id={`${id}_w`} maxLength={30} placeholder={DEFAULT_WORD} value={r.word} onChange={(e) => set({ word: e.target.value })} /></div>
      </div>
    );
  };
  const save = async () => {
    const days = Number(d.days);
    if (!Number.isInteger(days) || days < 1 || days > 90) return setMsg("“Show programs that end within” must be a whole number of days, from 1 to 90.");
    const wrong = d.rules.find((r) => parseDays(r.days) === null);
    if (wrong) return setMsg(`“${title(wrong)}”: the group runs for a whole number of days, from 1 to ${MAX_DAYS}.`);
    if (!d.template.trim()) return setMsg("The welcome message is empty.");
    setBusy(true); setMsg(null);
    const res = await Promise.all(([["mandala_programs", d.rules.map((r) => ({ ...r, days: parseDays(r.days), word: r.word.trim() || DEFAULT_WORD }))], ["window_days", days], ["welcome_template", d.template]] as [string, unknown][]).map(([key, v]) => supabase.from("wa_settings").update({ value: v }).eq("key", key).select("key")));
    setBusy(false); setMsg(res.map((r) => r.error?.message ?? refused(r.data)).find(Boolean) ?? "Saved.");
  };
  return (
    <SetPage title="Mandala" sub="Which programs start a WhatsApp group, how long it runs, and the message to the group's point of contact.">
      <div className="card">
        <CardH title="Programs that start a WhatsApp group when they end" sub="Group name: centre, word, month and year" />
        <div className="wpk">
          {names.map((n) => {
            const whole = findRule(d.rules, n), all = !!whole;
            return (
              <div key={n}>
                <label><input type="checkbox" checked={all} onChange={(e) => tick(e.target.checked, n)} />{n}</label>
                {fields(whole)}
                {/* the whole program covers its offerings; one of them can be ticked alone */}
                {(PROGRAM_OFFERINGS[n] ?? []).map((o) => {
                  const one = findRule(d.rules, n, o);
                  return <div key={o}><label className="wpo"><input type="checkbox" disabled={all} checked={all || !!one} onChange={(e) => tick(e.target.checked, n, o)} />{o}</label>{fields(one)}</div>;
                })}
              </div>
            );
          })}
        </div>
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
