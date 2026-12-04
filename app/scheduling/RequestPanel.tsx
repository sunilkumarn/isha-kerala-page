"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { ACTIVE_STATUSES, NEXT_STATUS, canTemplates, daysBetween, formatDateRange, isStaff, type RequestRow } from "@/lib/scheduling";
import { useMe } from "./MeContext";
import { Ic } from "./Icons";
import { CallBtns, persons } from "./Contact";
import { suggestForNewVenue } from "@/lib/venueMl";
import VenueMl, { type VenueMlRow } from "./VenueMl";
import BoardingMl from "./BoardingMl";
import InstMl from "./InstMl";
import { hathaCheck, ieCheck, loadFeeCtx, rupees, IE_PCT, type FeeCtx } from "@/lib/feecheck";

type Hist = { id: number; at: string; by_email: string | null; action: string | null };
type Teacher = { id: string; name: string; capabilities: string[]; tags: string[] };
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
const tm = (x: string) => { const [h, m] = x.split(":").map(Number); if (Number.isNaN(h)) return x; return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`; };
function shortRange(a?: string | null, b?: string | null) {
  if (!a) return "";
  const [, m1, d1] = a.split("-").map(Number);
  if (!b || b === a) return `${d1} ${MON[m1 - 1]}`;
  const [, m2, d2] = b.split("-").map(Number);
  return m1 === m2 ? `${d1}–${d2} ${MON[m1 - 1]}` : `${d1} ${MON[m1 - 1]}–${d2} ${MON[m2 - 1]}`;
}
const S = (x: unknown) => flat(x);
const inr = (v: unknown) => { const n = Number(String(v).replace(/,/g, "")); return Number.isNaN(n) ? String(v) : `₹${n.toLocaleString("en-IN")}`; };

/** The full request, laid out as the sheets app's side panel: what, when, where, who to call, then what to do next. */
/** A small copy icon beside a detail, for the web update and creative teams who paste these into the portal or a poster. */
function Cp({ text, on }: { text: string; on: boolean }) {
  const [ok, setOk] = useState(false);
  if (!on || !text.trim()) return null;
  return (
    <button type="button" className="cpi" aria-label={`Copy ${text}`} title="Copy" onClick={(e) => { e.stopPropagation(); try { navigator.clipboard.writeText(text).then(() => { setOk(true); setTimeout(() => setOk(false), 1200); }, () => {}); } catch { /* ignore */ } }}>
      <Ic n={ok ? "check" : "copy"} />
    </button>
  );
}

/** creative: the creative team sees the same details, without the scheduling actions, history or message. */
export default function RequestPanel({ r, onChanged, creative = false, extra }: { r: RequestRow; onChanged: () => void; creative?: boolean; extra?: React.ReactNode }) {
  const me = useMe();
  const staff = !creative && isStaff(me);
  const [showMl, setShowMl] = useState(false);
  const sched = staff && !!me?.roles.some((x) => x === "admin" || x === "scheduling" || x === "hatha_scheduling");
  const id = r.id;
  const d = (r.details ?? {}) as Record<string, unknown>;
  const [hist, setHist] = useState<Hist[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [busyReq, setBusyReq] = useState<Busy[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [coord, setCoord] = useState<{ name: string | null; phone: string | null }[]>([]);
  const [publishable, setPublishable] = useState(false);
  const [unlinked, setUnlinked] = useState(false);
  const [askAshram, setAskAshram] = useState(false);
  const [by, setBy] = useState<string>("Ashram");
  const [sendWeb, setSendWeb] = useState(true);
  const [optional, setOptional] = useState(true);
  const [need, setNeed] = useState<string[]>([]);
  const [hasPriv, setHasPriv] = useState(false);
  const [fctx, setFctx] = useState<FeeCtx | null>(null);
  useEffect(() => { loadFeeCtx().then(setFctx).catch(() => setFctx(null)); }, []);
  const [cxOpen, setCxOpen] = useState(false);
  const [tpls, setTpls] = useState<Tpl[]>([]);
  const [tplId, setTplId] = useState("");
  const [copied, setCopied] = useState(false);
  const [pick, setPick] = useState(r.teacher_id ?? "");
  const [pending, setPending] = useState<{ teacherId: string; plans: { id: string; label: string }[] } | null>(null);
  const [, setCx] = useState<null | "Cancelled" | "Postponed">(null);
  const [why, setWhy] = useState("");
  const [showHist, setShowHist] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const end = r.end_date ?? r.start_date;
  const load = useCallback(async () => {
    const [h, v, ps, cp, pv] = await Promise.all([
      supabase.from("request_history").select("id, at, by_email, action").eq("request_id", id).order("at", { ascending: false }),
      supabase.from("venues").select("id, name").eq("city_id", r.city_id).order("name"),
      supabase.from("program_setup").select("internal_portal, program_id, assignment, conducted_by, capabilities").eq("name", r.program_name).maybeSingle(),
      supabase.from("centre_people").select("name, phone").eq("city_id", r.city_id).eq("kind", "coordinator"),
      supabase.from("program_setup").select("name").eq("name", `${baseName(r.program_name)} (Private institution)`).maybeSingle(),
    ]);
    setHasPriv(!!pv.data);
    setHist((h.data ?? []) as Hist[]);
    setVenues((v.data ?? []) as Venue[]);
    setPublishable(!!ps.data?.internal_portal && !!ps.data?.program_id);
    setUnlinked(!!ps.data?.internal_portal && !ps.data?.program_id);
    setBy(ps.data?.conducted_by ?? "Ashram");
    setNeed(((ps.data as { capabilities?: string[] } | null)?.capabilities ?? []).map((x) => x.toLowerCase()));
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
      const t = await supabase.from("teachers").select("id, name, capabilities, tags").eq("active", true).order("name");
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
  useEffect(() => { setPick(r.teacher_id ?? ""); setPending(null); setCx(null); setCxOpen(false); setError(null); }, [r.id, r.teacher_id]);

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
  // Ashram-portal programs wait for the web update person (who updates the Ashram portal, which then publishes on our site).
  // Every other program needs no web update step: Confirm publishes it on our own website straight away, or just completes it.
  // A trip is listed on the website like any program but has no venue; the boarding point is a separate field on the request.
  const travel = !!(r.details as Record<string, unknown> | null)?.visitType || /visit$|Shivaratri at Isha/i.test(baseName(r.program_name));
  const canPub = publishable;
  const typedVenue = String((r.details as Record<string, unknown> | null)?.venueText ?? "").trim();
  const instD = (r.details as Record<string, unknown> | null)?.institution as Record<string, string> | undefined;
  const isInst = !!instD && (instD.same === "Yes" || (instD.same === undefined && !r.venue_id));   // held at the institution itself
  const cp = creative || (staff && r.status === "Awaiting Web Update");   // copy icons where details are pasted into the portal or a poster
  const mlName = isInst ? instD?.inml : r.venues?.name_ml;
  const mlAddr = isInst ? instD?.iaml : r.venues?.address_ml;
  const mlLink = !creative && staff && (mlName || mlAddr)
    ? <> · <button type="button" className="mll" title={[mlName, mlAddr].filter(Boolean).join(" · ")} aria-expanded={showMl} onClick={() => setShowMl(!showMl)}>Malayalam</button></>
    : null;
  const venueOk = travel || isInst || !!r.venue_id || !!typedVenue;
  const toWeb = by === "Ashram" || (by === "Per request" && sendWeb);
  const direct = !toWeb && canPub;
  const needVenue = direct && !venueOk;
  // The creative team needs the venue in Malayalam: a scheduler must add it (or accept the suggestion) before Confirm.
  const mlStage = staff && !travel && !isInst && canPub && (r.status === "Submitted" || r.status === "Awaiting Web Update");
  const addingVenue = mlStage && !r.venue_id && !!typedVenue;
  const needMl = mlStage && ((!!r.venue_id && !!r.venues && !r.venues.name_ml) || addingVenue);
  // A trip or visit has a boarding point instead of a venue; it needs Malayalam too.
  const boardEn = String((r.details as Record<string, unknown> | null)?.boarding ?? "").trim();
  const boardStage = staff && travel && !!boardEn && (r.status === "Submitted" || r.status === "Awaiting Web Update");
  const needBoardMl = boardStage && !String((r.details as Record<string, unknown> | null)?.boardingMl ?? "").trim();
  // A venue typed by the centre is added to the venue list and selected, so staff only confirm it.
  // Done for every request type except trips, which use a boarding point instead of a venue.
  useEffect(() => {
    if (!staff || travel || r.venue_id || !typedVenue) return;
    if (r.status !== "Submitted" && r.status !== "Awaiting Web Update") return;
    let live = true;
    (async () => {
      const { data: vid, error } = await supabase.rpc("adopt_typed_venue", { p_request: id });
      if (!error) void suggestForNewVenue(vid as string | null);
      if (live && !error) await done();
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staff, travel, r.venue_id, typedVenue, r.status, id]);
  const confirm = async (release = false) => {
    setBusy(true); setError(null);
    if (unlinked && !toWeb) { setError(`${baseName(r.program_name)} is set to publish on the website but is not linked to a website program yet. Link it first, then confirm.`); setBusy(false); return; }
    if (needVenue) { setError("Choose a venue from the venue list first. The website listing needs it."); setBusy(false); return; }
    if (!(await clear(pick, release))) { setBusy(false); return; }
    const patch = { teacher_id: pick || null, status: toWeb || direct ? "Awaiting Web Update" : "Web updated", updated_at: new Date().toISOString() };
    const { error } = await supabase.from("requests").update(patch).eq("id", id);
    if (error) { setError(error.message); setBusy(false); return; }
    await supabase.from("request_history").insert({ request_id: id, by_email: me?.email, action: toWeb ? "Confirmed" : direct ? "Confirmed and published to website" : "Confirmed (no web update needed)", changes: patch });
    if (direct) {
      const pub = await supabase.rpc("publish_request", { p_request: id });
      if (pub.error) {
        // Publishing failed: put the request back in Requests so it does not sit in the web update tab by mistake.
        await supabase.from("requests").update({ status: "Submitted", teacher_id: r.teacher_id ?? null, updated_at: new Date().toISOString() }).eq("id", id);
        await supabase.from("request_history").insert({ request_id: id, by_email: me?.email, action: `Not confirmed: publishing to the website failed (${pub.error.message})` });
        setError(`Not confirmed. It could not be published to the website: ${pub.error.message}`);
      }
    }
    await done();
    setBusy(false);
  };
  const publish = async () => {
    setBusy(true); setError(null);
    const { error } = await supabase.rpc("publish_request", { p_request: id });
    if (error) setError(error.message); else await done();
    setBusy(false);
  };
  const stop = async (to: "Cancelled" | "Postponed") => {
    await change({ status: to, details: { ...d, cxReason: why.trim() } }, `Status: ${r.status} → ${to} (${why.trim()})`);
    setCx(null); setCxOpen(false); setWhy("");
  };

  const eligible = useMemo(() => (need.length && baseName(r.program_name) !== "Free Yoga" ? teachers.filter((t) => need.some((n) => [...(t.capabilities ?? []), ...(t.tags ?? [])].some((c) => c.toLowerCase() === n))) : teachers), [teachers, need, r.program_name]);
  const busyOf = (tid: string) => busyReq.find((x) => x.teacher_id === tid);
  const free = useMemo(() => eligible.filter((t) => !busyReq.some((x) => x.teacher_id === t.id) && !plans.some((x) => x.teacher_id === t.id)), [eligible, busyReq, plans]);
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
  const prog = baseName(r.program_name);
  const visit = !!d.visitType || /visit$|Shivaratri at Isha/i.test(prog);
  const temple = (d.temple && typeof d.temple === "object" ? d.temple : null) as Record<string, unknown> | null;
  const inst = (d.institution && typeof d.institution === "object" ? d.institution : null) as Record<string, string> | null;
  const hatha = prog === "Hatha Yoga";
  const who = hatha ? "Hatha teacher" : "Ishanga";
  const practices = (d.practices && typeof d.practices === "object" ? d.practices : null) as Record<string, { start?: string; end?: string; from?: string; to?: string }> | null;
  const nDays = r.start_date && r.end_date ? daysBetween(r.start_date, r.end_date) + 1 : 1;
  const expected = visit || temple ? S(d.regExpected) || S(temple?.tpe) : S(d.regExpected);
  const meta = (visit
    ? [S(d.visitType) || prog, !creative && expected ? `${expected} expected` : ""]
    : temple ? [!creative && expected ? `${expected} expected` : ""]
    : [nDays > 1 || prog === "Monthly Satsang" ? `${nDays} ${nDays === 1 ? "day" : "days"}` : "", r.language, creative ? "" : inst ? "Private institution" : hasPriv ? "Public" : "", !creative && expected ? `${expected} expected` : ""]
  ).filter(Boolean).join(" · ");
  const venue = r.venues?.name ?? flat(d.venueText);
  const hall = d.hallBooked === "Yes" ? "y" : d.hallBooked === "No" ? "n" : "";
  const hallReq = status === "Submitted" && d.hallBooked === "No" && !visit && !temple;
  const cc = coord.flatMap((p) => persons(p.name, p.phone));
  const ccNames = cc.map((p) => p.name).filter(Boolean).join(" & ");
  const sender = flat(d.sender);
  const phone1 = S(visit ? d.contact1 : d.contact1);
  const reason = flat(d.cxReason);
  const mine = plans.find((x) => x.teacher_id === pick);
  const lookup = (tid: string) => teachers.find((t) => t.id === tid)?.name;

  return (
    <div className="rq pdp">
      <div className="pdh">
        <div className="pdt"><b>{prog} · {r.cities?.name}</b><span>{staff && sender ? `Sent by ${sender}` : ""}</span></div>
        {meta && <div className="pdm">{meta}</div>}
      </div>

      <div className="info">
        {hatha && practices ? (
          <div className="ln"><Ic n="clock" /><div>{Object.entries(practices).map(([n, i]) => (
            <div key={n}><b>{[n, i.start ? shortRange(i.start, i.end) : "", i.from && i.to ? `${tm(i.from)} to ${tm(i.to)}` : ""].filter(Boolean).join(" · ")}</b></div>
          ))}</div></div>
        ) : visit ? (
          <div className="ln"><Ic n="clock" /><div><b>{shortRange(r.start_date)}{d.departTime ? ` · departs ${tm(S(d.departTime))}` : ""}{d.arriveDate && d.arriveDate !== d.departDate ? `, arrives back ${shortRange(S(d.arriveDate))}${d.arriveTime ? ` ${tm(S(d.arriveTime))}` : ""}` : d.arriveTime ? `, arrives back ${tm(S(d.arriveTime))}` : ""}</b><Cp on={cp} text={shortRange(r.start_date)} /></div></div>
        ) : (
          <div className="ln"><Ic n="clock" /><div>
            <b>{shortRange(r.start_date, r.end_date) || "Date to be decided"}{temple && !creative ? ` · Temple confirmations: Rudraksha Diksha ${temple.tdc === "Yes" ? "Yes" : "No"}${temple.tfo ? `, Live streaming ${temple.tlc === "Yes" ? "Yes" : "No"}` : ""}` : ""}</b><Cp on={cp} text={shortRange(r.start_date, r.end_date)} />
            {Array.isArray(d.batches) && d.batches.length > 0 && <div className="wsub">Batches {(d.batches as string[]).join(" / ")}<Cp on={cp} text={(d.batches as string[]).join(" / ")} /></div>}
          </div></div>
        )}
        {visit && d.boarding ? (
          <div className="ln"><Ic n="pin" /><div>Boarding {S(d.boarding)}{d.map ? <> · <a className="lk" href={S(d.map)} target="_blank" rel="noreferrer">Map</a></> : null}</div></div>
        ) : inst ? (
          <>
            <div className="ln"><Ic n="user" /><div><span className="xk">Institution:</span> <b>{inst.in}</b><Cp on={cp} text={S(inst.in)} />{[inst.ia, inst.ip].filter(Boolean).length ? ` · ${[inst.ia, inst.ip].filter(Boolean).join(" · ")}` : ""}<Cp on={cp} text={S(inst.ia)} /></div></div>
            <div className="ln"><Ic n="pin" /><div><span className="xk">Venue:</span> {isInst
              ? <b>Same as the institution</b>
              : <><b>{venue || "Not decided yet"}</b><Cp on={cp} text={S(venue)} />{[flat(d.pincode)].filter(Boolean).length ? ` · ${flat(d.pincode)}` : ""}{d.map ? <> · <a className="lk" href={String(d.map)} target="_blank" rel="noreferrer">Map</a></> : null}</>}
              {isInst && inst.im ? <> · <a className="lk" href={inst.im} target="_blank" rel="noreferrer">Map</a><Cp on={cp} text={S(inst.im)} /></> : null}{mlLink}</div></div>
          </>
        ) : temple ? (
          <div className="ln"><Ic n="pin" /><div>{[S(temple.tn), S(temple.ta), S(temple.tp)].filter(Boolean).join(" · ")}{temple.tm ? <> · <a className="lk" href={S(temple.tm)} target="_blank" rel="noreferrer">Map</a></> : null}</div></div>
        ) : (venue || d.pincode || d.map) ? (
          <div className="ln"><Ic n="pin" /><div>{[venue, flat(d.pincode)].filter(Boolean).join(" · ")}<Cp on={cp} text={S(venue)} />{d.map ? <>{venue || d.pincode ? " · " : ""}<a className="lk" href={String(d.map)} target="_blank" rel="noreferrer">Map</a><Cp on={cp} text={String(d.map)} /></> : null}{mlLink}</div></div>
        ) : null}
        {(phone1 || ccNames) && (
          <div className="ln"><Ic n="phone" /><div>Contact: {ccNames}{ccNames && phone1 ? " · " : ""}{phone1 && <>{phone1}<Cp on={cp} text={phone1} />{creative ? null : <> <CallBtns n={phone1} /></>}</>}</div></div>
        )}
        {d.contact2 ? <div className="ln"><Ic n="phone" /><div>Inquiry 2 <b>{S(d.contact2)}</b><Cp on={cp} text={S(d.contact2)} />{creative ? null : <> <CallBtns n={S(d.contact2)} /></>}</div></div> : null}
        {sched && inst?.ic && <div className="ln"><Ic n="user" /><div>Institution contact: {inst.ic}{inst.iph ? ` · ${inst.iph}` : ""}</div></div>}
        {!creative && d.note ? <div className="ln"><Ic n="info" /><div>{flat(d.note)}</div></div> : null}
        {!r.teachers?.name && status === "Submitted" && staff && !hatha && !visit ? <div className="ln"><Ic n="person" /><div><span className="sub">No Ishanga assigned</span></div></div> : null}
      </div>

      {!creative && (hall || (d.hallRent !== undefined && d.hallRent !== "" && !visit && !temple)) && (
        <div className="flags" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {hall && <span className={`fg ${hall}`}><Ic n={hall === "y" ? "check" : "x"} />{hall === "y" ? "Hall booked" : "Hall not booked"}</span>}
          {d.hallRent !== undefined && d.hallRent !== "" && !visit && <span className="fg v"><Ic n="rupee" />Rent {inr(d.hallRent)}</span>}
        </div>
      )}

      {status === "Submitted" && fctx && (() => {
        const h = hathaCheck(fctx, r), i = h ? null : ieCheck(fctx, r);
        const lnk = staff ? <Link href={`/scheduling/${id}/edit`} className="fxl">Check fee or update</Link> : null;
        if (h) return (
          <div className="fsl"><div className={`ln ${h.ok ? "fy" : "fn"}`}><Ic n={h.ok ? "check" : "alert"} /><div>
            <b>{h.ok ? "Covers teacher expenses" : "Does not cover teacher expenses"}</b>
            <div className="wsub">Expected income {rupees(h.inc)} minus hall rent {rupees(h.rent)}{h.oe ? ` and other expenses ${rupees(h.oe)}` : ""} leaves {rupees(h.left)} (minimum {rupees(h.min)})</div>
            {!h.ok && lnk}
          </div></div></div>
        );
        if (i) return (
          <div className="fsl"><div className={`ln ${i.ok ? "fy" : "fn"}`}><Ic n={i.ok ? "check" : "alert"} /><div>
            <b>Hall rent {i.ok ? "within" : "above"} the {IE_PCT}% limit</b>
            <div className="wsub">Hall rent {rupees(i.rent)} against the limit of {rupees(Math.round(i.lim))} ({IE_PCT}% of expected income {rupees(i.inc)})</div>
            {!i.ok && lnk}
          </div></div></div>
        );
        return null;
      })()}

      {(() => {
        const progRows: React.ReactNode[] = [];
        if (hatha && !creative) progRows.push(<div className="ln" key="rh"><Ic n="users" /><div><span className="xk">Registration handled by:</span> <b>Centre</b></div></div>);
        if (!creative && (d.closingMorning === true || d.closingMorning === "Yes")) progRows.push(<div className="ln" key="cm"><Ic n="clock" /><div><span className="xk">Closing day:</span> <b>Morning session only</b></div></div>);
        if (temple) {
          const occ = temple.toc === "Other occasion" ? S(temple.ton) || "Other occasion" : S(temple.toc) || S(d.occasion);
          if (occ) progRows.push(<div className="ln" key="oc"><Ic n="info" /><div><span className="xk">Occasion:</span> <b>{occ}</b></div></div>);
          const off = Array.isArray(d.offerings) ? (d.offerings as string[]).join(", ") : "";
          if (off && !creative) progRows.push(<div className="ln" key="of"><Ic n="info" /><div><span className="xk">Offerings:</span> <b>{off}</b></div></div>);
          if (temple.tpe && !creative) progRows.push(<div className="ln" key="rd"><Ic n="users" /><div><span className="xk">Rudraksha Diksha:</span> <b>{S(temple.tpe)} expected</b></div></div>);
          if (temple.tfo && !creative) progRows.push(<div className="ln" key="ls"><Ic n="users" /><div><span className="xk">Live streaming:</span> <b>{S(temple.tfo)} footfall</b></div></div>);
          const fac = Array.isArray(temple.facilities) ? (temple.facilities as string[]).join(", ") : "";
          if (fac && !creative) progRows.push(<div className="ln" key="fa"><Ic n="check" /><div><span className="xk">Facilities needed:</span> <b>{fac}</b></div></div>);
          if (temple.tc && !creative) progRows.push(<div className="ln" key="tc"><Ic n="user" /><div><span className="xk">Temple contact:</span> <b>{S(temple.tc)}{temple.tph ? ` · ${S(temple.tph)}` : ""}</b></div></div>);
        }
        const visitRows: React.ReactNode[] = [];
        if (visit && d.fee) visitRows.push(<div className="ln" key="vf"><Ic n="rupee" /><div><span className="xk">Fee, set by the centre:</span> <b>{inr(d.fee)} per person</b></div></div>);
        if (visit && d.regLink) visitRows.push(<div className="ln" key="vr"><Ic n="ext" /><div><a className="lk" href={S(d.regLink)} target="_blank" rel="noreferrer">{S(d.regLink).replace(/^https?:\/\//, "")}</a></div></div>);
        const ieq: React.ReactNode[] = [];
        if (d.gamesGround) ieq.push(<span key="gg" className={`fg ${d.gamesGround === "Yes" ? "y" : "n"}`}><Ic n={d.gamesGround === "Yes" ? "check" : "x"} />{d.gamesGround === "Yes" ? "Games ground available" : "No games ground"}</span>);
        if (d.classMaterials) ieq.push(<span key="cm" className={`fg ${d.classMaterials === "Yes" ? "y" : "n"}`}><Ic n={d.classMaterials === "Yes" ? "check" : "x"} />{d.classMaterials === "Yes" ? "Class materials arranged" : "Class materials not arranged"}</span>);
        const cre = persons(S(d.creativeName), S(d.creativePhone)).filter((x) => x.name || x.phones.length);
        const instRows: React.ReactNode[] = [];
        if (inst?.iv) instRows.push(<div className="ln" key="iv"><Ic n="phone" /><div><span className="xk">Volunteer point of contact:</span> <b>{inst.iv}{inst.ivp ? ` · ${inst.ivp}` : ""}</b></div></div>);
        const sec = (title: string, body: React.ReactNode[]) => (body.length ? <div className="xg" key={title}><div className="xh">{title}</div>{body}</div> : null);
        const secs = [
          sec("Program", progRows), sec("Visit", visitRows), ...(creative ? [] : [sec("Inner Engineering questions", ieq)]),
          sec("Creative delivery contact", cre.map((p, i) => <div className="ln" key={i}><Ic n="phone" /><div>{p.name} {p.phones.map((n) => <span key={n}><b>{n}</b>{creative ? <> <CallBtns n={n} /></> : null}</span>)}</div></div>)),
          ...(sched ? [sec("Institution", instRows)] : []),
        ].filter(Boolean);
        return secs.length ? <div className="xgs">{secs}</div> : null;
      })()}

      {r.teachers?.name && status !== "Submitted" && status !== "Cancelled" && status !== "Postponed" && (
        <div className="info"><div className="ln"><Ic n="person" /><div><span className="xk">{hatha ? "Hatha teacher:" : "Ishanga:"}</span> <b>{r.teachers.name}</b></div></div></div>
      )}
      {r.teachers?.name && status === "Submitted" && (
        <div className="info"><div className="ln"><Ic n="person" /><div><span className="xk">{hatha ? "Hatha teacher:" : "Ishanga:"}</span> <b>{r.teachers.name}</b></div></div></div>
      )}

      {reason && (status === "Cancelled" || status === "Postponed") && (
        <div className="rb"><div className="why"><div>{status}: {reason}</div></div></div>
      )}

      {error && <div className="rb"><div className="why"><div>{error}</div></div></div>}

      {staff && status === "Submitted" && (
        <div className="rb">
          <div className="info" style={{ background: "var(--chip)", borderRadius: 10, padding: "10px 12px", fontSize: 13 }}>
            <div className="ln"><Ic n="person" /><div>
              {mine && pick ? <><b>{lookup(pick)}</b> is booked for this on the Ishanga calendar, {shortRange(mine.start_date, mine.end_date)}. </> : null}
              {optional && !pick ? `No ${who.toLowerCase()} is needed unless you choose one. ` : ""}
              {!(mine && pick) && free.length ? <>Free{r.start_date ? ` on ${r.start_date === end ? dayWord(r.start_date).slice(4) : `${dayWord(r.start_date).slice(4)} to ${dayWord(end!).slice(4)}`}` : ""}: {free.slice(0, 5).map((t) => t.name).join(", ")}{free.length > 5 ? ` and ${free.length - 5} more` : ""}. </> : null}
              <Link href={`/scheduling/ishangas?${new URLSearchParams({ ...(r.start_date ? { date: r.start_date } : {}), ...(r.end_date ? { to: r.end_date } : {}), ...(pick ? { teacher: pick } : {}) }).toString()}`} className="lk">View in Ishanga scheduling</Link>
            </div></div>
          </div>
          <div className="asg" style={{ marginTop: 10 }}>
            <div className="asl">{who}{optional ? " (optional)" : ""}</div>
            <div className="asr">
              <select aria-label={who} value={pick} disabled={busy} onChange={(e) => { setPick(e.target.value); setPending(null); }}>
                <option value="">Select {who}</option>
                {eligible.map((t) => { const b = busyOf(t.id); return <option key={t.id} value={t.id} disabled={!!b}>{t.name}{b ? ` (busy: ${b.program_name})` : ""}</option>; })}
              </select>
            </div>
            {by === "Per request" && (
              <div className="wut"><span>Send to web update</span>
                <button type="button" className={`wb${sendWeb ? " on" : ""}`} onClick={() => setSendWeb(true)}>Yes</button>
                <button type="button" className={`wb${sendWeb ? "" : " on"}`} onClick={() => setSendWeb(false)}>No</button></div>
            )}
            <div className="sub">{(optional ? "Pick a person if someone is going, or press Confirm below to go ahead without one. " : `Pick the ${who}, then press Confirm below. `) + (toWeb ? "Confirming sends the program to web update." : direct ? "Confirming publishes it on the website straight away." : "Confirming completes it. No web update is needed.")}</div>
            {hallReq && <div className="why"><div>First mark the hall as booked in Edit request.</div></div>}
            {needVenue && <div className="why"><div>Add the venue in Edit request first. The website listing needs it.</div></div>}
            {addingVenue && <div className="sub">Adding the venue to the venue list…</div>}
          </div>
        </div>
      )}

      {boardStage && (
        <div className="rb"><BoardingMl r={r as unknown as { id: string; details: Record<string, unknown> | null }} canEdit required={needBoardMl} onSaved={() => { void done(); }} /></div>
      )}
      {isInst && !creative && staff && showMl && <div className="rb"><InstMl inst={(r.details as Record<string, unknown>).institution as Record<string, string>} /></div>}
      {mlStage && r.venue_id && r.venues && (showMl || needMl) && (
        <div className="rb"><VenueMl r={r as unknown as VenueMlRow} canEdit required={needMl} onSaved={() => { void done(); }} /></div>
      )}

      {showMl && staff && !isInst && !mlStage && (mlName || mlAddr) && <div className="rb"><div className="ln"><Ic n="pin" /><div lang="ml">{[mlName, mlAddr].filter(Boolean).join(" · ")}</div></div></div>}

      {staff && (status === "Awaiting Web Update" || status === "Web updated") && (!r.start_date || r.start_date >= today) && (
        <div className="rb">
          <div className="asg">
            <div className="asl">{who}</div>
            <div className="asr">
              <select aria-label={who} value={pick} disabled={busy} onChange={(e) => { setPick(e.target.value); setPending(null); }}>
                <option value="">Not assigned</option>
                {eligible.map((t) => { const b = busyOf(t.id); return <option key={t.id} value={t.id} disabled={!!b}>{t.name}{b ? ` (busy: ${b.program_name})` : ""}</option>; })}
              </select>
              <button disabled={busy || pick === (r.teacher_id ?? "")} onClick={() => assignOnly()}>Reassign</button>
            </div>
            <div className="why opt">Reassign anytime until the program starts. The request stays &ldquo;{status === "Web updated" ? "Web updated" : "Confirmed"}&rdquo;. If the name is on the website or a creative, tell the web update team.</div>
          </div>
        </div>
      )}
      {!creative && (!staff || status === "Cancelled" || status === "Postponed" || status === "Archived" || (r.start_date && r.start_date < today && status !== "Submitted")) && r.teachers?.name && (
        <div className="ln" style={{ marginTop: 12 }}><Ic n="person" /><div>{who} <b>{r.teachers.name}</b></div></div>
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

      {staff && status === "Awaiting Web Update" && canPub && !venueOk && (
        <div className="rb"><div className="why"><div>Add the venue in Edit request first. The website listing needs it.</div></div></div>
      )}

      {!creative && (cxOpen ? (
        <div className="rb">
          <div className="asl" style={{ fontWeight: 700, marginBottom: 6 }}>Cancel or postpone this program</div>
          <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Reason (kept with the request)" aria-label="Reason" />
          <div className="sub" style={{ marginTop: 6 }}>A postponed program waits in Cancelled / Postponed until Scheduling moves it back to Requests.</div>
          <div className="acts" style={{ marginTop: 8 }}>
            <button className="o" disabled={busy || !why.trim()} onClick={() => stop("Postponed")}>Postpone</button>
            <button className="o dg" disabled={busy || !why.trim()} onClick={() => stop("Cancelled")} style={{ marginLeft: 0 }}>Cancel program</button>
            <button className="o" onClick={() => { setCx(null); setCxOpen(false); }}>Keep it</button>
          </div>
        </div>
      ) : (
        <div className="acts" style={{ marginTop: 12 }}>
          {staff && status === "Submitted" && <button disabled={busy || hallReq || needVenue || needMl || needBoardMl || (!pick && !optional)} onClick={() => confirm()}>Confirm</button>}
          {staff && status === "Submitted" && <Link href={`/scheduling/${id}/edit`} className="o" style={{ display: "inline-flex", alignItems: "center", minHeight: 38, padding: "0 14px", borderRadius: 10, border: "1.5px solid var(--ac)", color: "var(--ac)", fontWeight: 600, fontSize: 14, textDecoration: "none" }}>Edit request</Link>}
          {staff && status === "Awaiting Web Update" && (askAshram
            ? <div className="rb" style={{ width: "100%" }}>
                <div style={{ fontWeight: 600, marginBottom: 8 }}>Has this been updated in the Ashram portal?</div>
                <div className="acts" style={{ marginTop: 0 }}>
                  <button disabled={busy} onClick={async () => { setAskAshram(false); if (canPub) await publish(); else await change({ status: "Web updated" }, "Status: Awaiting Web Update → Web updated"); }}>{canPub ? "Yes, publish to the website" : "Yes, mark web updated"}</button>
                  <button className="o" onClick={() => setAskAshram(false)}>Not yet</button>
                </div>
              </div>
            : <button disabled={busy || (canPub && !venueOk)} onClick={() => { if (unlinked) setError(`${baseName(r.program_name)} is not linked to a website program yet, so it cannot be published.`); else if (by === "Centre") { if (canPub) void publish(); else void change({ status: "Web updated" }, "Status: Awaiting Web Update → Web updated"); } else setAskAshram(true); }} title={canPub && !venueOk ? "Choose a venue from the list first" : ""}>{canPub ? "Web update" : "Mark web updated"}</button>)}
          {staff && status === "Web updated" && <button className="o" disabled={busy} onClick={() => change({ status: "Archived" }, "Status: Web updated → Archived")}>Archive</button>}
          {staff && (status === "Cancelled" || status === "Postponed") && nextOk.some((n) => n.to === "Submitted") && (
            <button className="o" disabled={busy} onClick={() => change({ status: "Submitted" }, `Status: ${status} → Submitted`)}>Move back to Requests</button>
          )}
          {canStop && <button className="o dg" onClick={() => setCxOpen(true)}>Cancel or postpone</button>}
          {!staff && <span className="sub">The scheduling team will confirm this request.</span>}
        </div>
      ))}

      {extra}

      {!creative && canTemplates(me) && status !== "Cancelled" && status !== "Postponed" && (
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

      {!creative && (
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
      )}
    </div>
  );
}
