"use client";

import { useMemo, useState } from "react";

import { formatUpcomingWhatsapp } from "@/lib/upcoming-whatsapp";

export type UpcomingItem = {
  id: string;
  location_name: string;
  program_name: string;
  start_date: string;
  end_date?: string | null;
  status: string;
};

const STATUS: Record<string, { label: string; color: string; path: string }> = {
  confirmed: { label: "Confirmed", color: "text-emerald-700", path: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.5"/>' },
  planned: { label: "Planned", color: "text-blue-700", path: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>' },
  ishanga_pending: { label: "Ishanga yet to be assigned", color: "text-amber-700", path: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.4-3.2 2.6-5 5.5-5s5.1 1.8 5.5 5"/><path d="M18 8.5a2 2 0 113 1.7c-.7.5-1 .9-1 1.6M19.5 15v.2"/>' },
  center_unconfirmed: { label: "Centre yet to confirm", color: "text-red-700", path: '<path d="M5 20V8l7-4 7 4v12"/><path d="M3 20h18M9 20v-5h6v5"/><path d="M12 9v2.5M12 13.2v.1"/>' },
  hall_unfinalized: { label: "Hall yet to be finalised", color: "text-yellow-800", path: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 8.5v4.5M12 15.8v.1"/>' },
  cancelled: { label: "Cancelled or postponed", color: "text-slate-500", path: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>' },
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const PAGE = 30;
const dt = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00Z`);

function Icon({ k }: { k: string }) {
  const s = STATUS[k];
  if (!s) return null;
  return (
    <svg
      viewBox="0 0 24 24"
      width={18}
      height={18}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 self-center ${s.color}`}
      dangerouslySetInnerHTML={{ __html: s.path }}
    />
  );
}

function dateText(a: string, b?: string | null) {
  const x = dt(a);
  if (!b) return { t: `${x.getUTCDate()} ${MON[x.getUTCMonth()]}`, w: WD[x.getUTCDay()] };
  const y = dt(b);
  if (x.getUTCMonth() === y.getUTCMonth())
    return { t: `${x.getUTCDate()}–${y.getUTCDate()} ${MON[x.getUTCMonth()]}`, w: `${WD[x.getUTCDay()]}–${WD[y.getUTCDay()]}` };
  return { t: `${x.getUTCDate()} ${MON[x.getUTCMonth()]} – ${y.getUTCDate()} ${MON[y.getUTCMonth()]}`, w: "" };
}

export default function UpcomingList({ items, showCopy = false, embed = false }: { items: UpcomingItem[]; showCopy?: boolean; embed?: boolean }) {
  const [program, setProgram] = useState("");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState("");

  const programs = useMemo(
    () => Array.from(new Set(items.map((i) => i.program_name.split(":")[0].trim()))).sort(),
    [items]
  );

  const view = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return items
      .filter(
        (i) =>
          (!program || i.program_name.split(":")[0].trim() === program) &&
          (!status || i.status === status) &&
          (!qq || i.location_name.toLowerCase().includes(qq))
      )
      .sort(
        (a, b) =>
          Number(a.status === "cancelled") - Number(b.status === "cancelled") ||
          a.start_date.localeCompare(b.start_date)
      );
  }, [items, program, status, q]);

  const copyWhatsapp = async () => {
    const text = formatUpcomingWhatsapp(view);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setFallback(text);
    }
  };

  let last = "";
  const rows = view.slice(0, shown).map((i) => {
    const off = i.status === "cancelled";
    const x = dt(i.start_date);
    const head = off ? "Cancelled or postponed" : `${MON[x.getUTCMonth()]} ${x.getUTCFullYear()}`;
    const showHead = head !== last;
    last = head;
    const d = dateText(i.start_date, i.end_date);
    const s = STATUS[i.status];
    return (
      <div key={i.id}>
        {showHead && (
          <h2 className="border-t border-slate-200 bg-slate-100 px-4 py-1.5 text-xs font-bold tracking-wide text-slate-600 first:border-t-0">
            {head}
          </h2>
        )}
        <article
          className={`grid grid-cols-1 gap-x-4 gap-y-0.5 border-t border-slate-200 px-4 py-2 first:border-t-0 sm:grid-cols-[120px_minmax(0,1.3fr)_minmax(0,1fr)] sm:items-baseline ${
            off ? "bg-slate-50 text-slate-500" : ""
          }`}
        >
          <div className="whitespace-nowrap text-sm font-semibold tabular-nums">
            {d.t}
            {d.w && <small className="ml-1 text-xs font-normal text-slate-500">{d.w}</small>}
          </div>
          <div className={`min-w-0 ${off ? "line-through" : ""}`}>
            <span className="text-[15px] font-bold">{i.location_name}</span>
            <span className="ml-2 text-sm text-slate-500">{i.program_name}</span>
          </div>
          <div className="flex items-baseline gap-2 text-sm">
            <Icon k={i.status} />
            <b>{s?.label ?? i.status}</b>
          </div>
        </article>
      </div>
    );
  });

  return (
    <main className={`mx-auto max-w-3xl bg-slate-50 px-4 pb-10 text-slate-900 ${embed ? "pt-3" : "min-h-screen"}`}>
      <header className={`${embed ? "hidden" : "flex"} items-center gap-3 pb-1 pt-4`}>
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-900 text-white" aria-hidden="true">ഈ</div>
        <div>
          <h1 className="text-xl font-bold">Upcoming programs in Kerala</h1>
          <p className="text-sm text-slate-500">What is planned and what is confirmed. Read-only view, no sign-in needed.</p>
        </div>
      </header>

      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3" role="search">
        <label className="flex flex-col gap-1 text-xs text-slate-500">
          Program
          <select value={program} onChange={(e) => { setProgram(e.target.value); setShown(PAGE); }} className="min-h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900">
            <option value="">All programs</option>
            {programs.map((p) => <option key={p}>{p}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-500">
          Status
          <select value={status} onChange={(e) => { setStatus(e.target.value); setShown(PAGE); }} className="min-h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900">
            <option value="">All</option>
            {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-500">
          Centre
          <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} placeholder="Search a centre" className="min-h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900" />
        </label>
      </div>

      <div className="my-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500" aria-live="polite">{view.length} {view.length === 1 ? "program" : "programs"}</p>
        {showCopy && (
          <button type="button" onClick={copyWhatsapp} className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold hover:bg-slate-100">
          {copied ? "Copied" : "Copy as WhatsApp update"}
          </button>
        )}
      </div>
      {showCopy && fallback && (
        <textarea readOnly value={fallback} onFocus={(e) => e.currentTarget.select()} aria-label="WhatsApp update text" className="mb-3 min-h-40 w-full rounded-lg border border-slate-300 bg-white p-2 font-mono text-xs" />
      )}

      {rows.length ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">{rows}</div>
      ) : (
        <p className="py-8 text-center text-slate-500">No programs match. Clear a filter to see more.</p>
      )}
      {view.length > shown && (
        <button type="button" onClick={() => setShown(shown + PAGE)} className="mx-auto mt-4 block min-h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold hover:bg-slate-100">
          Show more
        </button>
      )}

      <section className="mt-6 grid grid-cols-1 gap-x-4 gap-y-1.5 rounded-xl border border-slate-200 bg-white p-4 text-sm sm:grid-cols-2" aria-label="What the icons mean">
        {Object.entries(STATUS).map(([k, v]) => (
          <div key={k} className="flex items-baseline gap-2"><Icon k={k} /><span>{v.label}</span></div>
        ))}
      </section>
    </main>
  );
}
