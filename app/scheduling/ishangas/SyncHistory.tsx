"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { clockTime, historyDay, historyLine, historyMissing, historyRow, type HistoryItem, type HistoryKind, type HistorySummary } from "@/lib/ishangaSheet";

/** One applied Sync now (SQL 175, ishanga_sync_history). Names only: no emails are stored. */
type Run = { id: string; ran_at: string; ran_by_name: string; summary: Partial<HistorySummary> | null; changes: HistoryItem[] | null };

const PAGE = 30;
const localDay = (at: string) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
/** "4:31 pm" in the person's own time zone. */
const timeOf = (at: string) => { const d = new Date(at); return clockTime(d.getHours(), d.getMinutes()); };

/** Tabler icons, outline: plus (added), pencil (changed), minus (removed), chevron-down, arrow-right. */
const KIND_ICON: Record<HistoryKind, string> = {
  added: "M12 5l0 14M5 12l14 0",
  changed: "M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4M13.5 6.5l4 4",
  removed: "M5 12l14 0",
};
const KIND_WORD: Record<HistoryKind, string> = { added: "Added", changed: "Changed", removed: "Removed" };
const Ico = ({ d, className }: { d: string; className: string }) => <svg className={className} viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;

/** A day's list card, or one quiet line in the same card (loading, empty, errors). */
const Note = ({ children }: { children: ReactNode }) => <div className="ighist"><div className="ighcard ighnote">{children}</div></div>;

/** The History view of the Ishanga Calendar: the syncs that were applied, newest first, grouped by day: a quiet day heading over one list card
 *  per day, one row per run. 30 at a time ("Show older" pages by ran_at). A row opens to show its changes by Ishanga (one open at a time).
 *  Before SQL 175 is run the table is missing: "Not available yet", and Sync now still works. */
export default function SyncHistory({ today, last, onOpen }: { today: string; last: string; onOpen: (teacherId: string, date: string) => void }) {
  const [runs, setRuns] = useState<Run[]>([]);
  const [state, setState] = useState<"loading" | "ok" | "missing" | "error">("loading");
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // Today as the person's own calendar day (the heading words), not the calendar's IST date.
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

  if (state === "loading") return <Note>Loading the sync history…</Note>;
  if (state === "missing") return <Note>Not available yet.</Note>;
  if (state === "error") return <Note>The sync history could not be loaded. <button type="button" className="ighmore" onClick={() => { setState("loading"); load(); }}>Try again</button></Note>;
  if (!runs.length) return <Note>No syncs yet. Press Sync now to get started.</Note>;

  // Runs grouped by the person's local day, newest first.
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
          <div className="ighcard">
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
              const head = (
                <>
                  <span className="ight">{timeOf(r.ran_at)}</span>
                  <span className="ighs">{historyLine(s)}</span>
                  <span className="ighby">{r.ran_by_name}</span>
                </>
              );
              return (
                <div key={r.id} className={`ighrun${isOpen ? " open" : ""}`}>
                  {empty ? (
                    <div className="ighrow ighnone">{head}</div>
                  ) : (
                    <button type="button" className="ighrow" aria-expanded={isOpen} aria-controls={`igh-${r.id}`} onClick={() => setOpen(isOpen ? null : r.id)}>
                      {head}
                      <Ico className="ighch" d="M6 9l6 6l6 -6" />
                    </button>
                  )}
                  {isOpen && (
                    <div className="ighbody" id={`igh-${r.id}`}>
                      {byI.map((b) => (
                        <div key={b.id} className="ighi">
                          <div className="ighn">{b.name}</div>
                          {b.xs.map((x, i) => {
                            const w = historyRow(x);
                            return (
                              <div key={i} className="ighl">
                                <Ico className="ighk" d={KIND_ICON[w.kind]} />
                                <span className="ighx"><span className="ighsr">{KIND_WORD[w.kind]}: </span>{w.what}{w.detail && <span className="ighp"> · {w.detail}</span>}</span>
                                <span className="ighr">{w.range}</span>
                              </div>
                            );
                          })}
                        </div>
                      ))}
                      {s.truncated && <div className="ighmo">and more</div>}
                      {!!s.requests?.length && (
                        <div className="ighrq">
                          <span className="ighrqh">Requests affected</span>
                          {s.requests.map((q, i) => <span key={i} className="ightag">{q.title}{q.teacher ? ` · ${q.teacher}` : ""}</span>)}
                        </div>
                      )}
                      {target && (
                        <button type="button" className="ighopen" onClick={() => onOpen(target.ishanga_id, target.date_from < today ? today : target.date_from)}>
                          Open in calendar<Ico className="igha" d="M5 12l14 0M13 18l6 -6M13 6l6 6" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {more && <button type="button" className="ighmore" disabled={busy} onClick={() => load(runs[runs.length - 1].ran_at)}>{busy ? "Loading…" : "Show older"}</button>}
    </div>
  );
}
