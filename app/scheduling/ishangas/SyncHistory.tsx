"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { historyDay, historyLine, historyMissing, historyWords, type HistoryItem, type HistorySummary } from "@/lib/ishangaSheet";

/** One applied Sync now (SQL 175, ishanga_sync_history). Names only: no emails are stored. */
type Run = { id: string; ran_at: string; ran_by_name: string; summary: Partial<HistorySummary> | null; changes: HistoryItem[] | null };

const PAGE = 30;
const localDay = (at: string) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
/** "22 Dec, 12:53 am" in the person's own locale. */
const when = (at: string) => new Date(at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** The History view of the Ishanga Calendar: the syncs that were applied, newest first, grouped by day under a sticky day header.
 *  30 at a time ("Show older" pages by ran_at). A card opens to show its changes by Ishanga (one open at a time). Before SQL 175 is run the
 *  table is missing: "Not available yet", and Sync now still works. */
export default function SyncHistory({ today, last, onOpen }: { today: string; last: string; onOpen: (teacherId: string, date: string) => void }) {
  const [runs, setRuns] = useState<Run[]>([]);
  const [state, setState] = useState<"loading" | "ok" | "missing" | "error">("loading");
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // Today as the person's own calendar day (the header words), not the calendar's IST date.
  const [localToday] = useState(() => localDay(new Date().toISOString()));

  const load = useCallback(async (before?: string) => {
    setBusy(true);
    let q = supabase.from("ishanga_sync_history").select("id, ran_at, ran_by_name, summary, changes").order("ran_at", { ascending: false }).limit(PAGE);
    if (before) q = q.lt("ran_at", before);
    const r = await q;
    setBusy(false);
    if (r.error) { setState(historyMissing(r.error) ? "missing" : "error"); return; }
    const rows = (r.data ?? []) as Run[];
    setRuns((xs) => (before ? [...xs, ...rows] : rows));
    setMore(rows.length === PAGE);
    setState("ok");
  }, []);
  useEffect(() => { load(); }, [load]);

  if (state === "loading") return <div className="card"><div className="sub">Loading the sync history…</div></div>;
  if (state === "missing") return <div className="card"><div className="sub">Not available yet.</div></div>;
  if (state === "error") return <div className="card"><div className="sub">The sync history could not be loaded. <button type="button" className="iglk" onClick={() => { setState("loading"); load(); }}>Try again</button></div></div>;
  if (!runs.length) return <div className="card"><div className="sub">No syncs yet. Press Sync now in <a href="/scheduling/settings/ishanga-sync">settings</a>.</div></div>;

  // Cards grouped by the person's local day, newest first.
  const days: { day: string; runs: Run[] }[] = [];
  for (const r of runs) {
    const d = localDay(r.ran_at), g = days[days.length - 1];
    if (g && g.day === d) g.runs.push(r); else days.push({ day: d, runs: [r] });
  }

  return (
    <div className="ighist">
      {days.map((g) => (
        <section key={g.day} className="ighday" aria-label={historyDay(g.day, localToday)}>
          <h3 className="ighdh">{historyDay(g.day, localToday)}</h3>
          {g.runs.map((r) => {
            const items = Array.isArray(r.changes) ? r.changes : [];
            const s = r.summary ?? {};
            const isOpen = open === r.id;
            const empty = !items.length && !(s.requests?.length);
            // Group by Ishanga, in the order stored (by name, then date).
            const byI: { id: string; name: string; xs: HistoryItem[] }[] = [];
            for (const x of items) { const b = byI[byI.length - 1]; if (b && b.id === x.ishanga_id) b.xs.push(x); else byI.push({ id: x.ishanga_id, name: x.ishanga_name, xs: [x] }); }
            // "Open in calendar": the first changed date still on the calendar (today to its last day), with that Ishanga highlighted.
            const target = items.filter((x) => x.date_to >= today && x.date_from <= last).sort((a, b) => (a.date_from < today ? today : a.date_from).localeCompare(b.date_from < today ? today : b.date_from))[0];
            return (
              <div key={r.id} className={`ighcard${isOpen ? " open" : ""}`}>
                <button type="button" className="ighbtn" aria-expanded={isOpen} aria-controls={`igh-${r.id}`} disabled={empty} onClick={() => setOpen(isOpen ? null : r.id)}>
                  <span className="ighw"><b>{when(r.ran_at)}</b><span className="mut">by {r.ran_by_name}</span></span>
                  <span className="ighs">{historyLine(s)}</span>
                  {!empty && <svg className="ighch" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>}
                </button>
                {isOpen && (
                  <div className="ighbody" id={`igh-${r.id}`}>
                    <div className="ighlist">
                      {byI.map((b) => (
                        <Fragment key={b.id}>
                          <h4>{b.name}</h4>
                          <ul>{b.xs.map((x, i) => <li key={i}>{historyWords(x)}</li>)}</ul>
                        </Fragment>
                      ))}
                      {s.truncated && <p className="mut">and more</p>}
                      {!!s.requests?.length && (
                        <>
                          <h4>Requests affected</h4>
                          <ul>{s.requests.map((q, i) => <li key={i}>{q.title}{q.teacher ? ` · ${q.teacher}` : ""}</li>)}</ul>
                        </>
                      )}
                    </div>
                    {target && <button type="button" className="iglk ighopen" onClick={() => onOpen(target.ishanga_id, target.date_from < today ? today : target.date_from)}>Open in calendar</button>}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ))}
      {more && <button type="button" className="o ighmore" disabled={busy} onClick={() => load(runs[runs.length - 1].ran_at)}>{busy ? "Loading…" : "Show older"}</button>}
    </div>
  );
}
