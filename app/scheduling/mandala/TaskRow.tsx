"use client";

import { useState } from "react";
import { baseName } from "@/lib/scheduling";
import { contactOf, daysOf, longDate, mergeTargets, placeLabel, programTitle, ruleFor, showPhone, supporterLabels, todayIst, type Coordinator, type Ishanga, type MandalaRule, type MandalaTask, type TaskItem, type WaGroup } from "@/lib/waGroups";
import { dateLines } from "../communication/CommRow";
import { Ic } from "../Icons";
import { PK } from "../RowCard";
import AssignPanel from "./AssignPanel";
import CreateGroup from "./CreateGroup";
import Welcome, { useWelcome } from "./Welcome";

type Props = {
  item: TaskItem; task: MandalaTask; assigned?: boolean; open: boolean; phone: boolean; busy: boolean; onToggle: () => void; onSaved: () => Promise<void>;
  onChange: (g: WaGroup, patch: Partial<WaGroup>, done: string) => void;
  groups: WaGroup[]; ishangas: Ishanga[]; coordinators: Coordinator[]; cityOf: Record<string, string>; districtOf: Record<string, string>; rules: MandalaRule[]; template: string;
};

/** One program on Mandala Home, as a request row: its end date, place and program on one line, and the task as its button. The details open
 *  when the row is tapped. On a phone the row keeps one button and the others are in the details. */
export default function TaskRow({ item, task, assigned = false, open, phone, busy, onToggle, onSaved, onChange, groups, ishangas, coordinators, cityOf, districtOf, rules, template }: Props) {
  const { program: p, group: g } = item;
  const [into, setInto] = useState("");
  const [edit, setEdit] = useState(false);
  const cityId = g?.city_id ?? cityOf[p.centre] ?? null, contact = contactOf(coordinators, cityId, g?.contact_email);
  const w = useWelcome(p, g, template, daysOf(rules, p), contact), word = ruleFor(rules, p.program_name, p.offerings)?.word;
  const end = p.end_date ?? p.start_date, [d1, d2] = dateLines(end, end), place = placeLabel(p);
  const district = g?.district ?? districtOf[p.centre] ?? null;
  const targets = task === "merge" ? mergeTargets({ centre: p.centre, district }, groups) : [];
  const to = targets.some((t) => t.id === into) ? into : targets[0]?.id ?? "";

  const opener = (long: string, short: string) => <button type="button" className={`cma${open ? "" : " cmdel"}`} aria-expanded={open} onClick={onToggle}>{open ? "Close" : phone ? short : long}</button>;
  const toContacts = () => { if (!open) onToggle(); setTimeout(() => document.getElementById(`${w.id}_t`)?.focus(), 60); };
  // cls: the row's button style, or the plain page buttons inside the details
  const sendB = (cls?: string) => <button type="button" className={cls} onClick={w.wa ? w.send : () => { if (!open) onToggle(); }} disabled={open && !w.wa}>{phone && cls ? "Send" : "Send on WhatsApp"}</button>;
  const fileB = (cls: string) => <button type="button" className={cls} onClick={w.file ? w.download : toContacts}>Download contacts (.vcf)</button>;
  const sentB = (cls: string) => <button type="button" className={cls} disabled={busy} onClick={() => onChange(g!, { welcome_sent_at: new Date().toISOString() }, `The message of “${g!.name}” is marked sent.`)}>Mark sent</button>;
  const mergeSel = <select aria-label={`Merge ${g?.name} into`} value={to} onChange={(e) => setInto(e.target.value)}>{targets.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.members})</option>)}</select>;
  const mergeB = (cls?: string) => <button type="button" className={cls} disabled={busy} onClick={() => onChange(g!, { state: "merged", merged_on: todayIst(), merge_into: to }, `“${g!.name}” is marked merged.`)}>Mark merged</button>;

  const acts = assigned ? opener("Change", "Change")
    : task === "assign" ? opener("Assign and message", "Assign")
    : task === "create" || (task === "running" && !g) ? opener("Create group", "Create")
    : task === "welcome" ? (phone ? sendB("cma cmsend") : <>{sendB("cma cmsend")}{fileB("cma")}{sentB("cma")}</>)
    : task === "merge" ? (phone ? opener("Merge", "Merge") : targets.length > 0 ? <>{mergeSel}{mergeB("cma cmdel")}</> : null)
    : null;

  const sent = g?.welcome_sent_at ? <div className="sub">Welcome message sent on {longDate(todayIst(Date.parse(g.welcome_sent_at)))} <button type="button" className="wgb" disabled={busy} onClick={() => onChange(g, { welcome_sent_at: null }, `The message of “${g.name}” is marked not sent.`)}>Undo</button></div> : null;
  const panel = <AssignPanel program={p} group={g} ishangas={ishangas} coordinators={coordinators} cityId={cityId} districtOf={districtOf} word={word} onSaved={onSaved} />;
  const status = item.waiting ? <span className="cmck"><Ic n="clock" />{item.line}</span> : item.line;
  const details = (
    <div className="cmpv">
      {phone && <div className="sub">{programTitle(p)} · {status}</div>}
      <div className="sub">
        {[phone && place !== p.centre ? place : "", p.start_date && end && p.start_date !== end ? `${longDate(p.start_date)} to ${longDate(end)}` : longDate(end), `Main Ishanga: ${p.main_name?.trim() || "not decided"}`, p.supporter_ids?.length ? `Supporting: ${supporterLabels(p, ishangas).join(", ")}` : ""].filter(Boolean).join(" · ")}
        {g && <div>{g.name} · {g.members} members · Point of contact: {contact ? [contact.full_name?.trim() || "Name not in Team", showPhone(contact.phone)].filter(Boolean).join(", ") : "the centre has no coordinator yet"}</div>}
      </div>
      {task === "merge" && (targets.length === 0 ? <div className="sub">No running Meditators group in {district ?? p.centre}.</div> : phone && <div className="acts">{mergeSel}{mergeB()}</div>)}
      {!g && task !== "assign" && <CreateGroup program={p} coordinators={coordinators} cityId={cityId} district={district} word={word} onSaved={onSaved} />}
      {task === "assign" && panel}
      {g && sent}
      {g && (task === "assign" || task === "welcome") && <Welcome w={w}>{(task === "assign" || phone) && <>{w.wa && sendB()}{fileB("o")}{!g.welcome_sent_at && sentB("o")}</>}</Welcome>}
      {g && (task === "welcome" || task === "running") && <>
        <div><button type="button" className="wgb" aria-expanded={edit} onClick={() => setEdit(!edit)}>{edit ? "Close" : "Change supporters or point of contact"}</button></div>
        {edit && panel}
      </>}
    </div>
  );
  return (
    <div className={`rq cmp cmrow ${PK[baseName(p.program_name)] ?? "IE"}${open ? " wop" : ""}`}>
      <div className="cmgrid wag">
        <div className="cmdate"><b>{d1}</b><span>{d2}</span></div>
        <div className="cmmid" role="button" tabIndex={0} aria-expanded={open} onClick={onToggle} onKeyDown={(e) => { if (e.key === "Enter") onToggle(); }}>
          <div className="wal"><b>{place}</b><span className="cmpr"><i aria-hidden="true" />{programTitle(p)}</span><span className="cmsl">{status}</span></div>
        </div>
        {acts ? <div className="cmact">{acts}</div> : phone && <div className="cmsl">{status}</div>}
      </div>
      {open && details}
    </div>
  );
}
