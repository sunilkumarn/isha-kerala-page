"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Who } from "./whoName";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { loadHathaTest } from "@/lib/hathaPrograms";
import { Ic } from "./Icons";

type Hist = { id: number; at: string; by_email: string | null; by_name?: string | null; action: string | null; changes: Record<string, unknown> | null; request_id: string; requests: { program_name: string; start_date: string | null; creative_state: string | null; place: string | null; cities: { name: string } | null } | null };
type Ev = { id: number; at: string; kind: "cx" | "vn" | "ct" | "ic"; title: string; line: string; reqId: string; by: string };

const SEEN = "sch.bell.seen";
const DAYS = 14;
const KIND: Record<Ev["kind"], string> = { cx: "Cancelled", vn: "Venue changed", ct: "Contact changed", ic: "Ishanga calendar" };
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
};
const base = (n: string) => n.replace(/\s*\(Private institution\)\s*$/i, "");

/** A very light notification bell. It reads the request history (cancelled with its reason, and venue changed) of the last two weeks,
 *  leaves out what the person did themselves, and remembers in this browser when they last looked. No extra tables, no polling. */
export default function Bell({ email, to, seenAt, startedOnly, teams, hathaOnly = false }: { hathaOnly?: boolean; email: string; to: string; seenAt?: string | null; startedOnly?: boolean; teams?: string[] | "all" }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [evs, setEvs] = useState<Ev[]>([]);
  const [seen, setSeen] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // When this person last looked is kept on their own account (app_users.bell_seen_at, which arrives with the sign-in read, so no extra call).
  // Until SQL 105 exists (seenAt undefined) it falls back to this browser.
  const server = seenAt !== undefined;
  useEffect(() => {
    let v = server && seenAt ? Date.parse(seenAt) : NaN;
    if (!server) { try { v = Date.parse(localStorage.getItem(SEEN) ?? ""); } catch { /* first visit */ } }
    if (Number.isNaN(v)) {
      // First time ever: start from now, so nothing old shows as new.
      v = Date.now();
      if (server) supabase.rpc("mark_bell_seen").then(() => undefined);
      else { try { localStorage.setItem(SEEN, new Date(v).toISOString()); } catch { /* not remembered */ } }
    }
    setSeen(v);
  }, [server, seenAt]);

  // Few calls: one read when the page opens (none if a read from the last 10 minutes is kept in this tab),
  // and one more only if the bell is opened and the data is over 2 minutes old. No timers, no polling.
  const CACHE = "sch.bell.cache";
  const fetchedAt = useRef(0);
  const load = useCallback(async (force = false, maxAge = 10 * 60000) => {
    if (!force) {
      try {
        const c = JSON.parse(sessionStorage.getItem(CACHE) ?? "null") as { t: number; e: string; evs: Ev[] } | null;
        if (c && c.e === email && Date.now() - c.t < maxAge) { fetchedAt.current = c.t; setEvs(c.evs); return; }
      } catch { /* no cache */ }
    }
    const since = new Date(Date.now() - DAYS * 864e5).toISOString();
    const { data, error } = await supabase
      .from("request_history")
      .select("id, at, by_email, by_name, action, changes, request_id, requests(program_name, start_date, creative_state, place:details->>place, cities(name))")
      .or("action.ilike.%Cancelled%,action.eq.Venue changed,action.eq.Contact changed,action.eq.Ishanga calendar changed")
      .gte("at", since)
      .order("at", { ascending: false })
      .limit(20);
    if (error) return;
    // Hatha Scheduling alone hears about Hatha programs only; if they cannot be told apart, about none.
    const mine = hathaOnly ? await loadHathaTest().catch(() => () => false) : null;
    const out: Ev[] = [];
    ((data ?? []) as unknown as Hist[]).forEach((h) => {
      if (!h.action || !h.requests || (h.by_email ?? "").toLowerCase() === email.toLowerCase()) return;
      if (mine && !mine(h.requests.program_name)) return;
      // The creative coordinator hears about a request only once its creative is under way (assigned or beyond), not while it is still to make.
      if (startedOnly && !h.requests.creative_state) return;
      const place = `${base(h.requests.program_name)} · ${[h.requests.cities?.name, h.requests.place?.trim()].filter(Boolean).join(" · ")}`;
      const st = /^Status: .*→ Cancelled(?: \((.*)\))?$/.exec(h.action);
      if (st) {
        const need = (h.changes ?? {}) as { needs?: string[] };
        // A cancellation saved after the automatic rules says which teams hold the old plans; older ones carry no list and show to everyone.
        if (teams && teams !== "all" && Array.isArray(need.needs) && !need.needs.some((t) => teams.includes(t))) return;
        out.push({ id: h.id, at: h.at, kind: "cx", title: place, line: st[1] ? `Reason: ${st[1]}` : "No reason given", reqId: h.request_id, by: h.by_name || h.by_email || "" }); return;
      }
      if (h.action === "Contact changed") {
        const c = (h.changes ?? {}) as { from?: string; to?: string; needs?: string[] };
        // Schedulers hear of every change; a team hears only when the change said it holds the old number.
        if (teams && teams !== "all" && !(c.needs ?? []).some((t) => teams.includes(t))) return;
        out.push({ id: h.id, at: h.at, kind: "ct", title: place, line: c.from && c.to ? `${c.from} to ${c.to}` : "The enquiry contact changed", reqId: h.request_id, by: h.by_name || h.by_email || "" });
        return;
      }
      if (h.action === "Ishanga calendar changed") {
        // A sync of the Ishanga calendar sheet changed an assigned Ishanga's day. For the scheduling volunteers (and admins) only.
        if (teams !== "all") return;
        const c = (h.changes ?? {}) as { lines?: string[] };
        const line = (c.lines ?? []).map((x) => x.replace(/ \(request at [^)]*\)$/, "")).join("; ");
        out.push({ id: h.id, at: h.at, kind: "ic", title: place, line: line || "The Ishanga's plan changed in the sheet", reqId: h.request_id, by: h.by_name || h.by_email || "" });
        return;
      }
      if (h.action === "Venue changed") {
        const c = (h.changes ?? {}) as { from?: string; to?: string; needs?: string[] };
        // Changes saved after the automatic rules say which teams hold the old venue; older ones carry no list and show to everyone.
        if (teams && teams !== "all" && Array.isArray(c.needs) && !c.needs.some((t) => teams.includes(t))) return;
        out.push({ id: h.id, at: h.at, kind: "vn", title: place, line: c.from && c.to ? `${c.from} to ${c.to}` : "The centre changed the venue", reqId: h.request_id, by: h.by_name || h.by_email || "" });
      }
    });
    const evs = out.slice(0, 20);
    setEvs(evs);
    fetchedAt.current = Date.now();
    try { sessionStorage.setItem(CACHE, JSON.stringify({ t: fetchedAt.current, e: email, evs })); } catch { /* not cached */ }
  }, [email, startedOnly, teams, hathaOnly]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", h); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", h); document.removeEventListener("keydown", k); };
  }, [open]);

  const unread = seen === null ? 0 : evs.filter((e) => Date.parse(e.at) > seen).length;
  const markRead = () => {
    if (!unread) return;
    const now = Date.now(); setSeen(now);
    if (server) supabase.rpc("mark_bell_seen").then(() => undefined);
    else { try { localStorage.setItem(SEEN, new Date(now).toISOString()); } catch { /* not remembered */ } }
  };

  return (
    <div className="bellw" ref={ref}>
      <button type="button" className="bellb" aria-haspopup="dialog" aria-expanded={open} aria-label={unread ? `Notifications, ${unread} new` : "Notifications"} onClick={() => { if (!open && Date.now() - fetchedAt.current > 2 * 60000) void load(true); setOpen(!open); }}>
        <Ic n="bell" />{unread > 0 && <i aria-hidden="true">{unread > 9 ? "9+" : unread}</i>}
      </button>
      {open && (
        <div className="bellp" role="dialog" aria-label="Notifications">
          <div className="bellh"><b>Notifications</b>{unread > 0 && <button type="button" className="belll" onClick={markRead}>Mark all as read</button>}</div>
          {evs.length === 0 ? <div className="bellx">No cancellations or venue changes in the last {DAYS} days.</div> : evs.map((e) => (
            <button key={e.id} type="button" className={`belli k-${e.kind}${seen !== null && Date.parse(e.at) > seen ? " new" : ""}`} onClick={() => { setOpen(false); markRead(); if (to.endsWith("=")) router.push(`${to}${e.reqId}`);
            else { try { sessionStorage.setItem("sch.openreq", e.reqId); } catch { /* the page still opens */ } router.push(to); window.dispatchEvent(new CustomEvent("sch:open", { detail: e.reqId })); } }}>
              <span className="belld" aria-hidden="true" />
              <span className="bellt"><b>{KIND[e.kind]}</b> {e.title}<small>{e.line}</small><small>{ago(e.at)}{e.by ? <> · <Who email={e.by} /></> : null}</small></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
