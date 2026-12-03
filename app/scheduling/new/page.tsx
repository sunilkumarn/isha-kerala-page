"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isStaff, type ProgramSetup } from "@/lib/scheduling";
import { useMe } from "../MeContext";

type City = { id: string; name: string; show_on_site?: boolean };
type Venue = { id: string; name: string; city_id: string };

const OTHER = "__other";
const field = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm focus:border-[#1F2A63] focus:outline-none";

export default function NewRequestPage() {
  const me = useMe();
  const router = useRouter();
  const staff = isStaff(me);

  const [cities, setCities] = useState<City[]>([]);
  const [programs, setPrograms] = useState<ProgramSetup[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [cityId, setCityId] = useState("");
  const [program, setProgram] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [language, setLanguage] = useState("");
  const [venueId, setVenueId] = useState("");
  const [venueText, setVenueText] = useState("");
  const [hallBooked, setHallBooked] = useState("");
  const [regExpected, setRegExpected] = useState("");
  const [contact1, setContact1] = useState("");
  const [contact2, setContact2] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    (async () => {
      const [c, p, v] = await Promise.all([
        supabase.from("cities").select("id, name").order("name"),
        supabase.from("program_setup").select("name, active, conducted_by, fee, assignment, centre_requestable, centre_specific, default_city_id, note").eq("active", true).order("name"),
        supabase.from("venues").select("id, name, city_id").order("name"),
      ]);
      const err = c.error ?? p.error ?? v.error;
      if (err) setError(err.message);
      setCities((c.data ?? []) as City[]);
      setPrograms((p.data ?? []) as ProgramSetup[]);
      setVenues((v.data ?? []) as Venue[]);
    })();
  }, []);

  // Coordinators only see their own centres and the programs centres may raise.
  const myCities = useMemo(
    () => (staff ? cities : cities.filter((c) => me?.centre_ids.includes(c.id))),
    [cities, staff, me]
  );
  const myPrograms = useMemo(
    () => programs.filter((p) => staff || p.centre_requestable),
    [programs, staff]
  );
  const cityVenues = venues.filter((v) => v.city_id === cityId);
  const chosen = programs.find((p) => p.name === program);

  // State-level programs with a fixed host (Ananda Alai Meet -> Coimbatore) pre-fill the host centre.
  useEffect(() => {
    if (chosen?.default_city_id) setCityId(chosen.default_city_id);
  }, [chosen]);
  useEffect(() => {
    if (!cityId && myCities.length === 1) setCityId(myCities[0].id);
  }, [myCities, cityId]);
  useEffect(() => setVenueId(""), [cityId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!cityId || !program) return setError("Choose a centre and a program.");
    if (!start) return setError("Choose a start date.");
    if (end && end < start) return setError("The end date is before the start date.");
    setSaving(true);
    const { data, error } = await supabase
      .from("requests")
      .insert({
        city_id: cityId,
        program_name: program,
        status: "Submitted",
        start_date: start,
        end_date: end || start,
        language: language || null,
        venue_id: venueId && venueId !== OTHER ? venueId : null,
        created_by: me?.email,
        details: {
          venueText: venueId === OTHER ? venueText.trim() : "",
          hallBooked, regExpected, contact1, contact2, note: note.trim(),
          origin: staff ? "Scheduler" : "Centre",
        },
      })
      .select("id")
      .single();
    if (error) {
      setSaving(false);
      return setError(error.message.includes("row-level security") ? "You can't raise this request (check the centre and program)." : error.message);
    }
    await supabase.from("request_history").insert({ request_id: data.id, by_email: me?.email, action: "Created" });
    router.push(`/scheduling/${data.id}`);
  };

  const label = "mb-1 block text-sm font-medium text-gray-700";
  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl space-y-5 rounded-2xl border border-[#E2DED3] bg-white p-6">
      <h1 className="text-xl font-semibold text-[#1F2A63]">New request</h1>
      {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}

      <div>
        <label className={label}>Program</label>
        <select className={field} value={program} onChange={(e) => setProgram(e.target.value)} required>
          <option value="">Select a program</option>
          {myPrograms.map((p) => <option key={p.name}>{p.name}</option>)}
        </select>
        {chosen?.note && <p className="mt-1 text-xs text-gray-500">{chosen.note}</p>}
      </div>

      <div>
        <label className={label}>{chosen && !chosen.centre_specific ? "Host centre" : "Centre"}</label>
        <select className={field} value={cityId} onChange={(e) => setCityId(e.target.value)} required>
          <option value="">Select a centre</option>
          {(chosen?.default_city_id && !staff ? cities : myCities).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {!staff && myCities.length === 0 && <p className="mt-1 text-xs text-rose-600">No centre is linked to your login yet.</p>}
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div><label className={label}>Start date</label><input type="date" className={field} value={start} onChange={(e) => setStart(e.target.value)} required /></div>
        <div><label className={label}>End date</label><input type="date" className={field} value={end} min={start} onChange={(e) => setEnd(e.target.value)} /></div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className={label}>Language</label>
          <select className={field} value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="">—</option><option>Malayalam</option><option>English</option>
          </select>
        </div>
        <div>
          <label className={label}>Expected registrations</label>
          <input inputMode="numeric" className={field} value={regExpected} onChange={(e) => setRegExpected(e.target.value)} />
        </div>
      </div>

      <div>
        <label className={label}>Venue</label>
        <select className={field} value={venueId} onChange={(e) => setVenueId(e.target.value)} disabled={!cityId}>
          <option value="">{cityId ? "Not decided yet" : "Choose a centre first"}</option>
          {cityVenues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          {cityId && <option value={OTHER}>Other / new venue…</option>}
        </select>
        {venueId === OTHER && (
          <input className={`${field} mt-2`} placeholder="Venue name and address" value={venueText} onChange={(e) => setVenueText(e.target.value)} />
        )}
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className={label}>Hall booked?</label>
          <select className={field} value={hallBooked} onChange={(e) => setHallBooked(e.target.value)}>
            <option value="">—</option><option>Yes</option><option>No</option>
          </select>
        </div>
        <div><label className={label}>Contact phone</label><input inputMode="tel" className={field} value={contact1} onChange={(e) => setContact1(e.target.value)} /></div>
      </div>
      <div><label className={label}>Second contact phone (optional)</label><input inputMode="tel" className={field} value={contact2} onChange={(e) => setContact2(e.target.value)} /></div>
      <div><label className={label}>Note (optional)</label><textarea className={field} rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></div>

      <button disabled={saving} className="rounded-lg bg-[#1F2A63] px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
        {saving ? "Submitting…" : "Submit request"}
      </button>
    </form>
  );
}
