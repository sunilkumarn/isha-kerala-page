"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Pager from "../Pager";
import { Ic } from "../Icons";
import { supabase } from "@/lib/supabase";
import { ACTIVE_STATUSES } from "@/lib/scheduling";
import { DORDER, KW, isKw, useDistricts } from "../CityOptions";
import { shortNames } from "@/lib/shortName";

type T = { id: string; name: string; capabilities: string[]; full_time: boolean; tags: string[] };
type City = { id: string; name: string };
type P = { id: string; teacher_id: string; label_id: string | null; start_date: string; end_date: string | null; place: string | null };
type R = { id: string; program_name: string; status: string; start_date: string | null; end_date: string | null; teacher_id: string | null; city_id: string };
type L = { id: string; label: string; program_name: string | null };
type Slot = { id: string; sunday: string; city_id: string };

const MONF = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PER = 15;
const endOf = (s: string, e: string | null) => e ?? s;
const key = (s: string) => s.trim().toLowerCase();
const day = (s: string) => +s.split("-")[2];
const short = (s: string) => `Sun ${day(s)} ${MON[+s.split("-")[1] - 1]}`;
const longDate = (s: string) => `Sunday, ${day(s)} ${MONF[+s.split("-")[1] - 1]}`;
const isSat = (t: { capabilities: string[] }) => t.capabilities.some((c) => c.toLowerCase() === "satsang");
const pad = (n: number) => String(n).padStart(2, "0");
const ini = (n: string) => n.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();

/** Sundays of a month (YYYY-MM). */
function sundays(ym: string): string[] {
  const [y, m] = ym.split("-").map(Number);
  const out: string[] = [];
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  for (let d = 1; d <= n; d++) { const iso = `${y}-${pad(m)}-${pad(d)}`; if (new Date(`${iso}T00:00:00Z`).getUTCDay() === 0) out.push(iso); }
  return out;
}
const addMonth = (ym: string, k: number) => { const [y, m] = ym.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + k, 1)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; };

/**
 * Satsang Ishanga Calendar. For each Sunday the scheduler marks the centres that hold Satsang, then chooses one ishanga for each.
 * Only those centres are listed. A centre with a Monthly Satsang request that Sunday is listed on its own.
 * An ishanga can be at one centre on a Sunday. When the centre's request arrives, the planned ishanga is pre-selected there.
 */
export default function SatsangPlan({ okFor, canPlan, canSlots, email, initialDate, initialCentre }: { okFor: (t: T) => boolean; canPlan: boolean; canSlots: boolean; email?: string; initialDate?: string; initialCentre?: string }) {
  const districts = useDistricts();
  const start = (initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate) ? initialDate : new Date(Date.now() + 19800000).toISOString().slice(0, 7) + "-01").slice(0, 7);
  const [ym, setYm] = useState(start);
  const [cities, setCities] = useState<City[]>([]);
  const [teachers, setTeachers] = useState<T[]>([]);
  const [labels, setLabels] = useState<L[]>([]);
  const [plans, setPlans] = useState<P[]>([]);
  const [reqs, setReqs] = useState<R[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotsOk, setSlotsOk] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState<{ d: string; ids: string[]; q: string } | null>(null);
  const [pages, setPages] = useState<Record<string, number>>({});
  const scrolled = useRef(false);
  const dragRef = useRef<{ tid: string; from: string | null } | null>(null);
  const [over, setOver] = useState("");
  const [dragging, setDragging] = useState(false);
  const [tap, setTap] = useState("");
  const [find, setFind] = useState("");
  // Phone: months list, one Sunday as a page, a sheet to pick an ishanga, and a page to choose centres.
  const [phone, setPhone] = useState(false);
  const [openSun, setOpenSun] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ c: City; d: string } | null>(null);
  const [sheetQ, setSheetQ] = useState("");
  const [rowQ, setRowQ] = useState("");
  const [needOnly, setNeedOnly] = useState(false);
  const [selOnly, setSelOnly] = useState(false);
  const opened = useRef(false);
  const [trayOpen, setTrayOpen] = useState<Record<string, boolean>>({});   // the free list is one quiet line until someone opens it or searches

  const from = `${ym}-01`;
  const to = `${ym}-${pad(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate())}`;

  const load = useCallback(async () => {
    const [c, t, l, p, r, s] = await Promise.all([
      supabase.from("cities").select("id, name").order("name"),
      supabase.from("teachers").select("id, name, capabilities, full_time, tags").eq("active", true).order("name"),
      supabase.from("plan_labels").select("id, label, program_name"),
      supabase.from("teacher_plans").select("id, teacher_id, label_id, start_date, end_date, place").lte("start_date", to),
      supabase.from("requests").select("id, program_name, status, start_date, end_date, teacher_id, city_id").in("status", ACTIVE_STATUSES).lte("start_date", to),
      supabase.from("satsang_slots").select("id, sunday, city_id").gte("sunday", from).lte("sunday", to),
    ]);
    const e = c.error ?? t.error ?? l.error ?? p.error ?? r.error;
    setMsg(e ? e.message : null);
    setSlotsOk(!s.error);
    setCities((c.data ?? []) as City[]);
    setTeachers((t.data ?? []) as T[]);
    setLabels((l.data ?? []) as L[]);
    setPlans(((p.data ?? []) as P[]).filter((x) => endOf(x.start_date, x.end_date) >= from));
    setReqs(((r.data ?? []) as R[]).filter((x) => x.start_date && endOf(x.start_date, x.end_date) >= from));
    setSlots(s.error ? [] : ((s.data ?? []) as Slot[]));
  }, [from, to]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const m = window.matchMedia("(max-width:719px)");
    const f = () => setPhone(m.matches);
    f(); m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, []);
  // The pages and sheets sit over the screen, so the page behind does not scroll.
  useEffect(() => {
    if (!phone || !(openSun || pick)) return;
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [phone, openSun, pick]);

  const satLabel = labels.find((l) => l.program_name === "Monthly Satsang") ?? null;
  const labelName = useMemo(() => new Map(labels.map((l) => [l.id, l.label])), [labels]);
  const cityName = useMemo(() => new Map(cities.map((c) => [c.id, c.name])), [cities]);
  const cityByName = useMemo(() => new Map(cities.map((c) => [key(c.name), c])), [cities]);
  const tById = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);
  const satTeachers = useMemo(() => teachers.filter(isSat), [teachers]);
  const sn = useMemo(() => shortNames(satTeachers), [satTeachers]);
  const isSatPlan = useCallback((p: P) => !!p.label_id && labels.find((l) => l.id === p.label_id)?.program_name === "Monthly Satsang", [labels]);
  const isSatReq = (r: R) => r.program_name.replace(/\s*\(Private institution\)\s*$/i, "") === "Monthly Satsang";

  const planAt = (c: City, d: string) => plans.find((p) => isSatPlan(p) && p.start_date === d && key(p.place ?? "") === key(c.name)) ?? null;
  const reqAt = (c: City, d: string) => reqs.find((r) => isSatReq(r) && r.city_id === c.id && r.start_date! <= d && endOf(r.start_date!, r.end_date) >= d) ?? null;
  const slotAt = (c: City, d: string) => slots.find((s) => s.sunday === d && s.city_id === c.id) ?? null;

  /** What this ishanga is already doing on that date, apart from the cell being edited. */
  const busyOn = (tid: string, d: string, exceptPlan?: string): string | null => {
    const p = plans.find((x) => x.teacher_id === tid && x.id !== exceptPlan && x.start_date <= d && endOf(x.start_date, x.end_date) >= d);
    if (p) return `${p.label_id ? labelName.get(p.label_id) ?? "a plan" : "a plan"}${p.place ? ` at ${p.place}` : ""}`;
    const r = reqs.find((x) => x.teacher_id === tid && x.start_date! <= d && endOf(x.start_date!, x.end_date) >= d);
    return r ? `${r.program_name} at ${cityName.get(r.city_id) ?? "a centre"}` : null;
  };

  const order = [...DORDER, "Other", KW];
  const dOf = (c: City) => (isKw(c.name) ? KW : districts[c.id] || "Other");
  const sun = useMemo(() => sundays(ym), [ym]);

  /** Centres on a Sunday: the ones marked, plus any with a plan or a request that day. */
  const rowsOn = (d: string): City[] => {
    const ids = new Set<string>();
    slots.filter((s) => s.sunday === d).forEach((s) => ids.add(s.city_id));
    plans.filter((p) => isSatPlan(p) && p.start_date === d).forEach((p) => { const c = cityByName.get(key(p.place ?? "")); if (c) ids.add(c.id); });
    reqs.filter((r) => isSatReq(r) && r.start_date! <= d && endOf(r.start_date!, r.end_date) >= d).forEach((r) => ids.add(r.city_id));
    return cities.filter((c) => ids.has(c.id)).sort((a, b) => order.indexOf(dOf(a)) - order.indexOf(dOf(b)) || a.name.localeCompare(b.name));
  };

  // Opened from a request: scroll to that Sunday once the data is in.
  useEffect(() => {
    if (!initialDate || scrolled.current || !cities.length) return;
    const el = document.getElementById(`sd-${initialDate}`);
    if (!el) return;
    scrolled.current = true;
    el.scrollIntoView({ block: "start", behavior: "smooth" });
  });

  const say = (m: string) => { setToast(m); setTimeout(() => setToast(""), 2600); };
  const log = async (kind: string, text: string) => { await supabase.from("plan_log").insert({ by_email: email, kind, text }); };

  const setIshanga = async (c: City, d: string, tid: string) => {
    if (!satLabel) return setMsg("The Satsang label is missing under Plan labels. Ask the admin.");
    setBusy(true); setMsg(null);
    const cur = planAt(c, d);
    let res;
    if (!tid && cur) res = await supabase.from("teacher_plans").delete().eq("id", cur.id);
    else if (tid && cur) res = await supabase.from("teacher_plans").update({ teacher_id: tid }).eq("id", cur.id);
    else if (tid) res = await supabase.from("teacher_plans").insert({ teacher_id: tid, label_id: satLabel.id, start_date: d, end_date: d, place: c.name, status: "Planned", days: 1 });
    if (res?.error) { setMsg(res.error.message); setBusy(false); return; }
    const who = tById.get(tid)?.name ?? "";
    if (!tid && cur) await log("r", `Removed Satsang at ${c.name}, ${short(d)}, for ${tById.get(cur.teacher_id)?.name ?? "an ishanga"}.`);
    else if (cur) await log("e", `Satsang at ${c.name}, ${short(d)}: changed to ${who}.`);
    else await log("p", `Planned Satsang at ${c.name} for ${who}, ${short(d)}.`);
    await load();
    setBusy(false);
    say(tid ? "Saved." : "Removed.");
  };

  /** Take centres off a Sunday: removes their mark and any planned ishanga. Returns false if something failed. */
  const takeOff = async (d: string, list: City[]): Promise<boolean> => {
    for (const c of list) {
      const p = planAt(c, d);
      if (p) { const r = await supabase.from("teacher_plans").delete().eq("id", p.id); if (r.error) { setMsg(r.error.message); return false; } }
      const s = slotAt(c, d);
      if (s) { const r = await supabase.from("satsang_slots").delete().eq("id", s.id); if (r.error) { setMsg(r.error.message); return false; } }
    }
    return true;
  };

  const removeOne = async (c: City, d: string) => {
    const p = planAt(c, d);
    if (!confirm(`Remove ${c.name} from ${longDate(d)}?${p ? ` ${tById.get(p.teacher_id)?.name ?? "The planned ishanga"} will be free again.` : ""}`)) return;
    setBusy(true); setMsg(null);
    if (await takeOff(d, [c])) { await log("r", `Took ${c.name} off Satsang on ${short(d)}.`); await load(); say("Removed."); }
    setBusy(false);
  };

  const openPick = (d: string) => setPick({ d, ids: rowsOn(d).map((c) => c.id), q: "" });
  const savePick = async () => {
    if (!pick) return;
    const d = pick.d;
    const now = new Set(rowsOn(d).map((c) => c.id));
    const add = cities.filter((c) => pick.ids.includes(c.id) && !now.has(c.id));
    const drop = cities.filter((c) => now.has(c.id) && !pick.ids.includes(c.id));
    const withPlan = drop.filter((c) => planAt(c, d));
    if (withPlan.length && !confirm(`${withPlan.map((c) => c.name).join(", ")} ${withPlan.length === 1 ? "has" : "have"} an ishanga planned. Removing ${withPlan.length === 1 ? "it" : "them"} also removes ${withPlan.length === 1 ? "that plan" : "those plans"}.`)) return;
    setBusy(true); setMsg(null);
    if (add.length) {
      const r = await supabase.from("satsang_slots").insert(add.map((c) => ({ sunday: d, city_id: c.id, created_by: email })));
      if (r.error) { setMsg(r.error.message); setBusy(false); return; }
    }
    if (drop.length && !(await takeOff(d, drop))) { setBusy(false); await load(); return; }
    if (add.length || drop.length) await log("p", `Satsang on ${short(d)}: ${add.length ? `added ${add.map((c) => c.name).join(", ")}` : ""}${add.length && drop.length ? "; " : ""}${drop.length ? `removed ${drop.map((c) => c.name).join(", ")}` : ""}.`);
    setPick(null);
    await load();
    setBusy(false);
    say("Centres saved.");
  };

  /** Put an ishanga at a centre: from the free strip, or moved from another centre (a swap if that centre already has someone). */
  const placeAt = async (tid: string, from: City | null, to: City, d: string) => {
    if (!satLabel) return setMsg("The Satsang label is missing under Plan labels. Ask the admin.");
    if (from && from.id === to.id) return;
    if (reqAt(to, d)?.teacher_id) return setMsg(`${to.name} is already confirmed for this Sunday. Change it from the request.`);
    const t = tById.get(tid);
    if (!t || !okFor(t)) return setMsg("You are not set up to plan this ishanga.");
    const tp = planAt(to, d);
    const occ = tp ? tById.get(tp.teacher_id) : undefined;
    if (occ && !okFor(occ)) return setMsg(`${occ.name} is planned by someone else.`);
    const fp = from ? planAt(from, d) : null;
    setBusy(true); setMsg(null);
    const fail = async (m: string) => { setMsg(m); await load(); setBusy(false); };
    if (!from) {
      const r = tp ? await supabase.from("teacher_plans").update({ teacher_id: tid }).eq("id", tp.id)
        : await supabase.from("teacher_plans").insert({ teacher_id: tid, label_id: satLabel.id, start_date: d, end_date: d, place: to.name, status: "Planned", days: 1 });
      if (r.error) return fail(r.error.message);
      await log(tp ? "e" : "p", tp ? `Satsang at ${to.name}, ${short(d)}: changed to ${t.name}.` : `Planned Satsang at ${to.name} for ${t.name}, ${short(d)}.`);
    } else if (fp && !tp) {
      const r = await supabase.from("teacher_plans").update({ place: to.name }).eq("id", fp.id);
      if (r.error) return fail(r.error.message);
      await log("e", `Satsang ${short(d)}: ${t.name} moved from ${from.name} to ${to.name}.`);
    } else if (fp && tp && occ) {
      // Swap: free the other centre first, move this plan across, then plan the other ishanga where this one was.
      const a = await supabase.from("teacher_plans").delete().eq("id", tp.id);
      if (a.error) return fail(a.error.message);
      const b = await supabase.from("teacher_plans").update({ place: to.name }).eq("id", fp.id);
      if (b.error) return fail(b.error.message);
      const c2 = await supabase.from("teacher_plans").insert({ teacher_id: occ.id, label_id: satLabel.id, start_date: d, end_date: d, place: from.name, status: "Planned", days: 1 });
      if (c2.error) return fail(c2.error.message);
      await log("e", `Satsang ${short(d)}: ${t.name} and ${occ.name} swapped, ${t.name} to ${to.name}, ${occ.name} to ${from.name}.`);
    }
    await load();
    setBusy(false);
    say("Saved.");
  };
  const unplace = async (c: City, d: string) => {
    const p = planAt(c, d);
    if (!p) return;
    const t = tById.get(p.teacher_id);
    if (t && !okFor(t)) return setMsg(`${t.name} is planned by someone else.`);
    setBusy(true); setMsg(null);
    const r = await supabase.from("teacher_plans").delete().eq("id", p.id);
    if (r.error) setMsg(r.error.message);
    else { await log("r", `Removed Satsang at ${c.name}, ${short(d)}, for ${t?.name ?? "an ishanga"}.`); await load(); say("Removed."); }
    setBusy(false);
  };
  const endDrag = () => { dragRef.current = null; setDragging(false); setOver(""); };
  const dropOn = async (c: City, d: string) => {
    const dg = dragRef.current; endDrag();
    if (dg) await placeAt(dg.tid, dg.from ? cityByName.get(key(dg.from)) ?? null : null, c, d);
  };
  const dropOnTray = async (d: string) => {
    const dg = dragRef.current; endDrag();
    if (dg?.from) { const c = cityByName.get(key(dg.from)); if (c) await unplace(c, d); }
  };

  const title = `${MONF[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
  const thisMonth = new Date(Date.now() + 19800000).toISOString().slice(0, 7);

  const cardFor = (c: City, d: string) => {
    const p = planAt(c, d), r = reqAt(c, d);
    const conf = r && r.teacher_id ? tById.get(r.teacher_id) : undefined;
    const cur = p ? tById.get(p.teacher_id) : undefined;
    const mayMove = canPlan && !!cur && okFor(cur);
    const armed = !!tap && !conf;
    return (
      <div className={`sdk${conf ? " ok" : ""}${over === `${d}|${c.id}` ? " over" : ""}${key(c.name) === key(initialCentre ?? "") ? " hl" : ""}`} key={c.id}
        onDragOver={(e) => { if (canPlan && dragRef.current && !conf) { e.preventDefault(); setOver(`${d}|${c.id}`); } }}
        onDragLeave={() => setOver((o) => (o === `${d}|${c.id}` ? "" : o))}
        onDrop={(e) => { e.preventDefault(); dropOn(c, d); }}>
        <div className="sdkt">
          <span className={`sdav${conf || cur ? " ok" : ""}`}>{ini(c.name)}</span>
          <div className="sdc"><b>{c.name}</b>{dOf(c) && key(dOf(c)) !== key(c.name) ? <span className="sub">{dOf(c)}</span> : null}</div>
          {canSlots && !r ? <button className="sdx" aria-label={`Remove ${c.name} from this Sunday`} title="Remove this centre from the Sunday" disabled={busy} onClick={() => removeOne(c, d)}><Ic n="x" /></button> : <span className="sdx" />}
        </div>
        {conf ? (
          <div className="sdslot conf" title="Confirmed"><span className="sdia">{ini(conf.name)}</span><b>{conf.name}</b><Ic n="check" /></div>
        ) : cur ? (
          <div className={`sdslot plan${mayMove ? " grab" : ""}`} title="Planned" draggable={mayMove} onDragStart={(e) => { dragRef.current = { tid: cur.id, from: c.name }; setDragging(true); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", cur.name); }} onDragEnd={endDrag}
            onClick={() => { if (tap && mayMove) { /* tap on a planned centre while holding a name: swap in the held one */ placeAt(tap, null, c, d); setTap(""); } }}>
            <span className="sdia">{ini(cur.name)}</span><b>{cur.name}</b>
            {mayMove && <button className="sdx" aria-label={`Free ${cur.name}`} title="Free this ishanga" disabled={busy} onClick={(e) => { e.stopPropagation(); unplace(c, d); }}><Ic n="x" /></button>}
          </div>
        ) : (
          <button className={`sdslot empty${armed ? " armed" : ""}`} disabled={!canPlan || busy} onClick={() => { if (tap) { placeAt(tap, null, c, d); setTap(""); } }}>
            {!canPlan ? "No one planned" : tap ? `Place ${tById.get(tap)?.name ?? ""} here` : "Drop an ishanga here"}
          </button>
        )}
        {r && !r.teacher_id && <div className="sdrr"><span>{p ? "Request raised" : "Request raised, no ishanga"}</span><Link href={`/scheduling/${r.id}`} className="sdro" aria-label="Open request" title="Open request"><Ic n="external" /></Link></div>}
        {conf && r && <div className="sdrr"><span>Request raised</span><Link href={`/scheduling/${r.id}`} className="sdro" aria-label="Open request" title="Open request"><Ic n="external" /></Link></div>}
      </div>
    );
  };

  const card = (d: string) => {
    const rows = rowsOn(d);
    const have = rows.filter((c) => planAt(c, d) || reqAt(c, d)?.teacher_id).length;
    const free = satTeachers.filter((t) => okFor(t) && !busyOn(t.id, d));
    const pg = Math.min(pages[d] ?? 0, Math.max(0, Math.ceil(rows.length / PER) - 1));
    const shown = rows.slice(pg * PER, pg * PER + PER);
    const open = pick?.d === d;
    return (
      <section className={`sdcard${rows.length ? "" : " empty"}`} id={`sd-${d}`} key={d}>
        <div className="sdh">
          <div className={`sddt${rows.length ? "" : " mu"}`}><b>{day(d)}</b><span>Sun</span></div>
          <div className="sdt">
            <b>{longDate(d)}</b>
            <span className="sub">{rows.length ? `${rows.length} ${rows.length === 1 ? "centre" : "centres"}, ${have} ${have === 1 ? "has" : "have"} an ishanga` : "No centres marked yet"}</span>
            {rows.length > 0 && <div className="sdbar"><i style={{ width: `${Math.round((have / rows.length) * 100)}%` }} /></div>}
          </div>
          {canSlots && <button className={open ? "o" : ""} onClick={() => (open ? setPick(null) : openPick(d))}><Ic n="map" />{open ? "Close" : rows.length ? "Edit centres" : "Choose centres"}</button>}
        </div>
        {open && pick && (
          <div className="sdpk">
            <input value={pick.q} onChange={(e) => setPick({ ...pick, q: e.target.value })} placeholder="Search centre" aria-label="Search centre" />
            {order.filter((g) => cities.some((c) => dOf(c) === g && key(c.name).includes(key(pick.q)))).map((g) => {
              const list = cities.filter((c) => dOf(c) === g && key(c.name).includes(key(pick.q))).sort((a, b) => a.name.localeCompare(b.name));
              const free2 = list.filter((c) => !reqAt(c, d));
              const all = free2.length > 0 && free2.every((c) => pick.ids.includes(c.id));
              return (
                <div className="sdg" key={g}>
                  <div className="sdgh"><b>{g}</b>
                    {free2.length > 0 && <button type="button" className="o s" onClick={() => setPick({ ...pick, ids: all ? pick.ids.filter((id) => !free2.some((c) => c.id === id)) : Array.from(new Set([...pick.ids, ...free2.map((c) => c.id)])) })}>{all ? "Clear" : "Select all"}</button>}
                  </div>
                  <div className="sdch">
                    {list.map((c) => {
                      const on = pick.ids.includes(c.id), fixed = !!reqAt(c, d);
                      return <button type="button" key={c.id} className={`sdchip${on ? " on" : ""}`} disabled={fixed} title={fixed ? "This centre has a request for this Sunday" : undefined} onClick={() => setPick({ ...pick, ids: on ? pick.ids.filter((id) => id !== c.id) : [...pick.ids, c.id] })}>{on && <Ic n="check" />}{c.name}</button>;
                    })}
                  </div>
                </div>
              );
            })}
            <div className="acts"><button disabled={busy} onClick={savePick}>Save centres</button><button className="o" onClick={() => setPick(null)}>Cancel</button><span className="sub">{pick.ids.length} selected</span></div>
          </div>
        )}
        {rows.length > 0 && (
          <>
            {canPlan && (
              <div className={`sdtray${over === `${d}|tray` ? " over" : ""}`}
                onDragOver={(e) => { if (dragRef.current?.from) { e.preventDefault(); setOver(`${d}|tray`); } }}
                onDragLeave={() => setOver((o) => (o === `${d}|tray` ? "" : o))}
                onDrop={(e) => { e.preventDefault(); dropOnTray(d); }}>
                {(() => {
                  const hit = free.filter((t) => key(t.name).includes(key(find)));
                  const typing = key(find).length > 0, open = !!trayOpen[d];
                  const list = open ? hit : typing ? hit.slice(0, 8) : [];
                  const chip = (t: (typeof free)[number]) => (
                    <button key={t.id} type="button" className={`sdic${tap === t.id ? " on" : ""}`} draggable disabled={busy}
                      onDragStart={(e) => { dragRef.current = { tid: t.id, from: null }; setDragging(true); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", t.name); }} onDragEnd={endDrag}
                      onClick={() => setTap(tap === t.id ? "" : t.id)}><span className="sdia">{ini(t.name)}</span>{t.name}</button>
                  );
                  return (
                    <>
                      <div className="sdtt"><b>Free this Sunday · {free.length}</b>
                        <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find ishanga" aria-label="Find ishanga" />
                        {free.length > 0 && <button type="button" className="o s" aria-expanded={open} onClick={() => setTrayOpen({ ...trayOpen, [d]: !open })}>{open ? "Hide list" : "Show all"}</button>}
                        <span className="sub">{tap ? `Tap a centre to place ${tById.get(tap)?.name ?? ""}.` : "Drag a name onto a centre. On a phone, tap a name, then a centre."}</span>
                      </div>
                      {!free.length ? <div className="sdchips"><span className="sub">Every ishanga you can plan is placed.</span></div>
                        : !open && !typing ? <div className="sub sdsum">{free.slice(0, 4).map((t) => t.name).join(" · ")}{free.length > 4 ? ` · +${free.length - 4} more` : ""}</div>
                        : <>
                          <div className={`sdchips${open ? " sdscroll" : ""}`}>
                            {list.map(chip)}
                            {!hit.length && <span className="sub">No free ishanga matches “{find.trim()}”.</span>}
                          </div>
                          {!open && hit.length > list.length && <div className="sub sdsum">{hit.length - list.length} more match. Use Show all to see them.</div>}
                        </>}
                    </>
                  );
                })()}
              </div>
            )}
            {rows.length > PER && <Pager total={rows.length} page={pg} size={PER} onPage={(n) => setPages({ ...pages, [d]: n })} label="centres" />}
            <div className={`sdgrid${dragging ? " dragging" : ""}`}>{shown.map((c) => cardFor(c, d))}</div>
          </>
        )}
      </section>
    );
  };

  // ---- Phone ----
  const todayIso = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  const stateOf = (c: City, d: string) => {
    const p = planAt(c, d), r = reqAt(c, d);
    const conf = r && r.teacher_id ? tById.get(r.teacher_id) : undefined;
    const cur = p ? tById.get(p.teacher_id) : undefined;
    return { p, r, conf, cur };
  };
  const haveOn = (d: string) => rowsOn(d).filter((c) => { const x = stateOf(c, d); return x.cur || x.conf; }).length;

  const phoneMonth = () => {
    const nextSun = ym === thisMonth ? sun.find((d) => d >= todayIso) : undefined;
    return (
      <div className="smp">
        {!canSlots && <div className="smi">You can see the plans. Only people allowed to plan Satsang ishangas can change them.</div>}
        <div className="smn">
          <button className="o" aria-label="Previous month" onClick={() => { setYm(addMonth(ym, -1)); setPick(null); }}><Ic n="chevleft" /></button>
          <b>{title}</b>
          <button className="o" aria-label="Next month" onClick={() => { setYm(addMonth(ym, 1)); setPick(null); }}><Ic n="chevright" /></button>
        </div>
        {ym !== thisMonth && <button className="smt" onClick={() => { setYm(thisMonth); setPick(null); }}>This month</button>}
        {sun.map((d) => {
          const rows = rowsOn(d), have = haveOn(d), need = rows.length - have;
          return (
            <div key={d} className={`smr${d < todayIso ? " past" : ""}`} role="button" tabIndex={0} onClick={() => setOpenSun(d)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpenSun(d); } }}>
              <div className="smd"><b>{day(d)}</b>Sun</div>
              <div className="smx2">
                {rows.length ? (
                  <>
                    <b>{need === 0 ? `All ${rows.length} have an ishanga` : `${need} still need an ishanga`}</b>
                    <span className="sub">{rows.length} {rows.length === 1 ? "centre" : "centres"}{d === nextSun ? " · Next" : ""}</span>
                    <div className="sdbar"><i style={{ width: `${Math.round((have / rows.length) * 100)}%` }} /></div>
                  </>
                ) : <span className="sub">No centres yet{d === nextSun ? " · Next" : ""}</span>}
              </div>
              {rows.length ? <span className="smc" aria-hidden="true"><Ic n="chevright" /></span>
                : canSlots ? <button type="button" className="o s" onClick={(e) => { e.stopPropagation(); setOpenSun(d); openPick(d); }}>Choose</button> : null}
            </div>
          );
        })}
      </div>
    );
  };

  const closeSun = () => { setOpenSun(null); setPick(null); setSheet(null); setRowQ(""); setNeedOnly(false); setSelOnly(false); };

  const phoneSunday = (d: string) => {
    const rows = rowsOn(d), have = haveOn(d), need = rows.length - have;
    const free = satTeachers.filter((t) => okFor(t) && !busyOn(t.id, d));
    const q = key(rowQ);
    const list = rows.filter((c) => (!q || key(c.name).includes(q)) && (!needOnly || !(stateOf(c, d).cur || stateOf(c, d).conf)));
    return (
      <div className="smo" role="dialog" aria-label={longDate(d)}>
        <div className="smh"><button type="button" className="smb" aria-label="Back to the month" onClick={closeSun}><Ic n="chevleft" /></button><b>{short(d)} {d.slice(0, 4)}</b></div>
        <div className="smbody">
          {msg && <div className="err" role="alert">{msg}</div>}
          {!canSlots && <div className="smi">You can see the plans. Only people allowed to plan Satsang ishangas can change them.</div>}
          {rows.length === 0 ? (
            <div className="sme"><b>No centres marked yet</b><span className="sub">Choose the centres that have Satsang this Sunday, then add an ishanga to each.</span>
              {canSlots && <button type="button" className="smeb" onClick={() => openPick(d)}><Ic n="map" />Choose centres</button>}</div>
          ) : (
            <>
              <div className="smsum"><b>{need === 0 ? `All ${rows.length} centres have an ishanga` : `${have} of ${rows.length} centres have an ishanga`}</b><div className="sdbar"><i style={{ width: `${Math.round((have / rows.length) * 100)}%` }} /></div></div>
              {canSlots && <button type="button" className="smeb" onClick={() => openPick(d)}><Ic n="map" />Edit centres</button>}
              {rows.length > 8 && (
                <div className="smf">
                  <input value={rowQ} onChange={(e) => setRowQ(e.target.value)} placeholder="Search centre" aria-label="Search centre" />
                  <div className="smfc">
                    <button type="button" className={`fch${!needOnly ? " act" : ""}`} onClick={() => setNeedOnly(false)}>All {rows.length}</button>
                    <button type="button" className={`fch${needOnly ? " act" : ""}`} onClick={() => setNeedOnly(true)}>Needs an ishanga {need}</button>
                  </div>
                </div>
              )}
              {list.map((c) => {
                const { r, conf, cur } = stateOf(c, d);
                const mayMove = canPlan && !!cur && okFor(cur);
                const tappable = !conf && canPlan && (!cur || mayMove);
                const hl = (!!r && !r.teacher_id && !cur) || key(c.name) === key(initialCentre ?? "");
                return (
                  <div key={c.id} data-c={c.id} className={`smcr2${hl ? " hl" : ""}${tappable ? " tap" : ""}`} role={tappable ? "button" : undefined} tabIndex={tappable ? 0 : undefined}
                    onClick={tappable ? () => { setSheet({ c, d }); setSheetQ(""); } : undefined}
                    onKeyDown={tappable ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSheet({ c, d }); setSheetQ(""); } } : undefined}>
                    <div className="smt3"><b>{c.name}</b>
                      {r && <span className="sub">{conf || cur ? "Request raised" : "No ishanga on request"} · <Link href={`/scheduling/${r.id}`} className="smol" onClick={(e) => e.stopPropagation()}>Open request ↗</Link></span>}
                    </div>
                    {conf ? <span className="smsl ok" title={conf.name}>{sn.get(conf.id) ?? conf.name}<Ic n="check" /></span>
                      : cur ? <span className="smsl pl" title={cur.name}>{sn.get(cur.id) ?? cur.name}</span>
                      : canPlan ? <span className="smsl em">+ Add</span>
                      : <span className="sub">No one planned</span>}
                  </div>
                );
              })}
              {!list.length && <div className="sub" style={{ padding: "12px 4px" }}>No centres match.</div>}
            </>
          )}
        </div>
        {sheet && sheet.d === d && (() => {
          const c = sheet.c;
          const { cur } = stateOf(c, d);
          const hit = free.filter((t) => key(t.name).includes(key(sheetQ)));
          return (
            <div className="sms" role="dialog" aria-label={`Ishanga for ${c.name}`}>
              <div className="smsb" onClick={() => setSheet(null)} />
              <div className="smsp">
                <div className="smsh"><b>{c.name} · {day(d)} {MON[+d.split("-")[1] - 1]}</b><button type="button" className="smx" aria-label="Close" onClick={() => setSheet(null)}>&times;</button></div>
                {cur && <div className="sub">{cur.name} is planned here. Pick someone else to change, or free them below.</div>}
                <input className="smin" value={sheetQ} onChange={(e) => setSheetQ(e.target.value)} placeholder="Search name" aria-label="Search name" />
                <div className="sub">Free on this Sunday · {hit.length}</div>
                <div className="smlist">
                  {hit.map((t) => <button key={t.id} type="button" className="smpr" disabled={busy} onClick={async () => { await placeAt(t.id, null, c, d); setSheet(null); }}><span className="sdia">{ini(t.name)}</span>{t.name}</button>)}
                  {!hit.length && <div className="sub">{sheetQ ? "No free ishanga matches." : "Every ishanga you can plan is placed."}</div>}
                </div>
                {cur && okFor(cur) && canPlan && <button type="button" className="smdg" disabled={busy} onClick={async () => { await unplace(c, d); setSheet(null); }}>Free {cur.name} from this centre</button>}
                {canSlots && !reqAt(c, d) && <button type="button" className="smdg" disabled={busy} onClick={async () => { setSheet(null); await removeOne(c, d); }}>Remove this centre from the Sunday</button>}
              </div>
            </div>
          );
        })()}
      </div>
    );
  };

  const phonePick = () => {
    if (!pick) return null;
    const d = pick.d, q = key(pick.q);
    const list = cities.filter((c) => key(c.name).includes(q) && (!selOnly || pick.ids.includes(c.id) || !!reqAt(c, d)));
    const fixedIds = cities.filter((c) => !!reqAt(c, d)).map((c) => c.id);
    return (
      <div className="smo smpk" role="dialog" aria-label="Choose centres">
        <div className="smh"><button type="button" className="smb" aria-label="Back" onClick={() => setPick(null)}><Ic n="chevleft" /></button><b>Centres · {short(d)}</b></div>
        <div className="smbody">
          <div className="smf">
            <input value={pick.q} onChange={(e) => setPick({ ...pick, q: e.target.value })} placeholder="Search centre" aria-label="Search centre" />
            <div className="smfc">
              <button type="button" className={`fch${!selOnly ? " act" : ""}`} onClick={() => setSelOnly(false)}>All {cities.length}</button>
              <button type="button" className={`fch${selOnly ? " act" : ""}`} onClick={() => setSelOnly(true)}>Selected {pick.ids.length}</button>
              <button type="button" className="smcl" onClick={() => setPick({ ...pick, ids: fixedIds })}>Clear</button>
            </div>
          </div>
          {order.filter((g) => list.some((c) => dOf(c) === g)).map((g) => {
            const gl = list.filter((c) => dOf(c) === g).sort((a, b) => a.name.localeCompare(b.name));
            const free2 = gl.filter((c) => !reqAt(c, d));
            const all = free2.length > 0 && free2.every((c) => pick.ids.includes(c.id));
            return (
              <div key={g}>
                <div className="smgh"><b>{g}</b>{free2.length > 0 && <button type="button" className="lk" onClick={() => setPick({ ...pick, ids: all ? pick.ids.filter((id) => !free2.some((c) => c.id === id)) : Array.from(new Set([...pick.ids, ...free2.map((c) => c.id)])) })}>{all ? "Clear" : "Select all"}</button>}</div>
                {gl.map((c) => {
                  const on = pick.ids.includes(c.id), fixed = !!reqAt(c, d);
                  return (
                    <label key={c.id} className="smck">
                      <input type="checkbox" checked={on || fixed} disabled={fixed} onChange={() => setPick({ ...pick, ids: on ? pick.ids.filter((id) => id !== c.id) : [...pick.ids, c.id] })} />
                      <span>{c.name}{fixed && <small>Has a request, stays selected</small>}</span>
                    </label>
                  );
                })}
              </div>
            );
          })}
          {!list.length && <div className="sub" style={{ padding: "12px 4px" }}>No centre matches.</div>}
        </div>
        <div className="smfoot"><button type="button" className="smsave" disabled={busy} onClick={savePick}>Save centres · {pick.ids.length} selected</button></div>
      </div>
    );
  };

  // Opened from a request on a phone: go straight to that Sunday, with the centre highlighted.
  useEffect(() => {
    if (!phone || opened.current || !initialDate || !cities.length) return;
    if (!sun.includes(initialDate)) return;
    opened.current = true;
    setOpenSun(initialDate);
    window.setTimeout(() => document.querySelector(`[data-c="${cityByName.get(key(initialCentre ?? ""))?.id ?? ""}"]`)?.scrollIntoView({ block: "center" }), 200);
  });

  return (
    <div className="sdp">
      {msg && <div className="err" role="alert">{msg}</div>}
      {!slotsOk && <div className="err" role="alert">Marking centres for a Sunday needs the latest database update. Ask the admin to run SQL 97.</div>}
      {phone ? (
        <>
          {phoneMonth()}
          {openSun && phoneSunday(openSun)}
          {pick && phonePick()}
        </>
      ) : (<>
      <div className="sdbarr">
        <div className="sdmn">
          <button className="o" aria-label="Previous month" onClick={() => { setYm(addMonth(ym, -1)); setPick(null); }}><Ic n="chevleft" /></button>
          <b>{title}</b>
          <button className="o" aria-label="Next month" onClick={() => { setYm(addMonth(ym, 1)); setPick(null); }}><Ic n="chevright" /></button>
          {ym !== thisMonth && <button className="o" onClick={() => { setYm(thisMonth); setPick(null); }}>This month</button>}
        </div>
        {!canSlots && <span className="sub">You can see the plans. Only people allowed to plan Satsang ishangas can change them.</span>}
      </div>
      {sun.map(card)}
      </>)}
      <div className={`igtoast${toast ? " on" : ""}`} role="status">{toast}</div>
    </div>
  );
}
