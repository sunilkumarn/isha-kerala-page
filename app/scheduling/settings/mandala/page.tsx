"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { PROGRAM_OFFERINGS } from "@/lib/scheduling";
import { DEFAULT_WINDOW, hasChoice, readChoices, setChoice, WELCOME_WORDS, type MandalaChoice } from "@/lib/waGroups";
import { CardH, SetPage } from "../../SetPage";
import { refused } from "../../waData";

type Draft = { programs: MandalaChoice[]; days: string; template: string };

/** Which programs create a mandala group, the days window and the welcome message (table wa_settings), with one Save. */
export default function MandalaSettingsPage() {
  const [d, setD] = useState<Draft | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void Promise.all([supabase.from("wa_settings").select("key, value"), supabase.rpc("mandala_program_choices")]).then(([s, c]) => {
      if (s.error) return setMsg(s.error.message);
      if (c.error) setMsg(c.error.message);
      const v = Object.fromEntries(((s.data ?? []) as { key: string; value: unknown }[]).map((x) => [x.key, x.value])), programs = readChoices(v.mandala_programs);
      const list = ((c.data ?? []) as { name: string }[]).map((x) => x.name);
      // One switched off in Program setup stays visible while it is ticked, so it can be unticked.
      setNames([...new Set([...list, ...programs.map((x) => (typeof x === "string" ? x : x.program))])]);
      setD({ programs, days: String(Number(v.window_days) || DEFAULT_WINDOW), template: String(v.welcome_template ?? "") });
    });
  }, []);
  if (!d) return <SetPage title="Mandala" sub={msg ?? "Loading…"}>{null}</SetPage>;

  const tick = (on: boolean, program: string, offering?: string) => setD({ ...d, programs: setChoice(d.programs, on, program, offering) });
  const save = async () => {
    const days = Number(d.days);
    if (!Number.isInteger(days) || days < 1 || days > 90) return setMsg("The days must be a whole number from 1 to 90.");
    if (!d.template.trim()) return setMsg("The welcome message is empty.");
    setBusy(true); setMsg(null);
    const res = await Promise.all(([["mandala_programs", d.programs], ["window_days", days], ["welcome_template", d.template]] as [string, unknown][]).map(([key, v]) => supabase.from("wa_settings").update({ value: v }).eq("key", key).select("key")));
    setBusy(false); setMsg(res.map((r) => r.error?.message ?? refused(r.data)).find(Boolean) ?? "Saved.");
  };
  return (
    <SetPage title="Mandala" sub="Which programs create a 40-day mandala group, and the message to the group's point of contact.">
      <div className="card">
        <CardH title="Programs that create a mandala group" />
        <div className="wpk">
          {names.map((n) => {
            const all = hasChoice(d.programs, n);
            return (
              <div key={n}>
                <label><input type="checkbox" checked={all} onChange={(e) => tick(e.target.checked, n)} />{n}</label>
                {/* the whole program covers its offerings; one of them can be ticked alone */}
                {(PROGRAM_OFFERINGS[n] ?? []).map((o) => <label key={o} className="wpo"><input type="checkbox" disabled={all} checked={all || hasChoice(d.programs, n, o)} onChange={(e) => tick(e.target.checked, n, o)} />{o}</label>)}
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
