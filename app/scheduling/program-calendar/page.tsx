"use client";

import { Fragment, useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { isoAddDays } from "@/lib/scheduling";
import { CAL_DAYS, blockPeople, blockSpan, canSyncRoles, chipInk, isProgramBlock, isTravelDay, type Block } from "@/lib/ishangaSheet";
import { loadCalendarData, withVolunteer, type CalendarData } from "@/lib/calendarData";
import { useMe } from "../MeContext";
import { Ic } from "../Icons";
import ProgramSheet, { type SheetStart } from "../ProgramSheet";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONF = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = (n: number) => String(n).padStart(2, "0");

/** The Program calendar: one row per date, every program of an Ishanga or a volunteer as a block on its dates. The scheduling team and admins only. */
export default function ProgramCalendar() {
  const me = useMe();
  const may = canSyncRoles(me?.roles);
  const [data, setData] = useState<CalendarData | null>(null);
  const [open, setOpen] = useState<SheetStart | null>(null);
  const [q, setQ] = useState(""), [toast, setToast] = useState("");
  const [today] = useState(() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; });
  const last = isoAddDays(today, CAL_DAYS - 1);
  const load = useCallback(async () => { setData(await loadCalendarData(today, last)); }, [today, last]);
  useEffect(() => { if (may) load(); }, [may, load]);
  const close = useCallback(() => setOpen(null), []);

  // Each block under every date it covers (its dates and its travel days). Hatha teachers are no Ishangas: their requests are left out.
  const byDay = useMemo(() => {
    const m = new Map<string, Block[]>();
    if (!data) return m;
    const needle = q.trim().toLowerCase();
    const labels = new Map(data.labels.map((l) => [l.id, l]));
    for (const b of data.blocks) {
      if (!isProgramBlock(b, labels, data.flagged)) continue;   // breaks, volunteering and the like stay on the Ishanga calendar
      const ids = blockPeople(b);
      if (ids.length && ids.every((id) => data.hatha.has(id)) && !b.volunteers.length) continue;
      const names = [...ids.map((id) => data.names.get(id) ?? ""), ...b.volunteers.map((id) => data.volunteers.find((v) => v.id === id)?.name ?? "")];
      if (needle && ![b.label, b.shown, b.organisation, ...names].join(" ").toLowerCase().includes(needle)) continue;
      const s = blockSpan(b);
      for (let d = s.start < today ? today : s.start; d <= s.end && d <= last; d = isoAddDays(d, 1)) m.set(d, [...(m.get(d) ?? []), b]);
    }
    return m;
  }, [data, q, today, last]);

  if (!may) return <div className="card"><h2>Not available</h2><div className="sub">The Program calendar is for the scheduling team.</div></div>;
  const saved = async (m: string) => { setOpen(null); await load(); setToast(m); setTimeout(() => setToast(""), 2600); };
  const days = Array.from({ length: CAL_DAYS }, (_, i) => isoAddDays(today, i)).filter((d) => !q.trim() || byDay.has(d));
  const canAdd = !!data?.ready;

  const block = (b: Block, d: string) => {
    const s = blockSpan(b), first = d === (s.start < today ? today : s.start), travel = isTravelDay(b, d);
    const total = Math.round((Date.parse(b.end) - Date.parse(b.start)) / 864e5) + 1, nth = Math.round((Date.parse(d) - Date.parse(b.start)) / 864e5) + 1;
    const people = blockPeople(b).filter((id) => b.members.some((m) => m.teacher_id === id && m.days.includes(d))).map((id) => data!.names.get(id) ?? "An Ishanga");
    const vols = b.volunteers.map((id) => data!.volunteers.find((v) => v.id === id)?.name ?? "A volunteer");
    const pending = b.status === "Planned";
    const none = !b.members.length && !b.volunteers.length;
    const fill = !travel && (b.members.length > 0 || none);   // the plan label's colour, as on the Ishanga calendar; never on a travel day or a volunteers-only program
    return (
      <button key={b.key} type="button" className={`pcb${b.members.length || none ? "" : " pcv"}${first ? "" : " pcc"}${travel ? " pct" : ""}${fill ? " pck" : ""}`} style={fill ? ({ ["--c" as string]: b.colour, ["--ci" as string]: chipInk(b.colour) } as CSSProperties) : undefined} onClick={() => setOpen({ block: b })}>
        <span className="pcl"><b>{b.label}</b>{b.shown && <span>{b.shown}</span>}{pending && <span className="pcp" role="img" aria-label="Not confirmed yet" title="Not confirmed yet"><Ic n="clock" /></span>}</span>
        <span className="pcm">{[travel ? "Travel day" : total > 1 ? `Day ${nth} of ${total}` : "", b.organisation, b.edited ? "Edited in the app" : b.src === "sheet" ? "Sheet" : ""].filter(Boolean).join(" · ")}</span>
        {none && first && <span className="pcw">No one assigned yet</span>}
        {(people.length > 0 || vols.length > 0) && <span className="pcw">{people.join(", ")}{vols.length > 0 && <>{people.length > 0 && " · "}Volunteers: {vols.join(", ")}</>}</span>}
      </button>
    );
  };

  return (
    <div className="igpage pcpage">
      <div className="ighd"><div className="ighd1">
        <h1>Program Calendar</h1>
        <input type="search" className="pcq" aria-label="Search programs" placeholder="Search program, place or name" value={q} onChange={(e) => setQ(e.target.value)} />
        <span className="igsp" />
        {canAdd && <button type="button" className="igadd" onClick={() => setOpen({ block: null, people: [], start: today, end: today })}><Ic n="plus" />Add program</button>}
      </div></div>
      {data?.error && <div className="err" role="alert">{data.error}</div>}
      {data && !data.ready && <div className="sub">Adding and editing here is ready once the database update (202) is run.</div>}
      {!data ? <div className="sub">Loading…</div> : (
        <div className="pcal">
          {days.map((d, i) => {
            const dt = new Date(`${d}T00:00:00Z`), w = dt.getUTCDay(), xs = byDay.get(d) ?? [];
            return (
              <Fragment key={d}>
                {(i === 0 || days[i - 1].slice(0, 7) !== d.slice(0, 7)) && <h2 className="pcmo">{MONF[dt.getUTCMonth()]} {dt.getUTCFullYear()}</h2>}
                <section className={`pcd${xs.length ? "" : " pc0"}${w === 0 || w === 6 ? " we" : ""}`} data-d={d} aria-label={`${dt.getUTCDate()} ${MON[dt.getUTCMonth()]}`}>
                  <div className="pcdt"><b>{dt.getUTCDate()} {MON[dt.getUTCMonth()]}</b><span>{d === today ? "Today" : WD[w]}</span></div>
                  <div className="pcbs">
                    {xs.map((b) => block(b, d))}
                    {canAdd && <button type="button" className="pca" aria-label={`Add a program on ${dt.getUTCDate()} ${MON[dt.getUTCMonth()]}`} title="Add program" onClick={() => setOpen({ block: null, people: [], start: d, end: d })}><Ic n="plus" /></button>}
                  </div>
                </section>
              </Fragment>
            );
          })}
          {!byDay.size && <div className="sub">{q.trim() ? "No program matches." : "No programs in these dates."}</div>}
        </div>
      )}
      {open && data && <ProgramSheet key={open.block?.key ?? "new"} data={data} open={open} canPlan={may && data.ready} programsOnly onClose={close} onSaved={saved} onVolunteer={(v) => setData((d) => d && withVolunteer(d, v))} />}
      <div className={`igtoast${toast ? " on" : ""}`} role="status">{toast}</div>
    </div>
  );
}
