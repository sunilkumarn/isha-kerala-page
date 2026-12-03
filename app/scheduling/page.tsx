"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { STATUSES, STATUS_STYLE, formatDateRange, isStaff, type RequestRow } from "@/lib/scheduling";
import { useMe } from "./MeContext";

const PAGE = 25;

export default function RequestsPage() {
  const me = useMe();
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [centre, setCentre] = useState("");
  const [showPast, setShowPast] = useState(false);
  const [page, setPage] = useState(0);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase
        .from("requests")
        .select("id, city_id, program_name, status, start_date, end_date, language, teacher_id, venue_id, details, created_by, created_at, cities(name), teachers(name)")
        .order("start_date", { ascending: true, nullsFirst: false })
        .limit(1000);
      if (error) setError(error.message);
      else setRows((data ?? []) as unknown as RequestRow[]);
      setLoading(false);
    })();
  }, []);

  const centres = useMemo(
    () => Array.from(new Set(rows.map((r) => r.cities?.name).filter(Boolean) as string[])).sort(),
    [rows]
  );

  const today = new Date().toISOString().slice(0, 10);
  const filtered = rows.filter(
    (r) =>
      (!status || r.status === status) &&
      (!centre || r.cities?.name === centre) &&
      (showPast || !r.end_date || r.end_date >= today)
  );
  const pageRows = filtered.slice(page * PAGE, page * PAGE + PAGE);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <h1 className="mr-auto text-xl font-semibold text-[var(--ac)]">
          {isStaff(me) ? "All requests" : "My requests"}
        </h1>
        {isStaff(me) && (
          <select value={centre} onChange={(e) => { setCentre(e.target.value); setPage(0); }} className="rounded-lg border border-gray-300 bg-[var(--card)] px-2 py-1.5 text-sm">
            <option value="">All centres</option>
            {centres.map((c) => <option key={c}>{c}</option>)}
          </select>
        )}
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(0); }} className="rounded-lg border border-gray-300 bg-[var(--card)] px-2 py-1.5 text-sm">
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-sm text-gray-600">
          <input type="checkbox" checked={showPast} onChange={(e) => { setShowPast(e.target.checked); setPage(0); }} />
          Show past
        </label>
        <Link href="/scheduling/new" className="rounded-lg bg-[var(--ac)] px-3 py-1.5 text-sm font-medium text-[var(--on)]">
          New request
        </Link>
      </div>

      {error && <p className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-300 bg-[var(--card)] p-8 text-center text-sm text-gray-500">
          No requests yet. Use “New request” to raise one.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--card)]">
          {pageRows.map((r) => (
            <li key={r.id}>
              <Link href={`/scheduling/${r.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-[var(--sel)]">
                <span className="w-44 shrink-0 text-sm font-medium text-[var(--ac)]">{formatDateRange(r.start_date, r.end_date)}</span>
                <span className="min-w-0 flex-1 text-sm">
                  <span className="font-medium">{r.program_name}</span>
                  <span className="text-gray-500"> · {r.cities?.name}</span>
                  {r.language && <span className="text-gray-400"> · {r.language}</span>}
                  {isStaff(me) && r.teachers?.name && <span className="text-gray-400"> · {r.teachers.name}</span>}
                </span>
                <span className={`rounded-md border px-2 py-0.5 text-xs ${STATUS_STYLE[r.status] ?? ""}`}>{r.status}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {filtered.length > PAGE && (
        <div className="mt-4 flex items-center justify-center gap-3 text-sm">
          <button disabled={page === 0} onClick={() => setPage(page - 1)} className="rounded-lg border bg-[var(--card)] px-3 py-1 disabled:opacity-40">Previous</button>
          <span className="text-gray-500">{page * PAGE + 1}–{Math.min((page + 1) * PAGE, filtered.length)} of {filtered.length}</span>
          <button disabled={(page + 1) * PAGE >= filtered.length} onClick={() => setPage(page + 1)} className="rounded-lg border bg-[var(--card)] px-3 py-1 disabled:opacity-40">Next</button>
        </div>
      )}
    </div>
  );
}
