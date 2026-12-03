"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { ACTIVE_STATUSES, NEXT_STATUS, daysBetween, STATUS_STYLE, canTemplates, formatDateRange, isStaff, type RequestRow } from "@/lib/scheduling";
import { useMe } from "../MeContext";

type Hist = { id: number; at: string; by_email: string | null; action: string | null; changes: Record<string, unknown> | null };
type Teacher = { id: string; name: string };
type Venue = { id: string; name: string };



const NICE: Record<string, string> = {
  sender: "Asked by", senderPhone: "Their number", hallBooked: "Hall booked", hallRent: "Hall rent (₹)", regExpected: "Expected registrations",
  pincode: "Pincode", map: "Map link", contact1: "Inquiry contact 1", contact2: "Inquiry contact 2", gamesGround: "Games ground",
  classMaterials: "Class materials", batches: "Batches", youth: "Youth program", creativeName: "Creative contact", creativePhone: "Creative phone",
  note: "Note", origin: "Raised by", venueText: "Venue (typed by centre)", visitType: "Type of visit", boarding: "Boarding point",
  departDate: "Departure date", departTime: "Departure time", arriveDate: "Arrival date", arriveTime: "Arrival time", regLink: "Registration link",
  fee: "Fee (₹)", occasion: "Occasion", offerings: "Offerings",
};
const SKIP = new Set(["form", "closingMorning"]);
function flat(v: unknown): string {
  if (v == null || v === "") return "";
  if (Array.isArray(v)) return v.map(flat).filter(Boolean).join(", ");
  if (typeof v === "object") return Object.entries(v as Record<string, unknown>).map(([k, x]) => (flat(x) ? `${k}: ${flat(x)}` : "")).filter(Boolean).join(" · ");
  return String(v);
}
function detailRows(d: Record<string, unknown>): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(d)) {
    if (SKIP.has(k)) continue;
    const t = flat(v);
    if (!t || t === "No" && k === "youth") continue;
    out.push([NICE[k] ?? (k === "practices" ? "Hatha programs" : k === "institution" ? "Private institution" : k === "temple" ? "Temple" : k), t]);
  }
  return out;
}

type Tpl = { id: string; language: string | null; variant: string | null; body: string; approved_at: string | null };
const baseName = (n: string) => n.replace(/\s*\(Private institution\)\s*$/i, "");

export default function RequestDetail() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const staff = isStaff(me);
  const [r, setR] = useState<RequestRow | null>(null);
  const [hist, setHist] = useState<Hist[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [publishable, setPublishable] = useState(false);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [pending, setPending] = useState<{ teacherId: string; plans: { id: string; label: string }[] } | null>(null);
  const [tpls, setTpls] = useState<Tpl[]>([]);
  const [tplId, setTplId] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const [a, h] = await Promise.all([
      supabase.from("requests").select("*, cities(name), venues(name), teachers(name)").eq("id", id).maybeSingle(),
      supabase.from("request_history").select("id, at, by_email, action, changes").eq("request_id", id).order("at", { ascending: false }),
    ]);
    if (a.error) setError(a.error.message);
    setR((a.data ?? null) as RequestRow | null);
    if (a.data) {
      const ps = await supabase.from("program_setup").select("internal_portal, program_id").eq("name", (a.data as RequestRow).program_name).maybeSingle();
      setPublishable(!!ps.data?.internal_portal && !!ps.data?.program_id);
    }
    setHist((h.data ?? []) as Hist[]);
    if (a.data) {
      const v = await supabase.from("venues").select("id, name").eq("city_id", (a.data as RequestRow).city_id).order("name");
      setVenues((v.data ?? []) as Venue[]);
    }
    if (a.data && canTemplates(me)) {
      const m = await supabase.from("message_templates").select("id, language, variant, body, approved_at").eq("status", "Approved")
        .eq("program_name", baseName((a.data as RequestRow).program_name)).order("approved_at", { ascending: false });
      const lang = (a.data as RequestRow).language ?? "English";
      const list = ((m.data ?? []) as Tpl[]).filter((x) => !x.language || x.language === lang);
      setTpls(list);
      setTplId((cur) => (list.some((x) => x.id === cur) ? cur : list[0]?.id ?? ""));
    }
    if (staff) {
      const t = await supabase.from("teachers").select("id, name").eq("active", true).order("name");
      setTeachers((t.data ?? []) as Teacher[]);
    }
  }, [id, staff, me]);
  useEffect(() => { load(); }, [load]);

  const change = async (patch: Record<string, unknown>, action: string) => {
    setBusy(true); setError(null);
    const { error } = await supabase.from("requests").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) setError(error.message);
    else {
      await supabase.from("request_history").insert({ request_id: id, by_email: me?.email, action, changes: patch });
      await load();
    }
    setBusy(false);
  };

  // Assigning an Ishanga: blocked if already confirmed elsewhere on those dates; asks first if only planned elsewhere.
  const assign = async (teacherId: string, release = false) => {
    if (!r || !teacherId || !r.start_date) return change({ teacher_id: teacherId || null }, "Teacher changed");
    setError(null);
    const end = r.end_date ?? r.start_date;
    const [rq, pl, lb] = await Promise.all([
      supabase.from("requests").select("id, program_name, start_date, end_date").eq("teacher_id", teacherId).in("status", ACTIVE_STATUSES).neq("id", id).lte("start_date", end),
      supabase.from("teacher_plans").select("id, label_id, start_date, end_date").eq("teacher_id", teacherId).lte("start_date", end),
      supabase.from("plan_labels").select("id, label, program_name"),
    ]);
    const clash = (rq.data ?? []).filter((x) => (x.end_date ?? x.start_date) >= r.start_date!);
    if (clash.length) {
      setError(`Already confirmed on ${clash[0].program_name} (${clash[0].start_date}). Change the person on that request first.`);
      return;
    }
    const labs = new Map((lb.data ?? []).map((l) => [l.id as string, l as { label: string; program_name: string | null }]));
    const overlapping = (pl.data ?? []).filter((x) => (x.end_date ?? x.start_date) >= r.start_date!);
    const mine = overlapping.filter((x) => labs.get(x.label_id as string)?.program_name === baseName(r.program_name)); // the plan this request fulfils
    const others = overlapping.filter((x) => !mine.includes(x));
    if (others.length && !release) {
      setPending({ teacherId, plans: others.map((x) => ({ id: x.id as string, label: labs.get(x.label_id as string)?.label ?? "another plan" })) });
      return;
    }
    const drop = [...mine, ...others].map((x) => x.id as string);
    if (drop.length) await supabase.from("teacher_plans").delete().in("id", drop);
    setPending(null);
    await change({ teacher_id: teacherId }, "Teacher changed");
  };

  const filled = (() => {
    const tpl = tpls.find((x) => x.id === tplId);
    if (!tpl || !r) return "";
    const dd = (r.details ?? {}) as Record<string, unknown>;
    const val: Record<string, string> = {
      centre: r.cities?.name ?? "", program: r.program_name, dates: formatDateRange(r.start_date, r.end_date),
      time: flat(dd.time ?? dd.startTime ?? ""), venue: r.venues?.name ?? flat(dd.venueText), pincode: flat(dd.pincode), map: flat(dd.map),
      link: flat(dd.regLink), contact: flat(dd.contact1), fee: flat(dd.fee),
      language: r.language ?? "", date: formatDateRange(r.start_date, r.end_date),
      days: r.start_date ? String(daysBetween(r.start_date, r.end_date ?? r.start_date) + 1) : "",
    };
    return tpl.body.replace(/\{(\w+)\}/g, (m, k) => (val[k] ? val[k] : m));
  })();

  const publish = async () => {
    setBusy(true); setError(null);
    const { error } = await supabase.rpc("publish_request", { p_request: id });
    if (error) setError(error.message);
    else await load();
    setBusy(false);
  };

  if (!r) return error ? <p className="text-sm text-rose-700">{error}</p> : <p className="text-sm text-gray-500">Loading…</p>;
  const d = (r.details ?? {}) as Record<string, unknown>;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <Link href="/scheduling" className="text-sm text-[var(--ac)] underline">← Back to requests</Link>
        {staff && <Link href={`/scheduling/${id}/edit`} className="btn o" style={{ display: "inline-flex", alignItems: "center", textDecoration: "none" }}>Edit request</Link>}
      </div>
      <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-6">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold text-[var(--ac)]">{r.program_name}</h1>
            <p className="text-sm text-gray-600">{r.cities?.name} · {formatDateRange(r.start_date, r.end_date)}</p>
          </div>
          <span className={`rounded-md border px-2 py-0.5 text-xs ${STATUS_STYLE[r.status] ?? ""}`}>{r.status}</span>
        </div>

        <dl className="mt-4 grid grid-cols-[10rem_1fr] gap-y-2 text-sm">
          {r.language && (<><dt className="text-gray-500">Language</dt><dd>{r.language}</dd></>)}
          <dt className="text-gray-500">Venue</dt>
          <dd>
            {staff ? (
              <select disabled={busy} value={r.venue_id ?? ""} className="max-w-full rounded-lg border border-gray-300 bg-[var(--card)] px-2 py-1"
                onChange={(e) => change({ venue_id: e.target.value || null }, "Venue changed")}>
                <option value="">{d.venueText ? `Not set (centre typed: ${String(d.venueText)})` : "Not decided yet"}</option>
                {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            ) : (r.venues?.name ?? (d.venueText ? String(d.venueText) : "Not decided yet"))}
          </dd>
          {detailRows(d).map(([k, v]) => (<><dt key={`${k}t`} className="text-gray-500">{k}</dt><dd key={`${k}d`}>{v}</dd></>))}
          <dt className="text-gray-500">Created by</dt><dd>{r.created_by}</dd>
          {staff && (<>
            <dt className="text-gray-500">Teacher</dt>
            <dd>
              <select disabled={busy} value={r.teacher_id ?? ""} className="rounded-lg border border-gray-300 bg-[var(--card)] px-2 py-1"
                onChange={(e) => assign(e.target.value)}>
                <option value="">Not assigned</option>
                {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              {pending && (
                <div className="info" style={{ marginTop: 8 }}>
                  {teachers.find((x) => x.id === pending.teacherId)?.name} is planned on {pending.plans.map((x) => x.label).join(", ")} on these dates. Releasing removes that plan completely.
                  <div className="row" style={{ marginTop: 8 }}>
                    <button className="btn" disabled={busy} onClick={() => assign(pending.teacherId, true)}>Release and assign</button>
                    <button className="btn o" onClick={() => setPending(null)}>Cancel</button>
                  </div>
                </div>
              )}
            </dd>
          </>)}
        </dl>

        {error && <p className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        {staff && (NEXT_STATUS[r.status] ?? []).length > 0 && (
          <div className="mt-5 flex flex-wrap gap-2 border-t border-[var(--line)] pt-4">
            {r.status === "Awaiting Web Update" && publishable && (
              <button disabled={busy} onClick={publish} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-medium text-[var(--on)] disabled:opacity-60">
                Publish to website
              </button>
            )}
            {(NEXT_STATUS[r.status] ?? [])
              .filter((n) => !(n.to === "Web updated" && publishable))
              .map((n) => (
              <button key={n.to} disabled={busy} onClick={() => change({ status: n.to }, `Status: ${r.status} → ${n.to}`)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium disabled:opacity-60 ${n.to === "Cancelled" ? "border border-rose-300 text-rose-700" : "bg-[var(--ac)] text-[var(--on)]"}`}>
                {n.label}
              </button>
            ))}
          </div>
        )}
        {staff && r.status === "Awaiting Web Update" && publishable && !r.venue_id && (
          <p className="mt-3 text-xs text-amber-700">Publishing needs a venue from the venue list. A new venue typed by the centre must be added to the venue list first.</p>
        )}
        {!staff && <p className="mt-4 text-xs text-gray-500">The scheduling team will confirm this request.</p>}
      </div>

      {canTemplates(me) && (
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-6">
          <h2 className="mb-3 text-sm font-semibold text-[var(--ac)]">WhatsApp message</h2>
          {tpls.length === 0 ? (
            <p className="text-sm text-gray-500">No approved template for this program and language yet. Add one under Settings → Templates.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {tpls.length > 1 && (
                <select value={tplId} onChange={(e) => setTplId(e.target.value)} style={{ maxWidth: 280 }}>
                  {tpls.map((x) => <option key={x.id} value={x.id}>{x.variant ?? "Standard"}{x.language ? ` · ${x.language}` : ""}</option>)}
                </select>
              )}
              <textarea readOnly value={filled} style={{ width: "100%", minHeight: 160 }} />
              <div className="row">
                <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(filled); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* select manually */ } }}>
                  {copied ? "Copied" : "Copy message"}
                </button>
                {/\{\w+\}/.test(filled) && <span className="sub">Some fill-ins are still empty on this request.</span>}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-[var(--line)] bg-[var(--card)] p-6">
        <h2 className="mb-3 text-sm font-semibold text-[var(--ac)]">History</h2>
        <ul className="space-y-2 text-sm">
          {hist.map((h) => (
            <li key={h.id} className="flex gap-3">
              <span className="w-36 shrink-0 text-xs text-gray-500">{new Date(h.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span>
              <span>{h.action} <span className="text-gray-500">— {h.by_email}</span></span>
            </li>
          ))}
          {hist.length === 0 && <li className="text-gray-500">No history yet.</li>}
        </ul>
      </div>
    </div>
  );
}
