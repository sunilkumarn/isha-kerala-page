"use client";

import { useParams, useRouter } from "next/navigation";
import { Who } from "../../whoName";
import { Fragment, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { centreLabel, isOnline, isStaff, venueAddr, isHathaOnly, type RequestRow } from "@/lib/scheduling";
import { loadHathaTest } from "@/lib/hathaPrograms";
import HathaNotAvailable from "../../HathaNotAvailable";
import { useMe } from "../../MeContext";
import { Ic } from "../../Icons";
import { useBoardingPoints } from "../../BoardingPick";
import { boardingEdit } from "@/lib/boarding";
import { baseName } from "../../RequestPanel";
import { hathaCheck, hathaNote, ieCheck, ieNote, loadFeeCtx, num, rupees, stdFee, IE_PCT, type FeeCtx } from "@/lib/feecheck";

type Venue = { id: string; name: string; address?: string | null };
type InstRow = { id: string; name: string; address: string | null; pincode: string | null; map_url: string | null; name_ml: string | null; address_ml: string | null; contact_name: string | null; contact_phone: string | null };
type Edit = { at: string; by: string; note: string; ch: [string, string, string][] };
type Vals = { oe: string; regs: Record<string, string>; fees: Record<string, string>; venueText: string; hall: boolean; rent: string; reg: string; venueId: string; vaddr: string; vml: string; vaml: string; pin: string; map: string; board: string; start: string; end: string; tf: string; tt: string; batches: string[]; inst: Record<string, string>; closing: boolean; games: string; mats: string; fee?: string };
const BATCHES = ["6:00 am", "10:00 am", "6:00 pm"];
const s = (v: unknown) => (v == null ? "" : String(v));
const dmy = (x: string) => { if (!x) return ""; const [y, m, d] = x.split("-"); return `${d}/${m}/${y}`; };
const inr = (v: string) => { const n = Number(v.replace(/,/g, "")); return Number.isNaN(n) || v === "" ? v : `₹${n.toLocaleString("en-IN")}`; };

/** The sheets app's Edit request: a Field / As sent by the centre / Update to table, a required note, then Save. A full page, not a popup. */
export default function EditRequestPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const router = useRouter();
  const [r, setR] = useState<(RequestRow & { venues?: { name: string } | null }) | null>(null);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [insts, setInsts] = useState<InstRow[]>([]);
  const [v, setV] = useState<Vals | null>(null);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const hathaOnly = isHathaOnly(me);
  const [gone, setGone] = useState(false);   // Hatha Scheduling alone: another program's request, or none
  const [busy, setBusy] = useState(false);
  const [ctx, setCtx] = useState<FeeCtx | null>(null);
  const [paid, setPaid] = useState(false);   // the program is a Paid program
  const [online, setOnline] = useState(false);   // an online program: no venue
  const [meetingProg, setMeetingProg] = useState(false);   // a meeting: the form asks no hall questions
  useEffect(() => { if (!isStaff(me)) return; loadFeeCtx().then(setCtx).catch(() => setCtx(null)); }, [me]);   // scheduling team only

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.from("requests").select("*, cities(name), venues(name)").eq("id", id).maybeSingle();
      if (error) return setErr(error.message);
      if (!data) return setGone(hathaOnly);
      if (hathaOnly) {
        const mine = await loadHathaTest().catch((e: Error) => { setErr(e.message); return null; });
        if (!mine) return;
        if (!mine((data as { program_name: string }).program_name)) return setGone(true);
      }
      const row = data as unknown as RequestRow & { venues?: { name: string } | null };
      const d = (row.details ?? {}) as Record<string, unknown>;
      setR(row);
      let pf = await supabase.from("program_setup").select("fee, venue_optional, online").eq("name", row.program_name).maybeSingle();
      if (pf.error) pf = await supabase.from("program_setup").select("fee, venue_optional").eq("name", row.program_name).maybeSingle();   // before the online column exists
      if (pf.error) pf = await supabase.from("program_setup").select("fee").eq("name", row.program_name).maybeSingle();   // older database without the meeting setting
      setPaid((pf.data as { fee?: string } | null)?.fee === "Paid");
      const on = isOnline(pf.data as { online?: boolean } | null);
      setOnline(on);
      setMeetingProg(on || !!(pf.data as { venue_optional?: boolean } | null)?.venue_optional);
      const strs = (o: unknown) => Object.fromEntries(Object.entries((o && typeof o === "object" ? o : {}) as Record<string, unknown>).map(([k, x]) => [k, s(x)]));
      setV({
        oe: s(d.oe), regs: strs(d.regs), fees: strs(d.fees),
        hall: d.hallBooked === "Yes", rent: s(d.hallRent), reg: s(d.regExpected), venueId: on ? "" : row.venue_id ?? (d.venueText ? "other" : ""), venueText: s(d.venueText), vaddr: s(d.venueAddress), vml: s(d.venueMl), vaml: s(d.venueAddressMl), pin: on ? "" : s(d.pincode), map: on ? "" : s(d.map), board: s(d.boarding),
        start: row.start_date ?? "", end: row.end_date ?? row.start_date ?? "", tf: s(d.timeFrom), tt: s(d.timeTo), batches: Array.isArray(d.batches) ? (d.batches as string[]) : [],
        closing: d.closingMorning === true || d.closingMorning === "Yes", games: s(d.gamesGround), mats: s(d.classMaterials),
        inst: { ...strs(d.institution), same: (() => { const i = (d.institution ?? {}) as Record<string, string>; return i.same === "Yes" || (i.same === undefined && !row.venue_id) ? "Yes" : "No"; })() },
      });
      const vn = await supabase.from("venues").select("id, name, address").eq("city_id", row.city_id).order("name");
      setVenues((vn.data ?? []) as Venue[]);
      const ins = await supabase.from("institutions").select("id, name, address, pincode, map_url, name_ml, address_ml, contact_name, contact_phone").eq("city_id", row.city_id).eq("active", true).order("name");
      setInsts((ins.data ?? []) as InstRow[]);
    })();
  }, [id, hathaOnly]);

  const d = (r?.details ?? {}) as Record<string, unknown>;
  const sent = (d.sent ?? {}) as Record<string, string>;
  const edits = (Array.isArray(d.edits) ? d.edits : []) as Edit[];
  const ro = !r || r.status !== "Submitted";
  const days = r?.start_date && r?.end_date ? Math.round((Date.parse(r.end_date) - Date.parse(r.start_date)) / 864e5) + 1 : 1;
  const visit = !!d.visitType || /visit$|Shivaratri at Isha/i.test(baseName(r?.program_name ?? ""));
  const isIE = baseName(r?.program_name ?? "") === "Inner Engineering";
  // Batches and the closing day belong to Inner Engineering only. Every request saves an empty batch list, so its presence says nothing.
  const showBatches = isIE && (days >= 7 || (Array.isArray(d.batches) && d.batches.length > 0));
  const temple = baseName(r?.program_name ?? "") === "Temple offerings" || (!!d.temple && typeof d.temple === "object");
  const points = useBoardingPoints(r?.city_id ?? "", visit);   // the centre's boarding points, suggested while typing
  // The request form asks the hall questions only for programs held in a hall: not visits, temple offerings or meetings.
  const hallRows = !visit && !temple && !meetingProg;
  const hasInst = !!d.institution && typeof d.institution === "object";
  const was0 = (d.institution ?? {}) as Record<string, string>;
  const wasSame = was0.same === "Yes" || (was0.same === undefined && !r?.venue_id);
  const instSame = hasInst && !online && (v ? v.inst.same !== "No" : wasSame);
  const practiceNames = baseName(r?.program_name ?? "") === "Hatha Yoga" && d.practices && typeof d.practices === "object" ? Object.keys(d.practices as object) : [];
  const hatha = practiceNames.length > 0;
  const timeRow = !isIE && !hatha && !visit;   // start and end time: not for Hatha (per practice), visits (depart and arrive) or Inner Engineering (batches)
  const stdOf = (n: string) => (r && ctx ? stdFee(ctx, r.city_id, `Hatha|${n}`) : null);
  const savedReg = (n: string) => s(((d.regs ?? {}) as Record<string, unknown>)[n] ?? d.regExpected);
  const savedFee = (n: string) => s(((d.fees ?? {}) as Record<string, unknown>)[n] ?? stdOf(n) ?? "");
  // Paid programs other than Hatha (which has a fee for each practice) and the visits (whose fee the centre sets): the fee per person for this request.
  const showFee = paid && !hatha && !visit;
  const stdFeeAmt = r && ctx ? (isIE ? stdFee(ctx, r.city_id, `IE|${days >= 7 ? 7 : 4}|${r.language === "Malayalam" ? "Malayalam" : "English"}`) : baseName(r.program_name) === "Guru Pooja" ? stdFee(ctx, r.city_id, "GP") : null) : null;
  const savedFeeAmt = s(d.feeAmt ?? stdFeeAmt ?? "");
  const venueName = (vid: string) => venues.find((x) => x.id === vid)?.name ?? "";
  const venueNow0 = r?.venues?.name ?? s(d.venueText);

  // What the centre sent: the snapshot kept at the first edit, otherwise what is saved now.
  const was = useMemo(() => {
    if (!r) return null;
    return {
      hall: sent.hall ?? (d.hallBooked === "Yes" ? "Yes" : "No"), rent: sent.rent ?? s(d.hallRent), reg: sent.reg ?? s(d.regExpected),
      venue: sent.venue ?? venueNow0, pin: sent.pin ?? s(d.pincode), map: sent.map ?? s(d.map), board: sent.board ?? s(d.boarding),
      start: sent.start ?? s(r.start_date), end: sent.end ?? s(r.end_date ?? r.start_date), tf: sent.tf ?? s(d.timeFrom), tt: sent.tt ?? s(d.timeTo), batches: sent.batches ?? (Array.isArray(d.batches) ? (d.batches as string[]).join(" / ") : ""),
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r, venues]);

  const calc = useMemo(() => {
    const ch: [string, string, string][] = [], bad: string[] = [];
    if (!r || !v) return { ch, bad };
    const num = (x: string, what: string) => { if (x.trim() === "") return; if (!/^[0-9]{1,7}$/.test(x.trim())) bad.push(what); };
    if (hallRows) {
      if (v.hall !== (d.hallBooked === "Yes")) ch.push(["Hall booked", d.hallBooked === "Yes" ? "Yes" : "No", v.hall ? "Yes" : "No"]);
      num(v.rent, "hall rent");
      if (v.rent.trim() !== s(d.hallRent).trim()) ch.push(["Hall rent", inr(s(d.hallRent)) || "not set", inr(v.rent.trim()) || "not set"]);
    }
    if (hatha) {
      practiceNames.forEach((n) => {
        const rg = (v.regs[n] ?? savedReg(n)).trim(), fe = (v.fees[n] ?? savedFee(n)).trim();
        if (!/^[0-9]{1,7}$/.test(rg) || Number(rg) < 1) bad.push(`registrations for ${n}`);
        else if (rg !== savedReg(n).trim()) ch.push([`Expected registrations, ${n}`, savedReg(n) || "not set", rg]);
        if (fe !== "" && !/^[0-9]{1,7}$/.test(fe)) bad.push(`fee for ${n}`);
        else if (fe !== savedFee(n).trim()) ch.push([`Fee, ${n}`, savedFee(n) ? inr(savedFee(n)) : "not set", fe ? inr(fe) : "not set"]);
      });
      if (v.oe.trim() !== "" && !/^[0-9]{1,7}$/.test(v.oe.trim())) bad.push("other expenses");
      else if (v.oe.trim() !== s(d.oe).trim()) ch.push(["Other expenses", inr(s(d.oe)) || "₹0", inr(v.oe.trim()) || "₹0"]);
    } else {
      if (showFee) {
        const fa = (v.fee ?? savedFeeAmt).trim();
        if (fa !== "" && !/^[0-9]{1,7}$/.test(fa)) bad.push("fee per person");
        else if (fa !== savedFeeAmt.trim()) ch.push(["Fee per person", savedFeeAmt ? inr(savedFeeAmt) : "not set", fa ? inr(fa) : "not set"]);
      }
      if (hallRows) {
        num(v.reg, "expected registrations");
        if (v.reg.trim() !== s(d.regExpected).trim()) ch.push(["Expected registrations", s(d.regExpected) || "not set", v.reg.trim() || "not set"]);
      }
    }
    if (isIE) {
      const cm = d.closingMorning === true || d.closingMorning === "Yes";
      if (showBatches && v.closing !== cm) ch.push(["Closing day, morning session only", cm ? "Yes" : "No", v.closing ? "Yes" : "No"]);
      if (v.games !== s(d.gamesGround)) ch.push(["Games ground available", s(d.gamesGround) || "not set", v.games || "not set"]);
      if (v.mats !== s(d.classMaterials)) ch.push(["Class materials arranged", s(d.classMaterials) || "not set", v.mats || "not set"]);
    }
    if (hasInst) {
      const o = was0, n = v.inst;
      const chk = (label: string, a: string, b: string) => { if ((a ?? "").trim() !== (b ?? "").trim()) ch.push([label, a || "not set", b || "not set"]); };
      if (!(n.in ?? "").trim()) bad.push("institution name");
      if (!(n.ia ?? "").trim()) bad.push("institution address");
      chk("Institution", s(o.in), s(n.in)); chk("Institution address", s(o.ia), s(n.ia));
      if ((n.ip ?? "").trim() && !/^[0-9]{6}$/.test(n.ip.trim())) bad.push("institution pincode (6 digits)");
      if ((n.im ?? "").trim() && !/^https?:\/\/\S+$/.test(n.im.trim())) bad.push("institution map link (starts with http:// or https://)");
      for (const [k, w] of [["iph", "institution contact phone"], ["ivp", "volunteer contact phone"]] as const) if ((n[k] ?? "").trim() && !/^[0-9]{10}$/.test(n[k].trim())) bad.push(`${w} (10 digits)`);
      chk("Institution pincode", s(o.ip), s(n.ip)); chk("Institution map link", s(o.im), s(n.im));
      chk("Institution contact person", s(o.ic), s(n.ic)); chk("Institution contact phone", s(o.iph), s(n.iph));
      chk("Volunteer point of contact", s(o.iv), s(n.iv)); chk("Volunteer contact phone", s(o.ivp), s(n.ivp));
      if (!online && (n.same !== "No") !== wasSame) ch.push(["Program held at the institution", wasSame ? "Yes" : "No", n.same !== "No" ? "Yes" : "No"]);
      if (!online && n.same !== "No") {
        if (!(n.inml ?? "").trim() || !(n.iaml ?? "").trim()) bad.push("institution name and address in Malayalam");
        chk("Institution name in Malayalam", s(o.inml), s(n.inml)); chk("Institution address in Malayalam", s(o.iaml), s(n.iaml));
      }
    }
    if (visit && v.board.trim() !== s(d.boarding).trim()) ch.push(["Boarding point", s(d.boarding) || "not set", v.board.trim() || "not set"]);
    const vNow = v.venueId === "other" ? [v.venueText.trim(), v.vaddr.trim()].filter(Boolean).join(", ") : venueName(v.venueId);
    if (instSame || online) { /* the institution is the venue, or there is none */ }
    else if (v.venueId === "other" && (!v.venueText.trim() || !v.vaddr.trim())) bad.push("venue name and address");
    else if ((v.venueId === "other" ? "" : v.venueId) !== (r.venue_id ?? "") || (v.venueId === "other" && (v.venueText.trim() !== s(d.venueText).trim() || v.vaddr.trim() !== s(d.venueAddress).trim()))) ch.push(["Venue", venueNow0 || "not set", vNow || "not set"]);
    if (v.pin.trim() && !/^[0-9]{6}$/.test(v.pin.trim())) bad.push("pincode (6 digits)");
    else if (!online && v.pin.trim() !== s(d.pincode).trim()) ch.push(["Pincode", s(d.pincode) || "not set", v.pin.trim() || "not set"]);
    if (v.map.trim() && !/^https?:\/\/\S+$/.test(v.map.trim())) bad.push("map link (starts with http:// or https://)");
    else if (!online && v.map.trim() !== s(d.map).trim()) ch.push(["Google Map link", s(d.map) || "not set", v.map.trim() || "not set"]);
    if (showBatches) {
      const cur = Array.isArray(d.batches) ? (d.batches as string[]) : [];
      if (!v.batches.length) bad.push("session batches (pick at least one)");
      else if (v.batches.join("|") !== cur.join("|")) ch.push(["Session batches", cur.join(" / ") || "not set", v.batches.join(" / ")]);
    }
    if (timeRow) {
      if (v.tf && v.tt && v.start === (v.end || v.start) && v.tt <= v.tf) bad.push("end time (before the start time)");
      else if (v.tf !== s(d.timeFrom) || v.tt !== s(d.timeTo)) ch.push(["Time", [s(d.timeFrom), s(d.timeTo)].filter(Boolean).join(" to ") || "not set", [v.tf, v.tt].filter(Boolean).join(" to ") || "not set"]);
    }
    if (!v.start) bad.push("start date");
    else if (v.end && v.end < v.start) bad.push("end date (before the start)");
    else {
      if (v.start !== (r.start_date ?? "")) ch.push([days > 1 ? "Start date" : "Date", dmy(r.start_date ?? ""), dmy(v.start)]);
      if (v.end && v.end !== (r.end_date ?? r.start_date ?? "")) ch.push(["End date", dmy(r.end_date ?? r.start_date ?? ""), dmy(v.end)]);
    }
    return { ch, bad };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, r, venues, ctx]);

  if (!isStaff(me)) return <p className="sub">Only the scheduling team can edit a request.</p>;
  if (gone) return <HathaNotAvailable go={() => router.push("/scheduling")} />;
  if (!r || !v || !was) return err ? <div className="err" role="alert">{err}</div> : <p className="sub">Loading…</p>;

  const back = () => router.push(`/scheduling?open=${id}`);
  const set = (p: Partial<Vals>) => setV({ ...v, ...p });
  const canSave = !ro && calc.ch.length > 0 && calc.bad.length === 0 && note.trim().length > 0 && !busy;

  const save = async () => {
    if (!canSave) return;
    setBusy(true); setErr(null);
    const nextSent: Record<string, unknown> = { ...was, batches: was.batches };
    if (hatha) {
      const so = (d.sent ?? {}) as Record<string, unknown>;
      nextSent.regs = so.regs ?? Object.fromEntries(practiceNames.map((n) => [n, savedReg(n)]));
      nextSent.fees = so.fees ?? Object.fromEntries(practiceNames.map((n) => [n, savedFee(n)]));
      nextSent.oe = so.oe ?? s(d.oe);
    }
    const details: Record<string, unknown> = {
      ...d, ...(hasInst ? { institution: { ...v.inst, ...(instSame ? {} : { inml: "", iaml: "" }) } } : {}), venueText: !instSame && v.venueId === "other" ? v.venueText.trim() : "", ...(!instSame && v.venueId === "other" ? { venueAddress: v.vaddr.trim(), venueMl: v.vml.trim(), venueAddressMl: v.vaml.trim() } : { venueAddress: "", venueAddressMl: "" }), hallBooked: v.hall ? "Yes" : "No", hallRent: v.rent.trim(), regExpected: v.reg.trim(), pincode: (hasInst && instSame ? s(v.inst.ip) : v.pin).trim(), map: (hasInst && instSame ? s(v.inst.im) : v.map).trim(), ...(visit ? boardingEdit(d, v.board, points) : {}),
      ...(showBatches ? { batches: v.batches, closingMorning: v.closing } : {}),
      ...(timeRow ? { timeFrom: v.tf, timeTo: v.tt } : {}),
      ...(isIE ? { gamesGround: v.games, classMaterials: v.mats } : {}),
      ...(showFee && (v.fee ?? savedFeeAmt).trim() !== "" ? { feeAmt: (v.fee ?? savedFeeAmt).trim() } : {}),
      ...(hatha ? { regs: Object.fromEntries(practiceNames.map((n) => [n, (v.regs[n] ?? savedReg(n)).trim()])), fees: Object.fromEntries(practiceNames.map((n) => [n, (v.fees[n] ?? savedFee(n)).trim()])), oe: v.oe.trim() } : {}),
      sent: nextSent,
      edits: [...edits, { at: new Date().toISOString(), by: me?.email ?? "", note: note.trim(), ch: calc.ch }],
    };
    if (hasInst) {
      const n = v.inst;
      const sv = await supabase.rpc("save_institution", { p_city: r.city_id, p_name: n.in ?? "", p_address: n.ia ?? "", p_pincode: n.ip ?? "", p_map: n.im ?? "", p_name_ml: instSame ? n.inml ?? "" : "", p_address_ml: instSame ? n.iaml ?? "" : "", p_contact: n.ic ?? "", p_phone: n.iph ?? "" });
      if (sv.error) { setErr(sv.error.message); setBusy(false); return; }
    }
    const patch = { start_date: v.start, end_date: v.end || v.start, venue_id: !instSame && v.venueId && v.venueId !== "other" ? v.venueId : null, details, updated_at: new Date().toISOString() };
    const { error } = await supabase.from("requests").update(patch).eq("id", id);
    if (error) { setErr(error.message); setBusy(false); return; }
    await supabase.from("request_history").insert({ request_id: id, by_email: me?.email, action: `Edited: ${note.trim()}`, changes: { changes: calc.ch } });
    setBusy(false);
    back();
  };

  type Row = { g: string; label: string; sent: React.ReactNode; cell: React.ReactNode; now: string };
  const effRegs = Object.fromEntries(practiceNames.map((n) => [n, v.regs[n] ?? savedReg(n)]));
  const effFees = Object.fromEntries(practiceNames.map((n) => [n, v.fees[n] ?? savedFee(n)]));
  const hNow = ctx && hatha ? hathaCheck(ctx, r, { regs: effRegs, fees: effFees, rent: v.rent, oe: v.oe }) : null;
  const hWas = ctx && hatha ? hathaCheck(ctx, r, { regs: Object.fromEntries(practiceNames.map((n) => [n, savedReg(n)])), fees: Object.fromEntries(practiceNames.map((n) => [n, savedFee(n)])), rent: s(d.hallRent), oe: s(d.oe) }) : null;
  const iNow = ctx && !hatha ? ieCheck(ctx, r, { reg: v.reg, rent: v.rent, fee: v.fee ?? savedFeeAmt }) : null;
  const iWas = ctx && !hatha ? ieCheck(ctx, r, {}) : null;
  const meet = (ok: boolean, note: string) => <><b className={`lbv ${ok ? "lyes" : "lno"}`}>{ok ? "Yes" : "No"}</b><div className="dvl sm">{note}</div></>;
  const feeRows: Row[] = [];
  if (hatha && ctx) {
    practiceNames.forEach((n) => {
      feeRows.push({ g: "Hall and fees", label: `Expected registrations, ${n}`, sent: savedReg(n) || "not set", now: effRegs[n] || "not set",
        cell: <input inputMode="numeric" value={effRegs[n]} onChange={(e) => set({ regs: { ...v.regs, [n]: e.target.value } })} aria-label={`Expected registrations, ${n}`} /> });
      const sd = stdOf(n), cur = num(effFees[n]), diff = sd == null ? 0 : cur - sd, pc = sd ? Math.round((diff * 100) / sd) : 0;
      feeRows.push({ g: "Hall and fees", label: `Fee, ${n}`, sent: savedFee(n) ? inr(savedFee(n)) : "not set", now: effFees[n] ? inr(effFees[n]) : "not set",
        cell: (
          <>
            <input inputMode="numeric" value={effFees[n]} onChange={(e) => set({ fees: { ...v.fees, [n]: e.target.value } })} aria-label={`Fee, ${n}`} />
            {sd != null && <div className={`dvl ${diff === 0 ? "dsm" : diff > 0 ? "dhi" : "dlo"}`}>{diff === 0 ? `Same as the standard (${rupees(sd)})` : `${diff > 0 ? "+" : "−"}${rupees(Math.abs(diff))} (${diff > 0 ? "+" : "−"}${Math.abs(pc)}%) ${diff > 0 ? "above" : "below"} the standard (${rupees(sd)})`}</div>}
          </>
        ) });
    });
    feeRows.push({ g: "Hall and fees", label: "Other expenses", sent: inr(s(d.oe)) || "₹0", now: inr(v.oe) || "₹0",
      cell: <input inputMode="numeric" value={v.oe} onChange={(e) => set({ oe: e.target.value })} aria-label="Other expenses" /> });
    if (hNow && hWas) feeRows.push({ g: "Hall and fees", label: "Teacher expenses met", sent: meet(hWas.ok, hathaNote(hWas)), now: hNow.ok ? "Yes" : "No", cell: meet(hNow.ok, hathaNote(hNow)) });
  } else if (!hatha) {
    if (showFee) {
      const effF = v.fee ?? savedFeeAmt, sd = stdFeeAmt, cur = num(effF), diff = sd == null ? 0 : cur - sd, pc = sd ? Math.round((diff * 100) / sd) : 0;
      feeRows.push({ g: "Hall and fees", label: "Fee per person", sent: savedFeeAmt ? inr(savedFeeAmt) : "not set", now: effF ? inr(effF) : "not set",
        cell: (
          <>
            <input inputMode="numeric" value={effF} onChange={(e) => set({ fee: e.target.value })} aria-label="Fee per person" />
            {sd != null && <div className={`dvl ${diff === 0 ? "dsm" : diff > 0 ? "dhi" : "dlo"}`}>{diff === 0 ? `Same as the standard (${rupees(sd)})` : `${diff > 0 ? "+" : "−"}${rupees(Math.abs(diff))} (${diff > 0 ? "+" : "−"}${Math.abs(pc)}%) ${diff > 0 ? "above" : "below"} the standard (${rupees(sd)})`}</div>}
          </>
        ) });
    }
    if (hallRows) feeRows.push({ g: "Hall and fees", label: "Expected registrations", sent: was.reg || "not set", now: v.reg || "not set",
      cell: <input inputMode="numeric" value={v.reg} onChange={(e) => set({ reg: e.target.value })} aria-label="Expected registrations" /> });
    if (hallRows && iNow && iWas) feeRows.push({ g: "Hall and fees", label: `Hall rent within ${IE_PCT}% of income`, sent: meet(iWas.ok, ieNote(iWas)), now: iNow.ok ? "Yes" : "No", cell: meet(iNow.ok, ieNote(iNow)) });
  }

  const rows: Row[] = [
    ...(hallRows ? [
    { g: "Hall and fees", label: "Hall booked", sent: was.hall, now: v.hall ? "Yes" : "No",
      cell: <label className="edck"><input type="checkbox" checked={v.hall} onChange={(e) => set({ hall: e.target.checked })} /><span>Hall is booked</span></label> },
    { g: "Hall and fees", label: "Hall rent", sent: inr(was.rent) || "not set", now: inr(v.rent) || "not set",
      cell: <input inputMode="numeric" value={v.rent} onChange={(e) => set({ rent: e.target.value })} aria-label="Hall rent" /> },
    ] : []),
    ...feeRows,
    ...(hasInst ? [
      { g: "Institution", label: "Institution", sent: s(was0.in) || "not set", now: v.inst.in || "not set",
        cell: (
          <>
            {insts.length > 0 && (
              <select aria-label="Saved institution" value="" onChange={(e) => { const x = insts.find((i) => i.id === e.target.value); if (x) set({ inst: { ...v.inst, in: x.name, ia: x.address ?? "", ip: x.pincode ?? "", im: x.map_url ?? "", inml: x.name_ml ?? "", iaml: x.address_ml ?? "", ic: x.contact_name ?? "", iph: x.contact_phone ?? "" } }); }}>
                <option value="">Pick a saved institution to fill in…</option>
                {insts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            )}
            <input className="tx" style={{ marginTop: insts.length ? 6 : 0 }} value={v.inst.in ?? ""} onChange={(e) => set({ inst: { ...v.inst, in: e.target.value } })} aria-label="Institution name" placeholder="Institution name" />
          </>
        ) },
      { g: "Institution", label: "Institution address", sent: s(was0.ia) || "not set", now: v.inst.ia || "not set",
        cell: <input className="tx" value={v.inst.ia ?? ""} onChange={(e) => set({ inst: { ...v.inst, ia: e.target.value } })} aria-label="Institution address" /> },
      { g: "Institution", label: "Held at the institution", sent: wasSame ? "Yes" : "No", now: v.inst.same !== "No" ? "Yes" : "No",
        cell: <label className="edck"><input type="checkbox" checked={v.inst.same !== "No"} onChange={(e) => set({ inst: { ...v.inst, same: e.target.checked ? "Yes" : "No" } })} /><span>The program is at the institution. Untick it to choose a different venue.</span></label> },
      { g: "Institution", label: "Pincode", sent: s(was0.ip) || "not set", now: v.inst.ip || "not set",
        cell: <input className="tx" inputMode="numeric" maxLength={6} value={v.inst.ip ?? ""} onChange={(e) => set({ inst: { ...v.inst, ip: e.target.value } })} aria-label="Institution pincode" /> },
      { g: "Institution", label: "Google Map link", sent: s(was0.im) || "not set", now: v.inst.im || "not set",
        cell: <input className="tx" value={v.inst.im ?? ""} onChange={(e) => set({ inst: { ...v.inst, im: e.target.value } })} aria-label="Institution map link" /> },
      { g: "Institution", label: "Institution contact", sent: [was0.ic, was0.iph].filter(Boolean).join(" · ") || "not set", now: [v.inst.ic, v.inst.iph].filter(Boolean).join(" · ") || "not set",
        cell: <span className="edrg"><input className="tx" value={v.inst.ic ?? ""} onChange={(e) => set({ inst: { ...v.inst, ic: e.target.value } })} aria-label="Institution contact person" placeholder="Name" /><input className="tx" inputMode="numeric" maxLength={10} value={v.inst.iph ?? ""} onChange={(e) => set({ inst: { ...v.inst, iph: e.target.value } })} aria-label="Institution contact phone" placeholder="Phone" /></span> },
      { g: "Institution", label: "Volunteer contact", sent: [was0.iv, was0.ivp].filter(Boolean).join(" · ") || "not set", now: [v.inst.iv, v.inst.ivp].filter(Boolean).join(" · ") || "not set",
        cell: <span className="edrg"><input className="tx" value={v.inst.iv ?? ""} onChange={(e) => set({ inst: { ...v.inst, iv: e.target.value } })} aria-label="Volunteer point of contact" placeholder="Name" /><input className="tx" inputMode="numeric" maxLength={10} value={v.inst.ivp ?? ""} onChange={(e) => set({ inst: { ...v.inst, ivp: e.target.value } })} aria-label="Volunteer contact phone" placeholder="Phone" /></span> },
      ...(instSame ? [
        { g: "Institution", label: "Name in Malayalam", sent: s(was0.inml) || "not set", now: v.inst.inml || "not set",
          cell: <input className="tx" lang="ml" value={v.inst.inml ?? ""} onChange={(e) => set({ inst: { ...v.inst, inml: e.target.value } })} aria-label="Institution name in Malayalam" /> },
        { g: "Institution", label: "Address in Malayalam", sent: s(was0.iaml) || "not set", now: v.inst.iaml || "not set",
          cell: <input className="tx" lang="ml" value={v.inst.iaml ?? ""} onChange={(e) => set({ inst: { ...v.inst, iaml: e.target.value } })} aria-label="Institution address in Malayalam" /> },
      ] : []),
    ] : []),
    ...(instSame ? [] : [{ g: "Venue", label: "Venue address", sent: was.venue || "not set", now: (v.venueId === "other" ? v.venueText : venueName(v.venueId)) || venueNow0 || "not set",
      cell: (
        <>
          <select value={v.venueId} onChange={(e) => set({ venueId: e.target.value })} aria-label="Venue">
            <option value="">Not decided yet</option>
            {venues.map((x) => <option key={x.id} value={x.id}>{x.name}{venueAddr(x.name, x.address) ? `, ${venueAddr(x.name, x.address)}` : ""}</option>)}
            <option value="other">Other (type the address)</option>
          </select>
          {v.venueId && v.venueId !== "other" && (() => { const xv = venues.find((x) => x.id === v.venueId); const a = venueAddr(xv?.name, xv?.address); return a ? <div className="sub">{a}</div> : null; })()}
          {v.venueId === "other" && (
            <div style={{ display: "grid", gap: 6, marginTop: 6 }}>
              <input className="tx" value={v.venueText} onChange={(e) => set({ venueText: e.target.value })} aria-label="Venue name" placeholder="Venue name" />
              <input className="tx" value={v.vaddr} onChange={(e) => set({ vaddr: e.target.value })} aria-label="Venue address" placeholder="Venue address" />
              <input className="tx" lang="ml" value={v.vml} onChange={(e) => set({ vml: e.target.value })} aria-label="Venue name in Malayalam" placeholder="Venue name in Malayalam" />
              <input className="tx" lang="ml" value={v.vaml} onChange={(e) => set({ vaml: e.target.value })} aria-label="Venue address in Malayalam" placeholder="Venue address in Malayalam" />
            </div>
          )}
        </>
      ) }]),
    ...(visit ? [{ g: "Boarding", label: "Boarding point", sent: was.board || "not set", now: v.board || "not set",
      cell: <><input className="tx" list="board-list" value={v.board} onChange={(e) => set({ board: e.target.value })} aria-label="Boarding point" /><datalist id="board-list">{points.map((b) => <option key={b.id} value={b.name} />)}</datalist></> }] : []),
    ...(hasInst && instSame ? [] : [{ g: "Venue", label: "Pincode", sent: was.pin || "not set", now: v.pin || "not set",
      cell: <input className="tx" inputMode="numeric" value={v.pin} onChange={(e) => set({ pin: e.target.value })} aria-label="Pincode" /> },
    { g: "Venue", label: "Google Map link", sent: was.map || "not set", now: v.map || "not set",
      cell: <input className="tx" value={v.map} onChange={(e) => set({ map: e.target.value })} aria-label="Google Map link" /> }]),
    { g: "Dates and sessions", label: days > 1 ? "Dates" : "Date", sent: was.start === was.end || !was.end ? dmy(was.start) : `${dmy(was.start)} to ${dmy(was.end)}`,
      now: v.start === v.end || !v.end ? dmy(v.start) : `${dmy(v.start)} to ${dmy(v.end)}`,
      cell: (
        <span className="edrg">
          <input type="date" className="tx" value={v.start} onChange={(e) => set({ start: e.target.value, end: v.end && v.end >= e.target.value && days > 1 ? v.end : e.target.value })} aria-label="Start date" />
          {days > 1 && <input type="date" className="tx" value={v.end} min={v.start} onChange={(e) => set({ end: e.target.value })} aria-label="End date" />}
        </span>
      ) },
    ...(timeRow ? [{ g: "Dates and sessions", label: "Time", sent: [was.tf, was.tt].filter(Boolean).join(" to ") || "not set", now: [v.tf, v.tt].filter(Boolean).join(" to ") || "not set",
      cell: (
        <span className="edrg">
          <input type="time" className="tx" value={v.tf} onChange={(e) => set({ tf: e.target.value })} aria-label="Start time" />
          <input type="time" className="tx" value={v.tt} onChange={(e) => set({ tt: e.target.value })} aria-label="End time" />
        </span>
      ) }] : []),
    ...(showBatches ? [{ g: "Dates and sessions", label: "Session batches", sent: was.batches || "not set", now: v.batches.join(" / ") || "not set",
      cell: (
        <span className="edbt">
          {BATCHES.map((b) => (
            <label key={b} className="edck"><input type="checkbox" checked={v.batches.includes(b)} onChange={(e) => set({ batches: BATCHES.filter((x) => (x === b ? e.target.checked : v.batches.includes(x))) })} /><span>{b}</span></label>
          ))}
        </span>
      ) }] : []),
    ...(showBatches ? [{ g: "Dates and sessions", label: "Closing day", sent: d.closingMorning === true || d.closingMorning === "Yes" ? "Morning session only" : "Full day", now: v.closing ? "Morning session only" : "Full day",
      cell: <label className="edck"><input type="checkbox" checked={v.closing} onChange={(e) => set({ closing: e.target.checked })} /><span>Closing day: morning session only</span></label> }] : []),
    ...(isIE ? [
      { g: "Inner Engineering questions", label: "Games ground", sent: s(d.gamesGround) || "not set", now: v.games || "not set",
        cell: <select value={v.games} onChange={(e) => set({ games: e.target.value })} aria-label="Games ground available"><option value="">Not set</option><option>Yes</option><option>No</option></select> },
      { g: "Inner Engineering questions", label: "Class materials", sent: s(d.classMaterials) || "not set", now: v.mats || "not set",
        cell: <select value={v.mats} onChange={(e) => set({ mats: e.target.value })} aria-label="Class materials arranged"><option value="">Not set</option><option>Yes</option><option>No</option></select> },
    ] : []),
  ];

  let last = "";
  return (
    <div className="spg">
      <div className="pghd" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
        <div className="pghd">
          <h1>{ro ? "Request changes" : "Edit request"}</h1>
          <div className="sub">{centreLabel(r)} · {baseName(r.program_name)} · {dmy(r.start_date ?? "")}</div>
        </div>
        <button className="o" onClick={back}><Ic n="back" /> Back to request</button>
      </div>
      <div className="card">
      {ro && <div className="sub">This request is already {r.status === "Awaiting Web Update" ? "confirmed" : r.status.toLowerCase()}, so its details are read only.</div>}

      <div className="edtab">
        <div className="edh"><span>Field</span><span>As sent by the centre</span><span>{ro ? "Now" : "Update to"}</span></div>
        {rows.filter((row) => !((visit || temple || online) && row.g === "Venue") && !(online && row.label === "Held at the institution")).map((row) => {
          const gh = row.g !== last ? <div className="edg">{row.g}</div> : null;
          last = row.g;
          return (
            <Fragment key={row.label}>
              {gh}
              <div className="edr"><span className="edl">{row.label}</span><span className="edo">{row.sent}</span><span className="edn">{ro ? <span>{row.now}</span> : row.cell}</span></div>
            </Fragment>
          );
        })}
      </div>

      {!ro && (
        <>
          <div className="edsum">
            {calc.bad.length ? `Please check: ${calc.bad.join(", ")}.` : calc.ch.length ? `Changing: ${calc.ch.map((x) => `${x[0].toLowerCase()} ${x[1]} to ${x[2]}`).join(" · ")}` : "Nothing changed yet. Change a value above to continue."}
          </div>
          <div>
            <label className="lb" htmlFor="ed_note">Note about the change (required)</label>
            <textarea id="ed_note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why is this being changed? For example: centre called, the hall rent is now ₹4,000." />
          </div>
          {err && <div className="edErr" role="alert">{err}</div>}
        </>
      )}

      {edits.length > 0 && (
        <div className="edhist">
          <div className="edht2"><div className="edht">Change history</div></div>
          {edits.slice().reverse().map((x, i) => (
            <div className="edhe" key={i}>
              <div className="edhh">{new Date(x.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} · <Who email={x.by} /></div>
              <div className="edhn">{x.note}</div>
              {x.ch.map((c, j) => <div key={j} className={`edhc${j % 2 ? " z1" : ""}`}><span>{c[0]}</span><span>{c[1]} to <b>{c[2]}</b></span></div>)}
            </div>
          ))}
        </div>
      )}

      <div className="edf">
        {ro ? <button onClick={back}>Done</button> : (
          <>
            <button className="o" onClick={back}>Cancel</button>
            <button onClick={save} disabled={!canSave}>Save changes</button>
          </>
        )}
      </div>
      </div>
    </div>
  );
}
