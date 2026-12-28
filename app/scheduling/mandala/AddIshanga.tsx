"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { filterIshangas, ishangaLabel, type Ishanga } from "@/lib/waGroups";

/** The search dialog behind "Add Ishanga" (a bottom sheet on phones). A tick is a choice right away; Done only closes it, and Save is on the panel. */
export default function AddIshanga({ choices, chosen, onChange, onDone }: { choices: Ishanga[]; chosen: string[]; onChange: (ids: string[]) => void; onDone: () => void }) {
  const [q, setQ] = useState("");
  const list = filterIshangas(choices, q);
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === "Escape") onDone(); }; document.addEventListener("keydown", f); return () => document.removeEventListener("keydown", f); }, [onDone]);
  // In the page's root: inside the phone's detail screen it would open under the top bar.
  return createPortal(
    <div className="slx-ov wmo" role="dialog" aria-modal="true" aria-label="Add Ishanga" onClick={onDone}>
      <div className="slx-dg" onClick={(e) => e.stopPropagation()}>
        <h2>Add Ishanga</h2>
        <input autoFocus placeholder="Search a name or centre" aria-label="Search a name or centre" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="wsl" role="group" aria-label="Ishangas">
          {list.map((t) => <label key={t.id}><input type="checkbox" checked={chosen.includes(t.id)} onChange={(e) => onChange(e.target.checked ? [...chosen, t.id] : chosen.filter((x) => x !== t.id))} /><span>{ishangaLabel(t)}</span></label>)}
          {list.length === 0 && <div className="sub">No Ishanga matches.</div>}
        </div>
        <div className="wmof"><span className="sub">{chosen.length} chosen</span><button type="button" onClick={onDone}>Done</button></div>
      </div>
    </div>, document.querySelector(".sch") ?? document.body);
}
