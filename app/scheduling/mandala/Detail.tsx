"use client";

import { useState } from "react";
import { daysOf, longDate, mergeTargets, monYY, placeLabel, programTitle, recipientsOf, ruleFor, runsFor, todayIst, type CentrePerson, type Coordinator, type Ishanga, type MandalaRule, type TaskItem, type WaGroup } from "@/lib/waGroups";
import { DetailBack } from "../useDetailScreen";
import Message, { type ContactsDraft } from "./Message";
import Supporters from "./Supporters";

type Props = {
  item: TaskItem; merging: boolean; busy: boolean; note: string | null; onBack: () => void; onSaved: () => Promise<void>;
  onChange: (g: WaGroup, patch: Partial<WaGroup>, done: string) => void; draft: ContactsDraft | undefined; onDraft: (d: ContactsDraft) => void;
  groups: WaGroup[]; ishangas: Ishanga[]; people: CentrePerson[]; coordinators: Coordinator[]; cityOf: Record<string, string>; districtOf: Record<string, string>; rules: MandalaRule[]; template: string;
};

/** The selected program: its header, then supporters and group name, the welcome message, and the contacts file. One that is due to merge
 *  has the merge instead. On a phone it is its own screen. */
export default function Detail({ item, merging, busy, note, onBack, onSaved, onChange, draft, onDraft, groups, ishangas, people, coordinators, cityOf, districtOf, rules, template }: Props) {
  const { program: p, group: g } = item;
  const [into, setInto] = useState("");
  const cityId = g?.city_id ?? cityOf[p.centre] ?? null, district = g?.district ?? districtOf[p.centre] ?? null;
  const end = p.end_date ?? p.start_date, runs = runsFor(rules, p);
  const dates = p.start_date && end && p.start_date !== end ? `${longDate(p.start_date)} to ${longDate(end)}` : longDate(end);
  const targets = merging ? mergeTargets({ centre: p.centre, district }, groups) : [];
  const to = targets.some((t) => t.id === into) ? into : targets[0]?.id ?? "";
  const ready = !!g && (p.supporter_ids ?? []).length > 0;

  return (
    <div className={`card wmd${ready && !merging ? " bar3" : ""}`}>
      <div className="wmh1"><DetailBack onBack={onBack} />
        <div><h2>{placeLabel(p)} · {programTitle(p)}</h2>
          <div className="sub">{[dates, `Main Ishanga: ${p.main_name?.trim() || "not decided"}`, item.line, item.line.includes(runs) ? "" : runs, g ? `${g.members} members` : ""].filter(Boolean).join(" · ")}</div></div>
      </div>
      {note && <div className="sub" role="status">{note}</div>}
      {merging && g ? (
        <section className="wms"><h3>Merge into the main group</h3>
          {targets.length === 0 ? <div className="sub">No running Meditators group in {district ?? p.centre}.</div> : (
            <div className="wmn"><select aria-label={`Merge ${g.name} into`} value={to} onChange={(e) => setInto(e.target.value)}>{targets.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.members})</option>)}</select>
              <button type="button" disabled={busy} onClick={() => onChange(g, { state: "merged", merged_on: todayIst(), merge_into: to }, `“${g.name}” is marked merged.`)}>Mark merged</button></div>
          )}
        </section>
      ) : <>
        <Supporters program={p} group={g} ishangas={ishangas} cityId={cityId} district={district} nameFormat={ruleFor(rules, p.program_name, p.offerings)?.name} onSaved={onSaved} />
        {ready ? (
          <Message program={p} group={g} template={template} days={daysOf(rules, p)} recipients={recipientsOf(people, coordinators, cityId)} busy={busy}
            draft={draft ?? { text: "", prefix: `${p.centre} ${monYY(end)}` }} onDraft={onDraft}
            onSent={(at) => onChange(g, { welcome_sent_at: at }, `The message of “${g.name}” is marked ${at ? "sent" : "not sent"}.`)} />
        ) : <section className="wms wmoff"><h3>Welcome message</h3><h3>Contacts file</h3><div>Save the supporters first</div></section>}
      </>}
    </div>
  );
}
