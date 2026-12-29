"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { canPlanFor, daysBetween, isoAddDays } from "@/lib/scheduling";
import { invalidate } from "@/lib/refcache";
import {
  blockPeople, groupHistory, historyWordsOf, isTravelDay, personNotes, rangeWords, removePayload, savePayload, showsVolunteers, volunteerBody,
  type Block, type DayHistory, type DayRef, type ProgramForm,
} from "@/lib/ishangaSheet";
import type { CalVolunteer, CalendarData } from "@/lib/calendarData";
import { useMe } from "./MeContext";

const SW = ["#D9EAD3", "#FFD6A5", "#D9CCF5", "#D4F1F0", "#F5C6D0", "#FFE59A", "#C9D8F5", "#E8D5C4"];
const KINDS = [["c", "Centre"], ["r", "Central"], ["o", "Own time"]] as const;
const ini = (n: string) => n.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
const when = (at: string | number) => new Date(at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** What the sheet opens on: a program, or an empty form for these Ishangas and dates. */
export type SheetStart = { block: Block } | { block: null; people: string[]; start: string; end: string };

/** The one edit sheet of the Ishanga calendar and the Program calendar: a program's dates, label, place, organisation, Ishangas and (when its label
 *  allows) volunteers, removing it, and its history. A program from a request keeps its dates, place and Ishangas in the request.
 *  Each save is one database call (calendar_save, SQL 202): all of it, or nothing. */
export default function ProgramSheet({ data, open, canPlan, programsOnly, onClose, onSaved, onRequest, onVolunteer }: {
  data: CalendarData; open: SheetStart; canPlan: boolean; onClose: () => void; onSaved: (msg: string) => void; onRequest?: (id: string) => void;
  /** On the Program calendar: only labels marked as programs can be chosen, so what is saved there is also seen there. */
  programsOnly?: boolean;
  /** Someone added to the volunteers from here: they are in the pool at once, also when the program is not saved. */
  onVolunteer: (v: CalVolunteer) => void;
}) {
  const me = useMe();
  const b = open.block;
  const byId = useMemo(() => new Map(data.labels.map((l) => [l.id, l])), [data.labels]);
  const [f, setF] = useState<ProgramForm>(() => b
    ? { labelId: b.labelId, label: b.label, title: b.labelId ? "" : b.label, place: b.place, organisation: b.organisation, start: b.start, end: b.end, status: b.status, people: blockPeople(b), volunteers: b.volunteers }
    : { labelId: null, label: "", title: "", place: "", organisation: "", start: open.start, end: open.end, status: "Planned", people: open.people, volunteers: [] });
  const [grp, setGrp] = useState<string>(() => (b?.labelId && byId.get(b.labelId)?.kind) || "c");
  const [own, setOwn] = useState<{ name: string; colour: string; show: boolean } | null>(null);
  const [touched, setTouched] = useState(!!b || (!b && open.start !== open.end));
  const [q, setQ] = useState(""), [vq, setVq] = useState("");
  const [adding, setAdding] = useState(!b && !open.people.length && !(data.noOneOk && programsOnly)), [addV, setAddV] = useState(false);
  const [nv, setNv] = useState<{ name: string; phone: string; err: string } | null>(null);   // a new volunteer, typed here
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const [hist, setHist] = useState<DayHistory[] | null>(null), [allHist, setAllHist] = useState(false);

  const okFor = (id: string) => { const t = data.teachers.find((x) => x.id === id); return canPlan && (t ? canPlanFor(me, t) : !!me?.roles.includes("admin")); };
  const fromReq = b?.src === "request";
  const others = b && !fromReq ? blockPeople(b).filter((id) => !okFor(id)) : [];
  const ro = !canPlan || others.length > 0;        // may not change it at all
  const fixed = ro || fromReq;                     // dates, label, place and Ishangas
  const label = f.labelId ? byId.get(f.labelId) : undefined;
  const nameOf = (id: string) => data.names.get(id) ?? "An Ishanga";
  const volOf = (id: string) => data.volunteers.find((v) => v.id === id)?.name ?? "A volunteer";
  const showVols = !own && showsVolunteers(label);

  // Only a program is on the Program calendar. Anything else (a break, volunteering) is seen through its Ishangas alone, so it needs one.
  const nm = own?.name.trim() ?? "", had = nm ? data.labels.find((l) => l.name.toLowerCase() === nm.toLowerCase()) : undefined;   // a name that is already a label uses that label
  const isProg = own ? !data.flagged || (had ? !!had.isProgram : own.show) : label ? !data.flagged || !!label.isProgram : !f.title && (!!programsOnly || !data.flagged), noOneOk = data.noOneOk && isProg;
  const choices = data.labels.filter((l) => !programsOnly || !data.flagged || l.isProgram || l.id === b?.labelId), kinds = KINDS.filter(([k]) => choices.some((l) => l.kind === k));

  useEffect(() => {
    let live = true;
    const people = b ? blockPeople(b) : f.people;
    const from = b ? b.start : f.start, to = b ? b.end : f.end;
    const parts = [...(b?.programId ? [`program_id.eq.${b.programId}`] : []), ...(people.length ? [`and(teacher_id.in.(${people.join(",")}),entry_date.gte.${from},entry_date.lte.${to})`] : [])];
    if (!parts.length) { setHist([]); return; }
    supabase.from("ishanga_calendar_history").select("at, teacher_id, volunteer_id, entry_date, kind, source, by_name, old_program, new_program, old_place, new_place, old_organisation, new_organisation")
      .or(parts.join(",")).order("at", { ascending: false }).limit(500).then(({ data: d }) => { if (live) setHist((d ?? []) as DayHistory[]); });
    return () => { live = false; };
    // In an empty form the people and dates are chosen here, so it is read again for them (for what was removed there).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, b ? [] : [f.people.join(), f.start, f.end]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); onClose(); } };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  // The days here that no longer follow the sheet: edited ones of this program, and ones the app left blank (also under a new program).
  const { away, waiting } = useMemo(() => {
    const out: DayRef[] = [], wait: DayRef[] = [];
    data.rows.forEach((r) => {
      const blank = !r.program_text.trim() && !r.place_text.trim();
      const mine = b ? b.members.some((m) => m.teacher_id === r.teacher_id && (m.src === "sheet" || blank) && m.days.includes(r.entry_date)) || (blank && !!r.program_id && r.program_id === b.programId)
        : f.people.includes(r.teacher_id) && r.entry_date >= f.start && r.entry_date <= f.end && blank;
      if (!mine) return;
      if (r.edited_in_app) out.push({ teacher_id: r.teacher_id, entry_date: r.entry_date });
      else if (r.edited_at && (!data.lastSync || r.edited_at > data.lastSync)) wait.push({ teacher_id: r.teacher_id, entry_date: r.entry_date });
    });
    return { away: out, waiting: wait };
  }, [b, data.rows, data.lastSync, f.people, f.start, f.end]);
  const awayWords = () => { const ds = away.map((x) => x.entry_date).sort(); return `${Array.from(new Set(away.map((x) => x.teacher_id))).map(nameOf).join(", ")}, ${rangeWords(ds[0], ds[ds.length - 1])}`; };
  const blankOnly = away.length > 0 && away.every((x) => !data.rows.get(`${x.teacher_id}|${x.entry_date}`)?.program_text.trim() && !data.rows.get(`${x.teacher_id}|${x.entry_date}`)?.place_text.trim());
  const took = blankOnly ? hist?.find((h) => h.kind === "removed" && h.source === "app" && away.some((x) => x.teacher_id === h.teacher_id && x.entry_date === h.entry_date)) : undefined;

  const done = (m: string) => { invalidate("teachers-", "plan-labels"); onSaved(m); };
  const call = async (fn: "calendar_save" | "calendar_remove" | "calendar_follow_sheet", p: unknown) => {
    const r = await supabase.rpc(fn, { p });
    if (r.error) { setErr(r.error.message); return false; }
    return true;
  };
  const log = (kind: string, text: string) => supabase.from("plan_log").insert({ by_email: me?.email, kind, text });
  const follow = async () => {
    if (!window.confirm(`Use the sheet again for ${awayWords()}?\n\nThe next Sync now fills these days from the sheet. Until then they stay as they are.`)) return;
    setBusy(true); setErr("");
    if (await call("calendar_follow_sheet", away)) done("These days follow the sheet from the next sync.");
    setBusy(false);
  };

  const save = async () => {
    setErr("");
    if (showVols && nv) return setErr("Add the new volunteer first, or cancel it.");
    if (!fromReq && !own && !f.labelId && !f.title.trim()) return setErr("Choose a program first.");
    if (own && !own.name.trim()) return setErr("Type a name for the program.");
    const noOne = !fromReq && !f.people.length && !(showVols && f.volunteers?.length);
    if (!fromReq && !isProg && !f.people.length) return setErr("Choose at least one Ishanga.");
    if (noOne && noOneOk && f.status === "Confirmed") return setErr("Choose who is on it before confirming, or save it as Planned.");
    if (noOne && !noOneOk) return setErr(showVols ? "Choose at least one Ishanga or volunteer." : "Choose at least one Ishanga.");
    if (daysBetween(f.start, f.end) > 60) return setErr("A program longer than 60 days? Please check the dates.");
    const form: ProgramForm = { ...f, volunteers: showVols ? f.volunteers : null };
    const release: string[] = [];
    if (!fromReq) {
      // Someone already in an app plan is released from it, as before; on a centre's request the person decides. Travel days and the sheet never count.
      const moved = !b || b.start !== f.start || b.end !== f.end;
      const clash: string[] = [];
      for (const id of f.people.filter((x) => moved || !blockPeople(b!).includes(x))) for (const x of data.blocks) {
        if (x.key === b?.key) continue;
        for (const m of x.members) {
          if (m.teacher_id !== id || m.src === "sheet" || !m.days.some((d) => d >= f.start && d <= f.end && !isTravelDay(x, d))) continue;
          if (m.src === "app") release.push(m.planId!); else clash.push(`${nameOf(id)} is on ${[x.label, x.shown].filter(Boolean).join(", ")} (${rangeWords(x.start, x.end)}), a centre's request.`);
        }
      }
      if (clash.length && !window.confirm(`${clash.join("\n")}\n\nAdd them here anyway?`)) return;
      if (release.length && !window.confirm("Someone you chose is already planned on these dates.\n\nRelease them from it and save this program?\nDo this only after agreeing it with the scheduling admin.")) return;
    }
    if (had && programsOnly && data.flagged && !had.isProgram) return setErr(`“${had.name}” is not marked as a program in Settings, Plan labels.`);
    setBusy(true);
    if (own) {
      let id = had?.id, name = had?.name ?? nm;
      if (!id) {
        const r = await supabase.from("plan_labels").insert({ label: nm, colour: own.colour, kind: grp, default_days: null, ...(data.flagged ? { is_program: isProg } : {}) }).select("id, label").single();
        if (r.error) { setErr(r.error.message); return setBusy(false); }
        id = r.data.id as string; name = r.data.label as string;
      }
      form.labelId = id; form.label = name;
    }
    const { payload, replaces } = savePayload({ block: b, form, rows: data.rows, ctx: data.ctx });
    if (replaces.length && !window.confirm(`The sheet has something else on these days:\n\n${replaces.slice(0, 8).map((x) => `${nameOf(x.teacher_id)}, ${rangeWords(x.entry_date, x.entry_date)}: ${x.was}`).join("\n")}${replaces.length > 8 ? `\nand ${replaces.length - 8} more` : ""}\n\nReplace it with this program?`)) return setBusy(false);
    payload.drop_plans = Array.from(new Set([...payload.drop_plans, ...release]));
    if (await call("calendar_save", payload)) {
      const at = [form.label || form.title, form.place].filter(Boolean).join(" at "), who = [...form.people.map(nameOf), ...(form.volunteers ?? []).map(volOf)].join(", ");
      await log(b ? "e" : form.status === "Confirmed" ? "a" : "p", `${b ? "Updated" : form.status === "Confirmed" ? "Confirmed" : "Planned"} ${at}${who ? ` for ${who}` : ""}, ${rangeWords(form.start, form.end)}.`);
      done(own && data.flagged && programsOnly && !isProg ? "Saved. It is on the Ishanga calendar only." : noOne ? "Saved. It is on the Program calendar, with no one assigned yet." : "Saved. The calendar is up to date.");
    }
    setBusy(false);
  };
  const remove = async () => {
    if (!b || !window.confirm(`Remove ${b.label}${b.shown ? ` at ${b.shown}` : ""}, ${rangeWords(b.start, b.end)}, for everyone on it?`)) return;
    setBusy(true); setErr("");
    if (await call("calendar_remove", removePayload(b))) { await log("r", `Removed ${[b.label, b.shown].filter(Boolean).join(" at ")}, ${rangeWords(b.start, b.end)}${b.members.length ? `, for ${blockPeople(b).map(nameOf).join(", ")}` : ""}.`); done("Removed."); }
    setBusy(false);
  };

  const pick = (id: string) => {
    const l = byId.get(id)!;
    setOwn(null);
    setF({ ...f, labelId: id, label: l.name, title: "", end: !touched ? isoAddDays(f.start, (l.days || 1) - 1) : f.end });
  };
  const dates = (start: string, end: string) => { setTouched(true); setF({ ...f, start, end: end < start ? start : end }); };
  const notes = (who: { teacher?: string; volunteer?: string }) => personNotes(data.blocks, who, f.start, f.end, b?.key);
  const people = data.teachers.filter((t) => !f.people.includes(t.id) && t.name.toLowerCase().includes(q.trim().toLowerCase())).map((t) => ({ t, n: notes({ teacher: t.id }) })).sort((x, y) => Number(!!x.n.length) - Number(!!y.n.length));
  const vols = data.volunteers.filter((v) => v.active && !f.volunteers?.includes(v.id) && v.name.toLowerCase().includes(vq.trim().toLowerCase())).map((v) => ({ v, n: notes({ volunteer: v.id }) }));
  // A name nobody in the pool has can be added from here. Someone inactive with that name is made active again instead of being added twice.
  const typed = vq.replace(/\s+/g, " ").trim(), same = typed ? data.volunteers.filter((v) => v.name.toLowerCase() === typed.toLowerCase()) : [];
  const asleep = same.length && !same.some((v) => v.active) ? same[0] : null;
  const put = (v: CalVolunteer) => { onVolunteer(v); setF((x) => ({ ...x, volunteers: [...(x.volunteers ?? []).filter((id) => id !== v.id), v.id] })); setNv(null); setVq(""); };
  const addNew = async () => {
    if (!nv || busy) return;
    const body = volunteerBody(nv.name, nv.phone);
    if ("error" in body) return setNv({ ...nv, err: body.error });
    setBusy(true);
    const r = await supabase.from("volunteers").insert(body).select("id, name, phone, active").single();
    setBusy(false);
    if (r.error) return setNv({ ...nv, err: r.error.message });
    put(r.data as CalVolunteer);
  };
  const wake = async (v: CalVolunteer) => {
    setBusy(true); setErr("");
    const r = await supabase.from("volunteers").update({ active: true }).eq("id", v.id).select("id, name, phone, active").single();
    setBusy(false);
    if (r.error) return setErr(r.error.message);
    put(r.data as CalVolunteer);
  };
  const groups = useMemo(() => groupHistory(hist ?? []), [hist]);
  const len = daysBetween(f.start, f.end) + 1;
  const travel = b ? [...b.travel.before, ...b.travel.after] : [];
  const places = f.place && !data.centres.includes(f.place) ? [f.place, ...data.centres] : data.centres;
  const chosen = (name: string, note: string[], off: (() => void) | null) => (
    <div className="pshp"><span className="av">{ini(name)}</span><span className="nm"><b>{name}</b>{note.map((x) => <small key={x}>{x}</small>)}</span>{off && <button type="button" className="lk" aria-label={`Take ${name} off this program`} onClick={off}>Remove</button>}</div>
  );

  return (
    <>
      <div className="igbk on" onClick={onClose} />
      <aside className="igdr on" role="dialog" aria-modal="true" aria-label={b ? "Edit program" : "Add program"}>
        <div className="dh"><h2>{b ? (ro ? "Program" : "Edit program") : "Add program"}</h2><button className="x" aria-label="Close" onClick={onClose}><svg className="cx" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 4l10 10M14 4L4 14" /></svg><svg className="bk" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 3L5 9l6 6" /></svg></button></div>
        <div className="db">
          {err && <div className="err" role="alert">{err}</div>}
          {b && (
            <div className="mut">
              {fromReq ? "From a centre request. Its dates, place and Ishangas are changed in the request." : b.edited ? `Edited in the app${b.editedBy ? ` by ${b.editedBy}` : ""}` : b.src === "sheet" ? "From the sheet" : "Planned in the app"}
              {b.standsFor.map((id, i) => <span key={id}> · {onRequest ? <button type="button" className="iglk" onClick={() => onRequest(id)}>{b.standsFor.length > 1 ? `Open request ${i + 1}` : "Open request"}</button> : <Link className="iglk" href={`/scheduling/${id}`}>Open request</Link>}</span>)}
              {travel.length > 0 && <div>Travel {travel.length === 1 ? "day" : "days"}: {[b.travel.before, b.travel.after].filter((x) => x.length).map((x) => rangeWords(x[0], x[x.length - 1])).join(", ")}</div>}
            </div>
          )}
          {away.length > 0 && !ro && (
            <div className="mut">{blankOnly ? `Removed in the app: ${took ? [took.old_program, took.old_place].filter(Boolean).join(", ") : "the sheet's program"} (${awayWords()}). ` : `Not following the sheet: ${awayWords()}. `}<button type="button" className="iglk" disabled={busy} onClick={follow}>Use the sheet again</button></div>
          )}
          {waiting.length > 0 && <div className="mut">Will follow the sheet at the next sync.</div>}
          {others.length > 0 && canPlan && <div className="info warnb">You can see this program but not change it. {others.map(nameOf).join(", ")} {others.length === 1 ? "is" : "are"} planned by specific people.</div>}

          <div><span className="lb">Program</span>
            {fixed ? <b>{b?.label}</b> : (
              <>
                <div className="igseg igprg" role="group" aria-label="Kind of program">{kinds.map(([k, t]) => <button key={k} type="button" aria-pressed={grp === k} onClick={() => setGrp(k)}>{t}</button>)}</div>
                <div className="pg">
                  {choices.filter((l) => l.kind === grp).map((l) => <button key={l.id} type="button" className="pc" style={{ ["--c" as string]: l.colour }} aria-pressed={!own && f.labelId === l.id} onClick={() => pick(l.id)}><i />{l.name}</button>)}
                  <button type="button" className="pc add" aria-pressed={!!own} onClick={() => setOwn(own ? null : { name: "", colour: SW[0], show: !!programsOnly || grp === "c" })}>+ Add your own</button>
                </div>
                {!f.labelId && f.title && !own && <div className="mut">The sheet says “{f.title}”, which is no plan label.</div>}
                {own && (
                  <div className="igcust">
                    <label className="lb" htmlFor="ps_own">New program</label>
                    <input id="ps_own" maxLength={60} value={own.name} onChange={(e) => setOwn({ ...own, name: e.target.value })} />
                    <span className="lb">Colour on the calendar</span>
                    <div className="igsw2">{SW.map((c) => <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={own.colour === c} style={{ background: c }} onClick={() => setOwn({ ...own, colour: c })} />)}</div>
                    {data.flagged && !had && <label className="pshk"><input type="checkbox" checked={own.show} onChange={(e) => setOwn({ ...own, show: e.target.checked })} />Show on the Program calendar</label>}
                    {data.flagged && !had && !own.show && <div className="mut">Seen on the Ishanga calendar only, so choose at least one Ishanga.</div>}
                    <div className="mut">It is saved to the program list, so you can pick it again next time.</div>
                  </div>
                )}
              </>
            )}
          </div>
          <div>{fixed ? <><span className="lb">Place</span>{b?.shown || "No place"}</> : <><label className="lb" htmlFor="ps_pl">Place</label><select id="ps_pl" value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })}><option value="">No place</option>{places.map((p) => <option key={p}>{p}</option>)}</select></>}</div>
          <div>{ro ? (f.organisation ? <><span className="lb">Organisation</span>{f.organisation}</> : null) : <><label className="lb" htmlFor="ps_or">Organisation <em>optional</em></label><input id="ps_or" maxLength={120} value={f.organisation} onChange={(e) => setF({ ...f, organisation: e.target.value })} /></>}</div>
          <div>{fixed ? <><span className="lb">Dates</span>{rangeWords(f.start, f.end)}</> : (
            <>
              <div className="two">
                <label>From<input type="date" value={f.start} onChange={(e) => e.target.value && dates(e.target.value, f.end)} /></label>
                <label>To<input type="date" value={f.end} min={f.start} onChange={(e) => e.target.value && dates(e.target.value < f.start ? e.target.value : f.start, e.target.value)} /></label>
              </div>
              <div className="mini" style={{ marginTop: 8, marginBottom: 0 }}>{[1, 3, 5, 7].map((n) => <button key={n} type="button" onClick={() => dates(f.start, isoAddDays(f.start, n - 1))}>{n === 1 ? "1 day" : `${n} days`}</button>)}</div>
              <div className="mut" style={{ marginTop: 6 }}>{rangeWords(f.start, f.end)} · {len} {len === 1 ? "day" : "days"}</div>
            </>
          )}</div>
          {!fixed && b?.src !== "sheet" && (
            <div><span className="lb">Status</span><div className="igseg" role="group" aria-label="Status">{(["Planned", "Confirmed"] as const).map((s) => <button key={s} type="button" aria-pressed={f.status === s} onClick={() => setF({ ...f, status: s })}>{s}</button>)}</div></div>
          )}

          <div><span className="lb">Ishangas{!fixed && noOneOk && f.status === "Planned" && <> <em>optional</em></>}</span>
            {f.people.map((id) => <div key={id}>{chosen(nameOf(id), fromReq ? [] : notes({ teacher: id }), fixed ? null : () => setF({ ...f, people: f.people.filter((x) => x !== id) }))}</div>)}
            {!f.people.length && fixed && <div className="mut">None</div>}
            {!fixed && (adding ? (
              <>
                <input type="search" aria-label="Search Ishangas" placeholder="Search Ishangas" value={q} onChange={(e) => setQ(e.target.value)} />
                <div className="who pshl">
                  {people.map(({ t, n }) => <button key={t.id} type="button" className="wr" disabled={!okFor(t.id)} onClick={() => setF({ ...f, people: [...f.people, t.id] })}><span className="av">{ini(t.name)}</span><span className="nm"><b>{t.name}</b>{okFor(t.id) ? n.map((x) => <small key={x}>{x}</small>) : <small>Planned by someone else</small>}</span></button>)}
                  {!people.length && <div className="mut">No one matches.</div>}
                </div>
                {f.people.length > 0 && <button type="button" className="iglk" onClick={() => { setAdding(false); setQ(""); }}>Done</button>}
              </>
            ) : <button type="button" className="iglk" onClick={() => setAdding(true)}>+ Add Ishangas</button>)}
          </div>

          {showVols && (
            <div><span className="lb">Volunteers</span>
              {(f.volunteers ?? []).map((id) => <div key={id}>{chosen(volOf(id), notes({ volunteer: id }), ro ? null : () => setF({ ...f, volunteers: (f.volunteers ?? []).filter((x) => x !== id) }))}</div>)}
              {ro ? (!f.volunteers?.length && <div className="mut">None</div>) : nv ? (
                <div className="igcust">
                  <label className="lb" htmlFor="ps_vn">New volunteer</label>
                  <input id="ps_vn" maxLength={80} value={nv.name} onChange={(e) => setNv({ ...nv, name: e.target.value, err: "" })} />
                  <label className="lb" htmlFor="ps_vp" style={{ marginTop: 8 }}>Phone <em>optional</em></label>
                  <input id="ps_vp" inputMode="tel" maxLength={16} value={nv.phone} onChange={(e) => setNv({ ...nv, phone: e.target.value, err: "" })} />
                  {nv.err && <div className="err" role="alert">{nv.err}</div>}
                  <div className="acts" style={{ marginTop: 10 }}><button type="button" disabled={busy} onClick={addNew}>{busy ? "Adding…" : "Add volunteer"}</button><button type="button" className="o" onClick={() => setNv(null)}>Cancel</button></div>
                  <div className="mut" style={{ marginTop: 6 }}>They are also saved under People, so you can pick them again next time.</div>
                </div>
              ) : addV ? (
                <>
                  <input type="search" aria-label="Search volunteers" placeholder="Search, or type a new name" value={vq} onChange={(e) => setVq(e.target.value)} />
                  <div className="who pshl">
                    {vols.map(({ v, n }) => <button key={v.id} type="button" className="wr" onClick={() => setF({ ...f, volunteers: [...(f.volunteers ?? []), v.id] })}><span className="av">{ini(v.name)}</span><span className="nm"><b>{v.name}</b>{n.map((x) => <small key={x}>{x}</small>)}</span></button>)}
                    {!vols.length && !same.length && (typed || !data.volunteers.some((v) => v.active)) && <div className="mut">{typed ? "No one matches." : "No volunteers yet."}</div>}
                    {same.some((v) => f.volunteers?.includes(v.id)) && !vols.length && <div className="mut">{typed} is already on this program.</div>}
                  </div>
                  {asleep ? <div><button type="button" className="iglk" disabled={busy} onClick={() => wake(asleep)}>{asleep.name} is inactive. Make active and add</button></div>
                    : !same.length && <div><button type="button" className="iglk" onClick={() => setNv({ name: typed, phone: "", err: "" })}>{typed ? `+ Add “${typed}” as a new volunteer` : "+ New volunteer"}</button></div>}
                  <button type="button" className="iglk" onClick={() => { setAddV(false); setVq(""); }}>Done</button>
                </>
              ) : <button type="button" className="iglk" onClick={() => setAddV(true)}>+ Add volunteers</button>}
            </div>
          )}

          {b && (
            <div><span className="lb">History</span>
              {hist === null ? <div className="mut">Loading…</div> : !groups.length ? <div className="mut">No changes recorded yet.</div> : (
                <ul className="pshh">
                  {groups.slice(0, allHist ? undefined : 6).map((g, i) => {
                    const w = historyWordsOf(g);
                    return <li key={i}><b>{w.head}</b>{w.detail && <span> · {w.detail}</span>}<small>{[g.people.map((id) => data.names.get(id) ?? data.volunteers.find((v) => v.id === id)?.name ?? "Someone").join(", "), `${g.source === "sheet" ? "Sheet sync" : "App"}, ${g.by_name}`, when(g.at)].filter(Boolean).join(" · ")}</small></li>;
                  })}
                </ul>
              )}
              {groups.length > 6 && !allHist && <button type="button" className="iglk" onClick={() => setAllHist(true)}>Show all {groups.length}</button>}
            </div>
          )}
        </div>
        <div className="df">
          {!ro && <button type="button" className="pri" disabled={busy} onClick={save}>{busy ? "Saving…" : b ? "Save changes" : "Add to calendar"}</button>}
          {b && !fixed && <button type="button" className="dng" disabled={busy} onClick={remove}>Remove program</button>}
          <button type="button" className="o" onClick={onClose}>{ro ? "Close" : "Cancel"}</button>
        </div>
      </aside>
    </>
  );
}
