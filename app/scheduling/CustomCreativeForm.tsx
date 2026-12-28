"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { formatDateRange, isCentreOnly, isHathaOnly, isHathaProgram, isStaff } from "@/lib/scheduling";
import { useMe } from "./MeContext";
import { useCentreChoice } from "./CentreChoice";
import { CityOptions, useDistricts } from "./CityOptions";

type Prog = { name: string; custom_items: string[]; languages?: Record<string, string[]> | null };
type Req = { id: string; program_name: string; city_id: string; start_date: string | null; end_date: string | null; language: string | null; status: string; cities: { name: string } | null };
type City = { id: string; name: string };

const digits = (v: string) => v.replace(/\D/g, "").slice(-10);

/** A custom creative request (banner, standee, leaflet) goes straight to the creative team. It is not a program and never reaches the scheduler.
 *  open = the public link: no login, the person types their own name and number, the data comes through open_form_data. */
export default function CustomCreativeForm({ open = false }: { open?: boolean }) {
  const me = useMe();
  const staff = isStaff(me);
  const hathaOnly = !open && isHathaOnly(me);   // Hatha Scheduling alone: Hatha programs only
  // A centre coordinator's custom creative is for the centre chosen in the menu bar: its requests only, read by centre, and no Centre choice.
  const cco = isCentreOnly(me) && !open;
  const { sel: pickedCentre } = useCentreChoice();   // the centre is the one in the menu bar, not named again here
  const [progs, setProgs] = useState<Prog[]>([]);
  const [items, setItems] = useState<string[]>([]);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [forId, setForId] = useState("");
  const [program, setProgram] = useState("");
  const [cityId, setCityId] = useState("");
  const [place, setPlace] = useState("");
  const [pdate, setPdate] = useState("");
  const [towns, setTowns] = useState<{ city_id: string; name: string }[]>([]);
  const districts = useDistricts();
  const [pick, setPick] = useState<string[]>([]);
  const [language, setLanguage] = useState("");
  const [note, setNote] = useState("");
  const [same, setSame] = useState(true);
  const [cn, setCn] = useState("");
  const [cp, setCp] = useState("");
  const [name, setName] = useState("");      // public link only: the person types their own name and number
  const [phone, setPhone] = useState("");
  const [trap, setTrap] = useState("");      // hidden trap field
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    supabase.from("centre_towns").select("city_id, name").order("sort").limit(5000).then(({ data }) => setTowns((data ?? []) as { city_id: string; name: string }[]));
  }, []);
  useEffect(() => {
    (async () => {
      if (open) {
        const { data, error } = await supabase.rpc("open_form_data");
        if (error || !data) { setMsg("The form could not load. Please try again in a little while."); setReady(true); return; }
        const o = data as { cities: City[]; custom_programs?: Prog[]; custom_items?: string[] };
        setCities((o.cities ?? []).filter((c) => c.name !== "All Kerala")); setProgs(o.custom_programs ?? []); setItems(o.custom_items ?? []);
        setReady(true);
        return;
      }
      const [p, i, c] = await Promise.all([
        supabase.from("program_setup").select("name, custom_items, custom_languages, capabilities").eq("custom_creatives", true),
        supabase.from("custom_creative_items").select("name").eq("active", true).order("sort_order"),
        supabase.from("cities").select("id, name").order("name"),
      ]);
      const err = p.error ?? i.error ?? c.error;
      if (err) setMsg(err.message);
      setProgs(((p.data ?? []) as { name: string; custom_items: string[]; custom_languages: Record<string, string[]> | null; capabilities: string[] | null }[]).filter((x, _, all) => !hathaOnly || isHathaProgram(x.name, all)).map((x) => ({ name: x.name, custom_items: x.custom_items, languages: x.custom_languages })));
      setItems(((i.data ?? []) as { name: string }[]).map((x) => x.name));
      setCities(((c.data ?? []) as City[]).filter((x) => x.name !== "All Kerala"));
      setReady(true);
    })();
  }, [open, hathaOnly]);
  // The requests a custom creative can be for: one read, by the chosen centre for a centre coordinator.
  const reqCentre = cco ? pickedCentre : "";
  useEffect(() => {
    if (open || (cco && !reqCentre)) return;
    let live = true;
    let q = supabase.from("requests").select("id, program_name, city_id, start_date, end_date, language, status, cities(name)").in("status", ["Submitted", "Awaiting Web Update", "Web updated"]);
    if (reqCentre) q = q.eq("city_id", reqCentre);
    void q.order("start_date", { ascending: true }).limit(1500).then((r) => {
      if (!live) return;
      if (r.error) setMsg(r.error.message);
      setReqs((r.data ?? []) as unknown as Req[]);
    });
    if (reqCentre) { setCityId(reqCentre); setPlace(""); setForId((f) => (f && !reqs.some((x) => x.id === f && x.city_id === reqCentre) ? "" : f)); }
    return () => { live = false; };
  }, [open, cco, reqCentre]); // eslint-disable-line react-hooks/exhaustive-deps

  const allowedNames = useMemo(() => new Set(progs.map((x) => x.name)), [progs]);
  const today = new Date().toISOString().slice(0, 10);
  const options = useMemo(
    () => reqs.filter((x) => allowedNames.has(x.program_name) && (staff || cco || !!me?.centre_ids.includes(x.city_id)) && (x.end_date ?? x.start_date ?? today) >= today),
    [reqs, allowedNames, me, staff, cco] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const chosenReq = reqs.find((x) => x.id === forId) ?? null;
  const progName = chosenReq?.program_name ?? program;
  const chosenProg = progs.find((x) => x.name === progName) ?? null;
  const offered = useMemo(() => items.filter((n) => (chosenProg?.custom_items ?? []).includes(n) && (!language || (chosenProg?.languages?.[n] ?? ["Malayalam", "English"]).includes(language))), [chosenProg, items, language]);
  useEffect(() => { setPick((p) => p.filter((n) => offered.includes(n))); }, [offered]);
  useEffect(() => { if (chosenReq?.language) setLanguage(chosenReq.language); }, [forId]); // eslint-disable-line react-hooks/exhaustive-deps

  const myCities = useMemo(() => (open || staff ? cities : cities.filter((c) => me?.centre_ids.includes(c.id))), [cities, staff, me, open]);
  useEffect(() => { if (!cco && !cityId && myCities.length === 1) setCityId(myCities[0].id); }, [myCities, cityId, cco]);

  const sender = open ? name.trim() : (me?.full_name ?? "").trim();
  const senderPhone = open ? digits(phone) : digits(me?.phone ?? "");
  const contactName = same ? sender : cn.trim();
  const contactPhone = same ? senderPhone : digits(cp);

  const send = async () => {
    setMsg(null);
    if (open && !sender) return setMsg("Enter your name.");
    if (open && !/^[6-9][0-9]{9}$/.test(senderPhone)) return setMsg("Enter a 10 digit mobile number.");
    if (!forId && !progName) return setMsg(open ? "Choose the program." : "Choose the request, or the program it is for.");
    if (!forId && !cityId) return setMsg("Choose the centre.");
    if (!forId && !pdate) return setMsg("Enter the program date.");
    if (!forId && pdate < new Date().toISOString().slice(0, 10)) return setMsg("The program date is in the past.");
    if (!language) return setMsg("Choose the language.");
    if (pick.length === 0) return setMsg("Choose what you need.");
    if (!contactName || !/^[6-9][0-9]{9}$/.test(contactPhone)) return setMsg("Add the creative contact's name and a 10 digit mobile number.");
    setBusy(true);
    if (open) {
      const r = await supabase.rpc("submit_open_custom_creative", { p: { program: progName, city_id: cityId, place: place.trim(), programDate: pdate, items: pick, language, note: note.trim(), sender, senderPhone, cn: contactName, cp: contactPhone, website: trap } });
      setBusy(false);
      const res = r.data as { ok: boolean; ref?: string; error?: string } | null;
      if (r.error || !res) return setMsg("Could not send the request. Please try again.");
      if (!res.ok) return setMsg(res.error ?? "Could not send the request.");
      return setDone(res.ref ?? "");
    }
    const { error } = await supabase.rpc("new_custom_creative_request", {
      p_for: forId || null, p_program: forId ? null : progName || null, p_city: forId ? null : cityId || null,
      p_items: pick, p_language: language || null, p_note: note.trim(), p_sender: sender, p_sender_phone: senderPhone, p_cn: contactName, p_cp: contactPhone, p_place: forId ? "" : place.trim(), p_date: forId ? null : pdate || null,
    });
    setBusy(false);
    if (error) return setMsg(error.message);
    setDone("");
  };

  if (done !== null) return (
    <div className="sch-form" style={{ textAlign: "center", padding: "32px 0" }}>
      <h1>Sent to the creative team</h1>
      <p className="sub" style={{ fontSize: 15 }}>The creative team will make {pick.join(", ")}{progName ? ` for ${progName}` : ""} and deliver it to {contactName}.</p>
      {done && <p className="sub">Your reference: <b>{done}</b></p>}
      <div><button type="button" className="o" onClick={() => { setDone(null); setPick([]); setNote(""); setForId(""); setProgram(""); setPdate(""); setTrap(""); }}>Send another</button></div>
    </div>
  );

  return (
    <div className="sch-form">
      <h1>Custom creative request</h1>
      <div className="sub">The creatives for your program (posters, videos and messages) are delivered automatically once your program request is confirmed. Use this only for other requests, such as banners, standees and leaflets.</div>
      {!ready ? <div className="sub">Loading.</div> : progs.length === 0 ? (
        <section className="card"><p className="sub">Custom creatives are not turned on for any program yet.</p></section>
      ) : (
        <>
          {open && (
            <section className="card">
              <h2>Who is asking</h2>
              <div className="f" style={{ marginTop: 8 }}>
                <div><label className="lb">Name <span className="req">*</span></label><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></div>
                <div><label className="lb">Contact number <span className="req">*</span></label><input inputMode="numeric" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
              </div>
              <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={trap} onChange={(e) => setTrap(e.target.value)} style={{ position: "absolute", left: "-9999px", width: 1, height: 1, opacity: 0 }} />
            </section>
          )}
          <section className="card">
            <h2>For which program</h2>
            <div className="stack">
              {!open && (
                <div>
                  <label className="lb">For which request (optional)</label>
                  <select value={forId} onChange={(e) => { setForId(e.target.value); if (e.target.value) setProgram(""); }}>
                    <option value="">Not for a request</option>
                    {options.map((x) => <option key={x.id} value={x.id}>{x.program_name} · {cco ? "" : `${x.cities?.name ?? ""} · `}{formatDateRange(x.start_date, x.end_date)}</option>)}
                  </select>
                  <div className="hint">Only your centre&apos;s requests are listed. The creative team sees its dates, venue and language.</div>
                </div>
              )}
              {!forId && (
                <div>
                  <label className="lb">Program <span className="req">*</span></label>
                  <select value={program} onChange={(e) => setProgram(e.target.value)}>
                    <option value="">Choose the program</option>
                    {progs.map((x) => <option key={x.name}>{x.name}</option>)}
                  </select>
                </div>
              )}
              {!forId && !cco && myCities.length !== 1 && (
                <div>
                  <label className="lb">Centre <span className="req">*</span></label>
                  <select value={cityId} onChange={(e) => { setCityId(e.target.value); setPlace(""); }}>
                    <option value="">Select the centre</option>
                    <CityOptions cities={myCities} districts={districts} />
                  </select>
                </div>
              )}
              {!forId && (
                <div>
                  <label className="lb">Program date <span className="req">*</span></label>
                  <input type="date" value={pdate} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setPdate(e.target.value)} />
                  <div className="hint">The first day of the program. The creative team uses it to match your request with the program request.</div>
                </div>
              )}
              {!forId && (
                <div>
                  <label className="lb">Place (optional)</label>
                  <input list="custom-place-list" value={place} maxLength={80} disabled={!cityId} placeholder={cityId ? "Pick or type a place" : "Choose a centre first"} onChange={(e) => setPlace(e.target.value)} />
                  <datalist id="custom-place-list">{towns.filter((x) => x.city_id === cityId).map((x) => <option key={x.name} value={x.name} />)}</datalist>
                  <div className="hint">Fill this only if you want this place to be shown prominently instead of the centre in creatives.</div>
                </div>
              )}
            </div>
          </section>

          <section className="card">
            <h2>What do you need</h2>
            <div style={{ marginTop: 8 }}>
              <label className="lb">Language <span className="req">*</span></label>
              <select value={language} onChange={(e) => setLanguage(e.target.value)}><option value="">Choose the language</option><option>Malayalam</option><option>English</option></select>
              <div className="hint">Some items are not made in every language, so the list below follows the language you choose.</div>
            </div>
            {!language ? <div className="sub" style={{ marginTop: 8 }}>Choose the language to see what can be requested.</div> : progName ? (
              <div className="sg" style={{ marginTop: 8 }}>
                {offered.map((o) => (
                  <label key={o}>
                    <input type="checkbox" checked={pick.includes(o)} onChange={(e) => setPick(e.target.checked ? [...pick, o] : pick.filter((x) => x !== o))} />
                    <span>{o.replace(/^Print /, "")}</span>
                  </label>
                ))}
                {offered.length === 0 && <div className="sub">No items are available for this program in {language}.</div>}
              </div>
            ) : <div className="sub">Choose the {open ? "program" : "request or program"} first.</div>}
            <div className="hint" style={{ marginTop: 8 }}>Tick one or more.</div>
            <div className="stack" style={{ marginTop: 12 }}>
              <div>
                <label className="lb">Notes</label>
                <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={open ? "Share the details: the program date, venue, wording, contact number, anything the designer should know" : "Share the details: wording, venue, contact number, anything the designer should know"} />
              </div>
            </div>
          </section>

          <section className="card">
            <h2>Creative delivery</h2>
            <div className="sub">The creative team delivers the files to this person.</div>
            <label style={{ display: "flex", gap: 8, alignItems: "center", margin: "8px 0" }}>
              <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} /> Creative contact is {open ? "the same person" : `me (${sender || "your name"}${senderPhone ? `, ${senderPhone}` : ""})`}
            </label>
            {!same && (
              <div className="f">
                <div><label className="lb">Contact name</label><input value={cn} maxLength={80} onChange={(e) => setCn(e.target.value)} /></div>
                <div><label className="lb">Contact phone</label><input inputMode="numeric" value={cp} maxLength={10} onChange={(e) => setCp(e.target.value)} /></div>
              </div>
            )}
          </section>

          {msg && <div className="why" role="alert"><div>{msg}</div></div>}
          <div className="acts"><button disabled={busy} onClick={send}>{busy ? "Sending" : "Send to creative team"}</button></div>
        </>
      )}
    </div>
  );
}
