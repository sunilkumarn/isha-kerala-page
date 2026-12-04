"use client";

import "../scheduling/sheets.css";
import "../scheduling/scheduling.css";
import { useEffect, useMemo, useState } from "react";
import { Hanken_Grotesk } from "next/font/google";
import { supabase } from "@/lib/supabase";

const hanken = Hanken_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-hanken", display: "swap" });

type Centre = { id: string; name: string };
type Prog = { name: string; fee: string | null };

// Same rules as the scheduler's form: these programs have no language, these need one.
const NOLANG = ["Ananda Alai Meet", "Volunteers Meet", "Practice Correction Session"];
const LANG_REQ = ["Inner Engineering", "Monthly Satsang", "Isha Sangamam", "Samyama Satsang", "Bhairavi Sadhana", "Shivanga Sadhana", "Free Inner Engineering Intro"];
const today = () => new Date().toISOString().slice(0, 10);

export default function OpenRequest() {
  const [centres, setCentres] = useState<Centre[]>([]);
  const [progs, setProgs] = useState<Prog[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [f, setF] = useState({ centre: "", program: "", language: "", start: "", end: "", name: "", phone: "", note: "", website: "" });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [ref, setRef] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.rpc("public_request_options");
      if (error || !data) setLoadErr("The form could not load. Please try again in a little while.");
      else {
        setCentres((data as { centres: Centre[] }).centres ?? []);
        setProgs((data as { programs: Prog[] }).programs ?? []);
      }
      setLoading(false);
    })();
  }, []);

  const needLang = LANG_REQ.includes(f.program);
  const showLang = !!f.program && !NOLANG.includes(f.program);
  const names = useMemo(() => progs.map((p) => p.name), [progs]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!f.centre) return setError("Choose your centre.");
    if (!f.program) return setError("Choose the program.");
    if (needLang && !f.language) return setError("Choose the language.");
    if (!f.start) return setError("Choose the start date.");
    if (f.start < today()) return setError("The start date is in the past.");
    if (f.end && f.end < f.start) return setError("The end date is before the start date.");
    if (!f.name.trim()) return setError("Enter your name.");
    if (f.phone.replace(/\D/g, "").length < 10) return setError("Enter your 10 digit mobile number.");
    setSaving(true);
    const { data, error } = await supabase.rpc("submit_public_request", { p: f });
    setSaving(false);
    const res = data as { ok: boolean; ref?: string; error?: string } | null;
    if (error || !res) return setError("Could not send the request. Please try again.");
    if (!res.ok) return setError(res.error ?? "Could not send the request.");
    setRef(res.ref ?? "");
  };

  return (
    <div className={`sch ${hanken.variable}`}>
      <div className="w" style={{ maxWidth: 640 }}>
        {ref !== null ? (
          <div className="sch-form" style={{ textAlign: "center", padding: "32px 0" }}>
            <h1>Request received</h1>
            <p className="sub" style={{ fontSize: 15 }}>Thank you, {f.name.trim()}. The scheduling team will check it and call you on {f.phone.trim()} if they need anything more.</p>
            {ref && <p className="sub">Your reference: <b>{ref}</b></p>}
            <p className="sub">Nothing is announced until the team confirms it.</p>
            <div><button type="button" className="o" onClick={() => { setRef(null); setF({ centre: "", program: "", language: "", start: "", end: "", name: "", phone: "", note: "", website: "" }); }}>Send another request</button></div>
          </div>
        ) : (
          <form onSubmit={submit} className="sch-form" noValidate>
            <div>
              <h1>Request a program</h1>
              <div className="sub">Tell us what you would like at your centre. The scheduling team checks every request before anything is announced.</div>
            </div>
            {loading ? <p className="sub">Loading…</p> : loadErr ? <div className="why" role="alert">{loadErr}</div> : (<>
              <div>
                <label className="lb" htmlFor="rq-centre">Centre <span className="req">*</span></label>
                <select id="rq-centre" value={f.centre} onChange={(e) => set("centre", e.target.value)}>
                  <option value="">Choose your centre</option>
                  {centres.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="lb" htmlFor="rq-prog">Program <span className="req">*</span></label>
                <select id="rq-prog" value={f.program} onChange={(e) => setF((p) => ({ ...p, program: e.target.value, language: "" }))}>
                  <option value="">Choose the program</option>
                  {names.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              {showLang && (
                <div>
                  <label className="lb">Language{needLang && <span className="req"> *</span>}</label>
                  <div className="sg" role="radiogroup">
                    {["Malayalam", "English"].map((o) => (
                      <label key={o}><input type="radio" name="language" value={o} checked={f.language === o} onChange={() => set("language", o)} /><span>{o}</span></label>
                    ))}
                  </div>
                </div>
              )}
              <div className="f two">
                <div>
                  <label className="lb" htmlFor="rq-start">Start date <span className="req">*</span></label>
                  <input id="rq-start" type="date" min={today()} value={f.start} onChange={(e) => setF((p) => ({ ...p, start: e.target.value, end: p.end && p.end < e.target.value ? "" : p.end }))} />
                </div>
                <div>
                  <label className="lb" htmlFor="rq-end">End date</label>
                  <input id="rq-end" type="date" min={f.start || today()} value={f.end} onChange={(e) => set("end", e.target.value)} />
                  <div className="hint">Leave empty for a one day program.</div>
                </div>
              </div>
              <div className="f two">
                <div>
                  <label className="lb" htmlFor="rq-name">Your name <span className="req">*</span></label>
                  <input id="rq-name" maxLength={80} autoComplete="name" value={f.name} onChange={(e) => set("name", e.target.value)} />
                </div>
                <div>
                  <label className="lb" htmlFor="rq-phone">Your mobile number <span className="req">*</span></label>
                  <input id="rq-phone" type="tel" inputMode="tel" maxLength={16} autoComplete="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} />
                </div>
              </div>
              <div>
                <label className="lb" htmlFor="rq-note">Anything else we should know</label>
                <textarea id="rq-note" rows={3} maxLength={600} value={f.note} onChange={(e) => set("note", e.target.value)} placeholder="Venue, expected number of people, who is organising…" />
              </div>
              {/* Trap field: people never see it. Scripts that fill every field give themselves away. */}
              <div aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1, overflow: "hidden" }}>
                <label>Website<input tabIndex={-1} autoComplete="off" name="website" value={f.website} onChange={(e) => set("website", e.target.value)} /></label>
              </div>
              {error && <div className="why" role="alert" style={{ color: "var(--bad, #b3261e)" }}>{error}</div>}
              <div className="acts"><button type="submit" disabled={saving}>{saving ? "Sending…" : "Send request"}</button></div>
            </>)}
          </form>
        )}
      </div>
    </div>
  );
}
