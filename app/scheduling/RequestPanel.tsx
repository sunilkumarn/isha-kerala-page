"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { ACTIVE_STATUSES, NEXT_STATUS, canTemplates, daysBetween, formatDateRange, isStaff, type RequestRow } from "@/lib/scheduling";
import { useMe } from "./MeContext";
import { Ic } from "./Icons";
import { CallBtns, persons } from "./Contact";

type Hist = { id: number; at: string; by_email: string | null; action: string | null };
type Teacher = { id: string; name: string };
type Venue = { id: string; name: string };
type Busy = { teacher_id: string | null; program_name: string; start_date: string | null; end_date: string | null };
type Plan = { teacher_id: string; start_date: string; end_date: string | null };
type Tpl = { id: string; language: string | null; variant: string | null; body: string; approved_at: string | null };

export const baseName = (n: string) => n.replace(/\s*\(Private institution\)\s*$/i, "");
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function flat(v: unknown): string {
  if (v == null || v === "") return "";
  if (Array.isArray(v)) return v.map(flat).filter(Boolean).join(", ");
  if (typeof v === "object") return Object.entries(v as Record<string, unknown>).map(([k, x]) => (flat(x) ? `${k}: ${flat(x)}` : "")).filter(Boolean).join(" · ");
  return String(v);
}
function dayWord(s: string, withYear = false) {
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${DAY[dt.getUTCDay()]} ${d} ${MON[m - 1]}${withYear ? ` ${y}` : ""}`;
}
const inr = (v: unknown) => { const n = Number(String(v).replace(/,/g, "")); return Number.isNaN(n) ? String(v) : `₹${n.toLocaleString("en-IN")}`; };

/** The full request, laid out as the sheets app's side panel: what, when, where, who to call, then what to do next. */
export default function RequestPanel({ r, onChanged }: { r: RequestRow; onChanged: () => void }) {
  const me = useMe();
  const staff = isStaff(me);
  const id = r.id;
  const d = (r.details ?? {}) as Record<string, unknown>;
  const [hist, setHist] = useState<Hist[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [busyReq, setBusyReq] = useState<Busy[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [coord, setCoord] = useState<{ name: string | null; phone: string | null }[]>([]);
  const [publishable, setPublishable] = useState(false);
  const [optional, setOptional] = useState(true);
  const [tpls, setTpls] = useState<Tpl[]>([]);
  const [tplId, setTplId] = useState("");
  const [copied, setCopied] = useState(false);
  const [pick, setPick] = useState(r.teacher_id ?? "");
  const [pending, setPending] = useState<{ teacherId: string; plans: { id: string; label: string }[] } | null>(null);
  const [cx, setCx] = useState<null | "Cancelled" | "Postponed">(null);
  const [why, setWhy] = useState("");
  const [showHist, setShowHist] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const end = r.end_date ?? r.start_date;
  const load = useCallback(async () => {
    const [h, v, ps, cp] = await Promise.all([
      supabase.from("request_history").select("id, at, by_email, action").eq("request_id", id).order("at", { ascending: false }),
      supabase.from("venues").select("id, name").eq("city_id", r.city_id).order("name"),
      supabase.from("program_setup").select("internal_portal, program_id, assignment").eq("name", r.program_name).maybeSingle(),
      supabase.from("centre_people").select("name, phone").eq("city_id", r.city_id).eq("kind", "coordinator"),
    ]);
    setHist((h.data ?? []) as Hist[]);
    setVenues((v.data ?? []) as Venue[]);
    setPublishable(!!ps.data?.internal_portal && !!ps.data?.program_id);
    setOptional((ps.data?.assignment ?? "Optional") !== "Required");
    setCoord((cp.data ?? []) as { name: string | null; phone: string | null }[]);
    if (canTemplates(me)) {
      const m = await supabase.from("message_templates").select("id, language, variant, body, approved_at").eq("status", "Approved")
        .eq("program_name", baseName(r.program_name)).order("approved_at", { ascending: false });
      const lang = r.language ?? "English";
      const list = ((m.data ?? []) as Tpl[]).filter((x) => !x.language || x.language === lang);
      setTpls(list);
      setTplId((cur) => (list.some((x) => x.id === cur) ? cur : list[0]?.id ?? ""));
    }
    if (staff) {
      const t = await supabase.from("teachers").select("id, name").eq("active", true).order("name");
      setTeachers((t.data ?? []) as Teacher[]);
      if (r.start_date && end) {
        const [rq, pl] = await Promise.all([
          supabase.from("requests").select("teacher_id, program_name, start_date, end_date").in("status", ACTIVE_STATUSES).neq("id", id).not("teacher_id", "is", null).lte("start_date", end),
          supabase.from("teacher_plans").select("teacher_id, start_date, end_date").lte("start_date", end),
        ]);
        setBusyReq(((rq.data ?? []) as Busy[]).filter((x) => (x.end_date ?? x.start_date ?? "") >= r.start_date!));
        setPlans(((pl.data ?? []) as Plan[]).filter((x) => (x.end_date ?? x.start_date) >= r.start_date!));
      }
    }
  }, [id, r.city_id, r.program_name, r.language, r.start_date, end, staff, me]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPick(r.teacher_id ?? ""); setPending(null); setCx(null); setError(null); }, [r.id, r.teacher_id]);

  const done = async () => { await load(); onChanged(); };
  const change = async (patch: Record<string, unknown>, action: string) => {
    setBusy(true); setError(null);
    const { error } = await supabase.from("requests").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
    if (error) setError(error.message);
    else { await supabase.from("request_history").insert({ request_id: id, by_email: me?.email, action, changes: patch }); await done(); }
    setBusy(false);
  };

  /** Blocked if already confirmed elsewhere on those dates; asks first if only planned elsewhere. Returns true when it is clear to assign. */
  const clear = async (teacherId: string, release: boolean) => {
    if (!teacherId || !r.start_date) return true;
    const e = end!;
    const [rq, pl, lb] = await Promise.all([
      supabase.from("requests").select("id, program_name, start_date, end_date").eq("teacher_id", teacherId).in("status", ACTIVE_STATUSES).neq("id", id).lte("start_date", e),
      supabase.from("teacher_plans").select("id, label_id, start_date, end_date").eq("teacher_id", teacherId).lte("start_date", e),
      supabase.from("plan_labels").select("id, label, program_name"),
    ]);
    const clash = (rq.data ?? []).filter((x) => (x.end_date ?? x.start_date) >= r.start_date!);
    if (clash.length) { setError(`Already confirmed on ${clash[0].program_name} (${clash[0].start_date}). Change the person on that request first.`); return false; }
    const labs = new Map((lb.data ?? []).map((l) => [l.id as string, l as { label: string; program_name: string | null }]));
    const over = (pl.data ?? []).filter((x) => (x.end_date ?? x.start_date) >= r.start_date!);
    const mine = over.filter((x) => labs.get(x.label_id as string)?.program_name === baseName(r.program_name));
    const others = over.filter((x) => !mine.includes(x));
    if (others.length && !release) {
      setPending({ teacherId, plans: others.map((x) => ({ id: x.id as string, label: labs.get(x.label_id as string)?.label ?? "another plan" })) });
      return false;
    }
    const drop = [...mine, ...others].map((x) => x.id as string);
    if (drop.length) await supabase.from("teacher_plans").delete().in("id", drop);
    setPending(null);
    return true;
  };
  const assignOnly = async (release = false) => {
    setBusy(true); setError(null);
    if (await clear(pick, release)) await change({ teacher_id: pick || null }, "Teacher changed");
    setBusy(false);
  };
  const confirm = async (release = false) => {
    setBusy(true); setError(null);
    if (await clear(pick, release)) await change({ teacher_id: pick || null, status: "Awaiting Web Update" }, "Confirmed");
    setBusy(false);
  };
  const publish = async () => {
    setBusy(true); setError(null);
    const { error } = await supabase.rpc("publish_request", { p_request: id });
    if (error) setError(error.message); else await done();
    setBusy(false);
  };
  const stop = async () => {
    if (!cx) return;
    await change({ status: cx, details: { ...d, cxReason: why.trim() } }, `Status: ${r.status} → ${cx}${why.trim() ? ` (${why.trim()})` : ""}`);
    setCx(null); setWhy("");
  };

  const busyOf = (tid: string) => busyReq.find((x) => x.teacher_id === tid);
  const free = useMemo(() => teachers.filter((t) => !busyReq.some((x) => x.teacher_id === t.id) && !plans.some((x) => x.teacher_id === t.id)), [teachers, busyReq, plans]);
  const filled = useMemo(() => {
    const tpl = tpls.find((x) => x.id === tplId);
    if (!tpl) return "";
    const val: Record<string, string> = {
      centre: r.cities?.name ?? "", program: r.program_name, dates: formatDateRange(r.start_date, r.end_date),
      time: flat(d.time ?? d.startTime ?? ""), venue: r.venues?.name ?? flat(d.venueText), pincode: flat(d.pincode), map: flat(d.map),
      link: flat(d.regLink), contact: flat(d.contact1), fee: flat(d.fee), language: r.language ?? "", date: formatDateRange(r.start_date, r.end_date),
      days: r.start_date ? String(daysBetween(r.start_date, r.end_date ?? r.start_date) + 1) : "",
    };
    return tpl.body.replace(/\{(\w+)\}/g, (m, k) => (val[k] ? val[k] : m));
  }, [tpls, tplId, r, d]);

  const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  const status = r.status;
  const nextOk = NEXT_STATUS[status] ?? [];
  const canStop = staff && (status === "Submitted" || status === "Awaiting Web Update" || status === "Web updated");
  const dates = r.start_date ? (r.end_date && r.end_date !== r.start_date ? `${dayWord(r.start_date)} to ${dayWord(r.end_date, true)}` : dayWord(r.start_date, true)) : "Date to be decided";
  const meta = [r.end_date && r.start_date && r.end_date !== r.start_date ? `${daysBetween(r.start_date, r.end_date) + 1} days` : "", r.language,
    flat(d.institution) ? "Private institution" : "", d.regExpected ? `${flat(d.regExpected)} expected` : ""].filter(Boolean).join(" · ");
  const venue = r.venues?.name ?? flat(d.venueText);
  const hall = d.hallBooked === "Yes" ? "y" : d.hallBooked === "No" ? "n" : "";
  const cc = coord.flatMap((p) => persons(p.name, p.phone));
  const sender = flat(d.sender);
  const person = persons(sender, flat(d.senderPhone));
  const reason = flat(d.cxReason);
  const lookup = (tid: string) => teachers.find((t) => t.id === tid)?.name;

  return (
    <div className="rq pdp">
      <div className="pdh">
        <div className="pdt"><b>{baseName(r.program_name)} · {r.cities?.name}</b><span>{staff && sender ? `Sent by ${sender}` : ""}</span></div>
        {meta && <div className="pdm">{meta}</div>}
      </div>

      <div className="info">
        <div className="ln"><Ic n="clock" /><div><b>{dates}</b></div></div>
        {!!(venue || d.pincode || d.map) && (
          <div className="ln"><Ic n="pin" /><div>{[venue, flat(d.pincode)].filter(Boolean).join(" · ")}{d.map ? <>{venue || d.pincode ? " · " : ""}<a className="lk" href={String(d.map)} target="_blank" rel="noreferrer">Map</a></> : null}</div></div>
        )}
        {cc.map((p, i) => (
          <div className="ln" key={i}><Ic n="phone" /><div>Contact: {p.name} {p.phones.map((n) => <span key={n}>{n} <CallBtns n={n} /></span>)}</div></div>
        ))}
        {person.some((p) => p.phones.length) && person.map((p, i) => p.phones.length ? (
          <div className="ln" key={`s${i}`}><Ic n="user" /><div>Sent by {p.name} {p.phones.map((n) => <span key={n}>{n} <CallBtns n={n} /></span>)}</div></div>
        ) : null)}
        {[d.contact1, d.contact2].map((n, i) => n ? (
          <div className="ln" key={`c${i}`}><Ic n="phone" /><div>Inquiry{i ? " 2" : ""} <b>{flat(n)}</b> <CallBtns n={flat(n)} /></div></div>
        ) : null)}
      </div>

      <div className="flags" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {hall && <span className={`fg ${hall}`}><Ic n={hall === "y" ? "check" : "x"} />{hall === "y" ? "Hall booked" : "Hall not booked"}</span>}
        {d.hallRent !== undefined && d.hallRent !== "" && <span className="fg v"><Ic n="rupee" />Rent {inr(d.hallRent)}</span>}
        {d.fee !== undefined && d.fee !== "" && <span className="fg v"><Ic n="rupee" />Fee {inr(d.fee)}</span>}
        {d.gamesGround === "Yes" && <span className="fg y"><Ic n="check" />Games ground</span>}
        {d.classMaterials === "Yes" && <span className="fg y"><Ic n="check" />Class materials</span>}
        {d.youth === "Yes" && <span className="fg v"><Ic n="user" />Youth program</span>}
      </div>

      {!!(d.creativeName || d.creativePhone || d.note || d.regLink) && (
        <div className="xgs">
          {!!(d.creativeName || d.creativePhone) && (
            <div className="xg"><div className="xh">Creative delivery contact</div>
              {persons(flat(d.creativeName), flat(d.creativePhone)).map((p, i) => (
                <div className="ln" key={i}><Ic n="phone" /><div>{p.name} {p.phones.map((n) => <span key={n}><b>{n}</b> <CallBtns n={n} /></span>)}</div></div>
              ))}
            </div>
          )}
          {!!(d.note || d.regLink) && (
            <div className="xg"><div className="xh">Notes</div>
              {d.note ? <div className="ln"><Ic n="info" /><div>{flat(d.note)}</div></div> : null}
              {d.regLink ? <div className="ln"><Ic n="ext" /><div><a className="lk" href={String(d.regLink)} target="_blank" rel="noreferrer">Registration link</a></div></div> : null}
            </div>
          )}
        </div>
      )}

      {reason && (status === "Cancelled" || status === "Postponed") && (
        <div className="rb"><div className="why"><div>{status}: {reason}</div></div></div>
      )}

      {error && <div className="rb"><div className="why"><div>{error}</div></div></div>}

      {staff && status === "Submitted" && (
        <div className="rb">
          <div className="info" style={{ background: "var(--chip)", borderRadius: 10, padding: "10px 12px", fontSize: 13 }}>
            <div className="ln"><Ic n="person" /><div>
              {optional ? "No Ishanga is needed unless you choose one. " : ""}
              {free.length ? <>Free{r.start_date ? ` on ${r.start_date === end ? dayWord(r.start_date).slice(4) : `${dayWord(r.start_date).slice(4)} to ${dayWord(end!).slice(4)}`}` : ""}: {free.slice(0, 5).map((t) => t.name).join(", ")}{free.length > 5 ? ` and ${free.length - 5} more` : ""}. </> : null}
              <Link href="/scheduling/ishangas" className="lk">View in Ishanga scheduling</Link>
            </div></div>
          </div>
          <div className="asg" style={{ marginTop: 10 }}>
            <div className="asl">Ishanga{optional ? " (optional)" : ""}</div>
            <div className="asr">
              <select aria-label="Ishanga" value={pick} disabled={busy} onChange={(e) => { setPick(e.target.value); setPending(null); }}>
                <option value="">Select Ishanga</option>
                {teachers.map((t) => { const b = busyOf(t.id); return <option key={t.id} value={t.id} disabled={!!b}>{t.name}{b ? ` (busy: ${b.program_name})` : ""}</option>; })}
              </select>
              <button disabled={busy || (!pick && !optional)} onClick={() => confirm()}>Confirm</button>
            </div>
            <div className="sub">{optional ? "Pick a person if someone is going, or press Confirm to go ahead without one." : "Pick the person, then press Confirm."}</div>
          </div>
        </div>
      )}

      {staff && (status === "Awaiting Web Update" || status === "Web updated") && (!r.start_date || r.start_date >= today) && (
        <div className="rb">
          <div className="asg">
            <div className="asl">Ishanga</div>
            <div className="asr">
              <select aria-label="Ishanga" value={pick} disabled={busy} onChange={(e) => { setPick(e.target.value); setPending(null); }}>
                <option value="">Not assigned</option>
                {teachers.map((t) => { const b = busyOf(t.id); return <option key={t.id} value={t.id} disabled={!!b}>{t.name}{b ? ` (busy: ${b.program_name})` : ""}</option>; })}
              </select>
              <button disabled={busy || pick === (r.teacher_id ?? "")} onClick={() => assignOnly()}>Reassign</button>
            </div>
            <div className="why opt">Reassign anytime until the program starts. The request stays &ldquo;{status === "Web updated" ? "Web updated" : "Confirmed"}&rdquo;. If the name is on the website or a creative, tell the web update team.</div>
          </div>
        </div>
      )}
      {(!staff || status === "Cancelled" || status === "Postponed" || status === "Archived" || (r.start_date && r.start_date < today && status !== "Submitted")) && r.teachers?.name && (
        <div className="ln" style={{ marginTop: 12 }}><Ic n="person" /><div>Ishanga <b>{r.teachers.name}</b></div></div>
      )}

      {pending && (
        <div className="rb">
          <div className="why opt" style={{ color: "var(--ink)" }}>{lookup(pending.teacherId)} is planned on {pending.plans.map((x) => x.label).join(", ")} on these dates. Releasing removes that plan completely.</div>
          <div className="acts" style={{ marginTop: 8 }}>
            <button disabled={busy} onClick={() => (status === "Submitted" ? confirm(true) : assignOnly(true))}>Release and assign</button>
            <button className="o" onClick={() => setPending(null)}>Cancel</button>
          </div>
        </div>
      )}

      {staff && (
        <div className="venuebox rb">
          <label className="lb" style={{ fontSize: 12, fontWeight: 600, color: "var(--mut)" }}>Venue</label>
          <select disabled={busy} value={r.venue_id ?? ""} onChange={(e) => change({ venue_id: e.target.value || null }, "Venue changed")}>
            <option value="">{d.venueText ? `Not set (centre typed: ${String(d.venueText)})` : "Not decided yet"}</option>
            {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
          {status === "Awaiting Web Update" && publishable && !r.venue_id && <div className="why"><div>Publishing needs a venue from the list. A venue typed by the centre must be added to the venue list first.</div></div>}
        </div>
      )}

      {cx ? (
        <div className="rb">
          <div className="asl" style={{ fontWeight: 700, marginBottom: 6 }}>{cx === "Cancelled" ? "Cancel" : "Postpone"} this program</div>
          <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Reason (kept with the request)" aria-label="Reason" />
          <div className="acts" style={{ marginTop: 8 }}>
            <button disabled={busy} onClick={stop}>{cx === "Cancelled" ? "Cancel program" : "Postpone program"}</button>
            <button className="o" onClick={() => setCx(null)}>Keep it</button>
          </div>
        </div>
      ) : (
        <div className="acts" style={{ marginTop: 12 }}>
          {staff && status === "Submitted" && <Link href={`/scheduling/${id}/edit`} className="o" style={{ display: "inline-flex", alignItems: "center", minHeight: 38, padding: "0 14px", borderRadius: 10, border: "1.5px solid var(--ac)", color: "var(--ac)", fontWeight: 600, fontSize: 14, textDecoration: "none" }}>Edit request</Link>}
          {staff && status === "Awaiting Web Update" && (publishable
            ? <button disabled={busy} onClick={publish}>Publish to website</button>
            : <button disabled={busy} onClick={() => change({ status: "Web updated" }, "Status: Awaiting Web Update → Web updated")}>Mark web updated</button>)}
          {staff && status === "Web updated" && <button className="o" disabled={busy} onClick={() => change({ status: "Archived" }, "Status: Web updated → Archived")}>Archive</button>}
          {staff && (status === "Cancelled" || status === "Postponed") && nextOk.some((n) => n.to === "Submitted") && (
            <button className="o" disabled={busy} onClick={() => change({ status: "Submitted" }, `Status: ${status} → Submitted`)}>Move back to Requests</button>
          )}
          {canStop && (
            <>
              <button className="o" onClick={() => setCx("Postponed")}>Postpone</button>
              <button className="o dg" onClick={() => setCx("Cancelled")}>Cancel program</button>
            </>
          )}
          {!staff && <span className="sub">The scheduling team will confirm this request.</span>}
        </div>
      )}

      {canTemplates(me) && status !== "Cancelled" && status !== "Postponed" && (
        <div className="rb xg" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
          <div className="xh">WhatsApp message</div>
          {tpls.length === 0 ? (
            <div className="sub">No approved template for this program and language yet. Add one under Settings → Templates.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {tpls.length > 1 && (
                <select value={tplId} onChange={(e) => setTplId(e.target.value)} style={{ maxWidth: 280 }}>
                  {tpls.map((x) => <option key={x.id} value={x.id}>{x.variant ?? "Standard"}{x.language ? ` · ${x.language}` : ""}</option>)}
                </select>
              )}
              <textarea readOnly value={filled} style={{ width: "100%", minHeight: 140, font: "inherit", fontSize: 14, border: "1.5px solid var(--line)", borderRadius: 10, padding: 10, background: "var(--card)", color: "var(--ink)" }} />
              <div className="acts">
                <button onClick={async () => { try { await navigator.clipboard.writeText(filled); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* select manually */ } }}>{copied ? "Copied" : "Copy message"}</button>
                {/\{\w+\}/.test(filled) && <span className="sub">Some fill-ins are still empty on this request.</span>}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="rb xg">
        <button type="button" className="o" onClick={() => setShowHist(!showHist)}>{showHist ? "Hide history" : `History (${hist.length})`}</button>
        {showHist && (
          <div style={{ marginTop: 8 }}>
            {hist.map((h) => (
              <div className="actr" key={h.id}><span className="when">{new Date(h.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span><span>{h.action} <span className="sub">— {h.by_email}</span></span></div>
            ))}
            {hist.length === 0 && <div className="sub">No history yet.</div>}
          </div>
        )}
      </div>
    </div>
  );
}
