"use client";

import { useParams, useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isStaff, type RequestRow } from "@/lib/scheduling";
import { useMe } from "../../MeContext";
import { Ic } from "../../Icons";
import { baseName } from "../../RequestPanel";

type Venue = { id: string; name: string };
type Edit = { at: string; by: string; note: string; ch: [string, string, string][] };
type Vals = { venueText: string; hall: boolean; rent: string; reg: string; venueId: string; pin: string; map: string; start: string; end: string; batches: string[] };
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
  const [v, setV] = useState<Vals | null>(null);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.from("requests").select("*, cities(name), venues(name)").eq("id", id).maybeSingle();
      if (error) return setErr(error.message);
      if (!data) return;
      const row = data as unknown as RequestRow & { venues?: { name: string } | null };
      const d = (row.details ?? {}) as Record<string, unknown>;
      setR(row);
      setV({
        hall: d.hallBooked === "Yes", rent: s(d.hallRent), reg: s(d.regExpected), venueId: row.venue_id ?? (d.venueText ? "other" : ""), venueText: s(d.venueText), pin: s(d.pincode), map: s(d.map),
        start: row.start_date ?? "", end: row.end_date ?? row.start_date ?? "", batches: Array.isArray(d.batches) ? (d.batches as string[]) : [],
      });
      const vn = await supabase.from("venues").select("id, name").eq("city_id", row.city_id).order("name");
      setVenues((vn.data ?? []) as Venue[]);
    })();
  }, [id]);

  const d = (r?.details ?? {}) as Record<string, unknown>;
  const sent = (d.sent ?? {}) as Record<string, string>;
  const edits = (Array.isArray(d.edits) ? d.edits : []) as Edit[];
  const ro = !r || r.status !== "Submitted";
  const days = r?.start_date && r?.end_date ? Math.round((Date.parse(r.end_date) - Date.parse(r.start_date)) / 864e5) + 1 : 1;
  const showBatches = (d.batches !== undefined || (baseName(r?.program_name ?? "") === "Inner Engineering" && days >= 7));
  const venueName = (vid: string) => venues.find((x) => x.id === vid)?.name ?? "";
  const venueNow0 = r?.venues?.name ?? s(d.venueText);

  // What the centre sent: the snapshot kept at the first edit, otherwise what is saved now.
  const was = useMemo(() => {
    if (!r) return null;
    return {
      hall: sent.hall ?? (d.hallBooked === "Yes" ? "Yes" : "No"), rent: sent.rent ?? s(d.hallRent), reg: sent.reg ?? s(d.regExpected),
      venue: sent.venue ?? venueNow0, pin: sent.pin ?? s(d.pincode), map: sent.map ?? s(d.map),
      start: sent.start ?? s(r.start_date), end: sent.end ?? s(r.end_date ?? r.start_date), batches: sent.batches ?? (Array.isArray(d.batches) ? (d.batches as string[]).join(" / ") : ""),
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r, venues]);

  const calc = useMemo(() => {
    const ch: [string, string, string][] = [], bad: string[] = [];
    if (!r || !v) return { ch, bad };
    const num = (x: string, what: string) => { if (x.trim() === "") return; if (!/^[0-9]{1,7}$/.test(x.trim())) bad.push(what); };
    if (v.hall !== (d.hallBooked === "Yes")) ch.push(["Hall booked", d.hallBooked === "Yes" ? "Yes" : "No", v.hall ? "Yes" : "No"]);
    num(v.rent, "hall rent");
    if (v.rent.trim() !== s(d.hallRent).trim()) ch.push(["Hall rent", inr(s(d.hallRent)) || "not set", inr(v.rent.trim()) || "not set"]);
    num(v.reg, "expected registrations");
    if (v.reg.trim() !== s(d.regExpected).trim()) ch.push(["Expected registrations", s(d.regExpected) || "not set", v.reg.trim() || "not set"]);
    const vNow = v.venueId === "other" ? v.venueText.trim() : venueName(v.venueId);
    if (v.venueId === "other" && !v.venueText.trim()) bad.push("venue address");
    else if ((v.venueId === "other" ? "" : v.venueId) !== (r.venue_id ?? "") || (v.venueId === "other" && v.venueText.trim() !== s(d.venueText).trim())) ch.push(["Venue", venueNow0 || "not set", vNow || "not set"]);
    if (v.pin.trim() && !/^[0-9]{6}$/.test(v.pin.trim())) bad.push("pincode (6 digits)");
    else if (v.pin.trim() !== s(d.pincode).trim()) ch.push(["Pincode", s(d.pincode) || "not set", v.pin.trim() || "not set"]);
    if (v.map.trim() && !/^https?:\/\/\S+$/.test(v.map.trim())) bad.push("map link (starts with http:// or https://)");
    else if (v.map.trim() !== s(d.map).trim()) ch.push(["Google Map link", s(d.map) || "not set", v.map.trim() || "not set"]);
    if (showBatches) {
      const cur = Array.isArray(d.batches) ? (d.batches as string[]) : [];
      if (!v.batches.length) bad.push("session batches (pick at least one)");
      else if (v.batches.join("|") !== cur.join("|")) ch.push(["Session batches", cur.join(" / ") || "not set", v.batches.join(" / ")]);
    }
    if (!v.start) bad.push("start date");
    else if (v.end && v.end < v.start) bad.push("end date (before the start)");
    else {
      if (v.start !== (r.start_date ?? "")) ch.push([days > 1 ? "Start date" : "Date", dmy(r.start_date ?? ""), dmy(v.start)]);
      if (v.end && v.end !== (r.end_date ?? r.start_date ?? "")) ch.push(["End date", dmy(r.end_date ?? r.start_date ?? ""), dmy(v.end)]);
    }
    return { ch, bad };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v, r, venues]);

  if (!isStaff(me)) return <p className="sub">Only the scheduling team can edit a request.</p>;
  if (!r || !v || !was) return err ? <div className="err" role="alert">{err}</div> : <p className="sub">Loading…</p>;

  const back = () => router.push(`/scheduling?open=${id}`);
  const set = (p: Partial<Vals>) => setV({ ...v, ...p });
  const canSave = !ro && calc.ch.length > 0 && calc.bad.length === 0 && note.trim().length > 0 && !busy;

  const save = async () => {
    if (!canSave) return;
    setBusy(true); setErr(null);
    const nextSent = { ...was, batches: was.batches };
    const details: Record<string, unknown> = {
      ...d, venueText: v.venueId === "other" ? v.venueText.trim() : "", hallBooked: v.hall ? "Yes" : "No", hallRent: v.rent.trim(), regExpected: v.reg.trim(), pincode: v.pin.trim(), map: v.map.trim(),
      ...(showBatches ? { batches: v.batches } : {}),
      sent: nextSent,
      edits: [...edits, { at: new Date().toISOString(), by: me?.email ?? "", note: note.trim(), ch: calc.ch }],
    };
    const patch = { start_date: v.start, end_date: v.end || v.start, venue_id: v.venueId && v.venueId !== "other" ? v.venueId : null, details, updated_at: new Date().toISOString() };
    const { error } = await supabase.from("requests").update(patch).eq("id", id);
    if (error) { setErr(error.message); setBusy(false); return; }
    await supabase.from("request_history").insert({ request_id: id, by_email: me?.email, action: `Edited: ${note.trim()}`, changes: { changes: calc.ch } });
    setBusy(false);
    back();
  };

  type Row = { g: string; label: string; sent: string; cell: React.ReactNode; now: string };
  const rows: Row[] = [
    { g: "Hall and fees", label: "Hall booked", sent: was.hall, now: v.hall ? "Yes" : "No",
      cell: <label className="edck"><input type="checkbox" checked={v.hall} onChange={(e) => set({ hall: e.target.checked })} /><span>Hall is booked</span></label> },
    { g: "Hall and fees", label: "Hall rent", sent: inr(was.rent) || "not set", now: inr(v.rent) || "not set",
      cell: <input inputMode="numeric" value={v.rent} onChange={(e) => set({ rent: e.target.value })} aria-label="Hall rent" /> },
    { g: "Hall and fees", label: "Expected registrations", sent: was.reg || "not set", now: v.reg || "not set",
      cell: <input inputMode="numeric" value={v.reg} onChange={(e) => set({ reg: e.target.value })} aria-label="Expected registrations" /> },
    { g: "Venue", label: "Venue address", sent: was.venue || "not set", now: (v.venueId === "other" ? v.venueText : venueName(v.venueId)) || venueNow0 || "not set",
      cell: (
        <>
          <select value={v.venueId} onChange={(e) => set({ venueId: e.target.value })} aria-label="Venue">
            <option value="">Not decided yet</option>
            {venues.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            <option value="other">Other (type the address)</option>
          </select>
          {v.venueId === "other" && <input className="tx" style={{ marginTop: 6 }} value={v.venueText} onChange={(e) => set({ venueText: e.target.value })} aria-label="Venue address" placeholder="Venue name and address" />}
        </>
      ) },
    { g: "Venue", label: "Pincode", sent: was.pin || "not set", now: v.pin || "not set",
      cell: <input className="tx" inputMode="numeric" value={v.pin} onChange={(e) => set({ pin: e.target.value })} aria-label="Pincode" /> },
    { g: "Venue", label: "Google Map link", sent: was.map || "not set", now: v.map || "not set",
      cell: <input className="tx" value={v.map} onChange={(e) => set({ map: e.target.value })} aria-label="Google Map link" /> },
    { g: "Dates and sessions", label: days > 1 ? "Dates" : "Date", sent: was.start === was.end || !was.end ? dmy(was.start) : `${dmy(was.start)} to ${dmy(was.end)}`,
      now: v.start === v.end || !v.end ? dmy(v.start) : `${dmy(v.start)} to ${dmy(v.end)}`,
      cell: (
        <span className="edrg">
          <input type="date" className="tx" value={v.start} onChange={(e) => set({ start: e.target.value, end: v.end && v.end >= e.target.value && days > 1 ? v.end : e.target.value })} aria-label="Start date" />
          {days > 1 && <input type="date" className="tx" value={v.end} min={v.start} onChange={(e) => set({ end: e.target.value })} aria-label="End date" />}
        </span>
      ) },
    ...(showBatches ? [{ g: "Dates and sessions", label: "Session batches", sent: was.batches || "not set", now: v.batches.join(" / ") || "not set",
      cell: (
        <span className="edbt">
          {BATCHES.map((b) => (
            <label key={b} className="edck"><input type="checkbox" checked={v.batches.includes(b)} onChange={(e) => set({ batches: BATCHES.filter((x) => (x === b ? e.target.checked : v.batches.includes(x))) })} /><span>{b}</span></label>
          ))}
        </span>
      ) }] : []),
  ];

  let last = "";
  return (
    <div className="edp" style={{ margin: "0 auto", boxShadow: "none", border: "1px solid var(--line)" }}>
      <div className="edph">
        <div>
          <div className="edpt">{ro ? "Request changes" : "Edit request"}</div>
          <div className="sub">{r.cities?.name} · {baseName(r.program_name)} · {dmy(r.start_date ?? "")}</div>
        </div>
        <button className="edx" onClick={back} aria-label="Close"><Ic n="x" /></button>
      </div>
      {ro && <div className="sub">This request is already {r.status === "Awaiting Web Update" ? "confirmed" : r.status.toLowerCase()}, so its details are read only.</div>}

      <div className="edtab">
        <div className="edh"><span>Field</span><span>As sent by the centre</span><span>{ro ? "Now" : "Update to"}</span></div>
        {rows.map((row) => {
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
              <div className="edhh">{new Date(x.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} · {x.by}</div>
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
  );
}
