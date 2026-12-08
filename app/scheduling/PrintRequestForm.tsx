"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { formatDateRange, isStaff } from "@/lib/scheduling";
import { useMe } from "./MeContext";

type Prog = { name: string; print_creatives: boolean; print_items: string[] };
type Item = { name: string; sort_order: number };
type Req = { id: string; program_name: string; city_id: string; start_date: string | null; end_date: string | null; language: string | null; status: string; cities: { name: string } | null };
type City = { id: string; name: string };

const digits = (v: string) => v.replace(/\D/g, "").slice(-10);

/** A print request (banner, standee, leaflet) goes straight to the creative team. It is not a program and never reaches the scheduler. */
export default function PrintRequestForm({ onBack }: { onBack?: () => void }) {
  const me = useMe();
  const staff = isStaff(me);
  const [progs, setProgs] = useState<Prog[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [forId, setForId] = useState("");
  const [program, setProgram] = useState("");
  const [cityId, setCityId] = useState("");
  const [pick, setPick] = useState<string[]>([]);
  const [language, setLanguage] = useState("");
  const [note, setNote] = useState("");
  const [same, setSame] = useState(true);
  const [cn, setCn] = useState("");
  const [cp, setCp] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      const [p, i, c, r] = await Promise.all([
        supabase.from("program_setup").select("name, print_creatives, print_items").eq("print_creatives", true),
        supabase.from("print_items").select("name, sort_order").eq("active", true).order("sort_order"),
        supabase.from("cities").select("id, name").order("name"),
        supabase.from("requests").select("id, program_name, city_id, start_date, end_date, language, status, details, cities(name)").in("status", ["Submitted", "Awaiting Web Update", "Web updated"]).order("start_date", { ascending: true }).limit(1500),
      ]);
      const err = p.error ?? i.error ?? c.error ?? r.error;
      if (err) setMsg(err.message);
      setProgs((p.data ?? []) as Prog[]);
      setItems((i.data ?? []) as Item[]);
      setCities((c.data ?? []) as City[]);
      setReqs((r.data ?? []) as unknown as Req[]);
      setReady(true);
    })();
  }, []);

  const allowedNames = useMemo(() => new Set(progs.map((x) => x.name)), [progs]);
  const today = new Date().toISOString().slice(0, 10);
  const myCentre = (cid: string) => staff || !!me?.centre_ids.includes(cid);
  const options = useMemo(
    () => reqs.filter((x) => allowedNames.has(x.program_name) && myCentre(cid(x)) && (x.end_date ?? x.start_date ?? today) >= today),
    [reqs, allowedNames, me] // eslint-disable-line react-hooks/exhaustive-deps
  );
  function cid(x: Req) { return x.city_id; }
  const chosenReq = reqs.find((x) => x.id === forId) ?? null;
  const progName = chosenReq?.program_name ?? program;
  const chosenProg = progs.find((x) => x.name === progName) ?? null;
  const offered = useMemo(() => {
    const names = chosenProg?.print_items ?? [];
    return items.filter((x) => names.includes(x.name));
  }, [chosenProg, items]);
  useEffect(() => { setPick((p) => p.filter((n) => offered.some((o) => o.name === n))); }, [offered]);
  useEffect(() => { if (chosenReq?.language) setLanguage(chosenReq.language); }, [forId]); // eslint-disable-line react-hooks/exhaustive-deps

  const myCities = useMemo(() => (staff ? cities : cities.filter((c) => me?.centre_ids.includes(c.id))), [cities, staff, me]);
  useEffect(() => { if (!cityId && myCities.length === 1) setCityId(myCities[0].id); }, [myCities, cityId]);

  const sender = (me?.full_name ?? "").trim();
  const senderPhone = digits(me?.phone ?? "");
  const contactName = same ? sender : cn.trim();
  const contactPhone = same ? senderPhone : digits(cp);

  const send = async () => {
    setMsg(null);
    if (!forId && !progName) return setMsg("Choose the request, or the program it is for.");
    if (!forId && !cityId) return setMsg("Choose the centre.");
    if (pick.length === 0) return setMsg("Choose what you need printed.");
    if (!contactName || !/^[6-9][0-9]{9}$/.test(contactPhone)) return setMsg("Add the creative contact's name and a 10 digit mobile number.");
    setBusy(true);
    const { error } = await supabase.rpc("new_print_request", {
      p_for: forId || null, p_program: forId ? null : progName || null, p_city: forId ? null : cityId || null,
      p_items: pick, p_language: language || null, p_note: note.trim(), p_sender: sender, p_sender_phone: senderPhone, p_cn: contactName, p_cp: contactPhone
    });
    setBusy(false);
    if (error) return setMsg(error.message);
    setDone(true);
  };

  if (done) return (
    <div className="sch-form" style={{ textAlign: "center", padding: "32px 0" }}>
      <h1>Sent to the creative team</h1>
      <p className="sub" style={{ fontSize: 15 }}>The creative team will make {pick.join(", ")}{progName ? ` for ${progName}` : ""} and deliver it to {contactName}.</p>
      <div><button type="button" className="o" onClick={() => { setDone(false); setPick([]); setNote(""); setForId(""); setProgram(""); }}>Send another</button></div>
    </div>
  );

  return (
    <div className="sch-form">
      <h1>Creative request</h1>
      <div className="sub">Banner, standee or leaflet for a program. It goes to the creative team only. For any other creative, the regular creative workflow applies.</div>
      {onBack && <div><button className="o sm" onClick={onBack}>Back</button></div>}
      {!ready ? <div className="sub">Loading.</div> : progs.length === 0 ? (
        <section className="card"><p className="sub">Print creatives are not turned on for any program yet.</p></section>
      ) : (
        <>
          <section className="card">
            <h2>For which program</h2>
            <div className="stack">
              <div>
                <label className="lb">For which request (optional)</label>
                <select value={forId} onChange={(e) => { setForId(e.target.value); if (e.target.value) setProgram(""); }}>
                  <option value="">Not for a request</option>
                  {options.map((x) => <option key={x.id} value={x.id}>{x.program_name} · {x.cities?.name ?? ""} · {formatDateRange(x.start_date, x.end_date)}</option>)}
                </select>
                <div className="hint">Only your centre's requests are listed. The creative team sees its dates, venue and language.</div>
              </div>
              {!forId && (
                <div>
                  <label className="lb">Program <span className="req">*</span></label>
                  <select value={program} onChange={(e) => setProgram(e.target.value)}>
                    <option value="">Choose the program</option>
                    {progs.map((x) => <option key={x.name}>{x.name}</option>)}
                  </select>
                </div>
              )}
              {!forId && myCities.length !== 1 && (
                <div>
                  <label className="lb">Centre <span className="req">*</span></label>
                  <select value={cityId} onChange={(e) => setCityId(e.target.value)}>
                    <option value="">Select the centre</option>
                    {myCities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              )}
            </div>
          </section>

          <section className="card">
            <h2>What do you need printed</h2>
            {progName ? (
              <div className="sg" style={{ marginTop: 8 }}>
                {offered.map((o) => (
                  <label key={o.name}>
                    <input type="checkbox" checked={pick.includes(o.name)} onChange={(e) => setPick(e.target.checked ? [...pick, o.name] : pick.filter((x) => x !== o.name))} />
                    <span>{o.name.replace(/^Print /, "")}</span>
                  </label>
                ))}
                {offered.length === 0 && <div className="sub">No print items are set for this program.</div>}
              </div>
            ) : <div className="sub">Choose the request or program first.</div>}
            <div className="hint" style={{ marginTop: 8 }}>Tick one or more.</div>
            <div className="stack" style={{ marginTop: 12 }}>
              <div>
                <label className="lb">Language</label>
                <select value={language} onChange={(e) => setLanguage(e.target.value)}><option value="">Not needed</option><option>Malayalam</option><option>English</option></select>
              </div>
              <div>
                <label className="lb">Notes</label>
                <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Share the details: wording, venue, contact number, anything the designer should know" />
              </div>
            </div>
          </section>

          <section className="card">
            <h2>Creative delivery</h2>
            <div className="sub">The creative team delivers the files to this person.</div>
            <label style={{ display: "flex", gap: 8, alignItems: "center", margin: "8px 0" }}>
              <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} /> Creative contact is me ({sender || "your name"}{senderPhone ? `, ${senderPhone}` : ""})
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
