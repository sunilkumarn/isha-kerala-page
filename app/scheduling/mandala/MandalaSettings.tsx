"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { WELCOME_WORDS } from "@/lib/waGroups";
import { CardH } from "../SetPage";
import { refused } from "../waData";

export type WaSettings = { programs: string[]; days: number; template: string };

/** Which programs create a mandala group, the days window and the welcome message, with one Save (table wa_settings). */
export default function MandalaSettings({ value, choices, onSaved }: { value: WaSettings; choices: string[]; onSaved: () => Promise<void> }) {
  const [d, setD] = useState({ programs: value.programs, days: String(value.days), template: value.template });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const names = [...choices, ...value.programs.filter((x) => !choices.includes(x))];   // one switched off in Program setup stays visible, so it can be unticked
  const save = async () => {
    const days = Number(d.days);
    if (!Number.isInteger(days) || days < 1 || days > 90) return setMsg("The days must be a whole number from 1 to 90.");
    if (!d.template.trim()) return setMsg("The welcome message is empty.");
    setBusy(true); setMsg(null);
    const res = await Promise.all(([["mandala_programs", d.programs], ["window_days", days], ["welcome_template", d.template]] as [string, unknown][]).map(([key, v]) => supabase.from("wa_settings").update({ value: v }).eq("key", key).select("key")));
    const bad = res.map((r) => r.error?.message ?? refused(r.data)).find(Boolean);
    if (!bad) await onSaved();
    setBusy(false); setMsg(bad ?? "Saved.");
  };
  return (
    <div className="card">
      <CardH title="Settings" />
      <div><b>Programs that create a mandala group</b>
        {names.length === 0 ? <div className="sub">The list of programs could not be loaded. Run sql/193, then reload this page.</div> : (
          <div className="wpk">{names.map((n) => <label key={n}><input type="checkbox" checked={d.programs.includes(n)} onChange={(e) => setD({ ...d, programs: e.target.checked ? [...d.programs, n] : d.programs.filter((x) => x !== n) })} />{n}</label>)}</div>
        )}
      </div>
      <div className="f">
        <div><label htmlFor="ms_d">Show programs that end within (days)</label><input id="ms_d" inputMode="numeric" maxLength={2} value={d.days} onChange={(e) => setD({ ...d, days: e.target.value })} /></div>
      </div>
      <div><label className="lb" htmlFor="ms_t">Welcome message</label>
        <textarea id="ms_t" rows={7} maxLength={3000} value={d.template} onChange={(e) => setD({ ...d, template: e.target.value })} />
        <div className="sub">These words are filled in: {WELCOME_WORDS.map((w) => `{${w}}`).join(" ")}</div>
      </div>
      <div className="acts"><button disabled={busy} onClick={save}>Save settings</button>{msg && <span className="sub" role="status">{msg}</span>}</div>
    </div>
  );
}
