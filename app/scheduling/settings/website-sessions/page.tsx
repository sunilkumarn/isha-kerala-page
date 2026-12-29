"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { loadOnline } from "@/lib/onlinePrograms";
import { formatDateRange, isStaff } from "@/lib/scheduling";
import { sessionProblem, sessionViewFilter, siteOnline, type OnlineSetup, type SessionForm } from "@/lib/website";
import { CityOptions, useDistricts } from "../../CityOptions";
import { useMe } from "../../MeContext";
import Pager, { usePageSize, useUrlState } from "../../Pager";
import { CardH, SetPage } from "../../SetPage";

type Named = { id: string; name: string };
type Venue = Named & { city_id: string | null; active: boolean | null };
type Program = Named & { parent_id: string | null };
type S = {
  id: string; program_id: string | null; venue_id: string | null; contact_id: string | null; city_id: string | null; start_date: string | null; end_date: string | null;
  start_time: string | null; end_time: string | null; language: string | null; is_published: boolean | null; registrations_allowed: boolean | null;
  registration_link: string | null; open_without_registration: boolean | null;
  programs: { name: string; parent_id: string | null } | null; venues: { name: string; cities: { name: string } | null } | null; cities: { name: string } | null;
};
const COLS = "id, program_id, venue_id, contact_id, city_id, start_date, end_date, start_time, end_time, language, is_published, registrations_allowed, registration_link, open_without_registration, programs(name, parent_id), venues(name, cities(name)), cities(name)";
const EMPTY: SessionForm = { id: null, program: "", city: "", venue: "", contact: "", start: "", end: "", from: "", to: "", language: "", published: false, reg: false, link: "", walkin: false };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const time = (t: string | null) => (t ? new Date(`1970-01-01T${t}`).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : "");

export default function WebsiteSessionsPage() {
  const router = useRouter();
  const staff = isStaff(useMe());
  const districts = useDistricts();
  const [programs, setPrograms] = useState<Program[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [contacts, setContacts] = useState<Named[]>([]);
  const [cities, setCities] = useState<Named[]>([]);
  const [online, setOnline] = useState<OnlineSetup[]>([]);
  const [ready, setReady] = useState(false);
  const [rows, setRows] = useState<S[] | null>(null);
  const [total, setTotal] = useState(0);
  const [requestOf, setRequestOf] = useState<Record<string, string>>({});
  const [u, setU, clearU, filtered] = useUrlState({ view: "", g: "", c: "", p: "0" });
  const [size, setSize] = usePageSize();
  const [form, setForm] = useState<SessionForm | null>(null);
  const [was, setWas] = useState<S | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const past = u.view === "past", page = Number(u.p) || 0;

  useEffect(() => {
    (async () => {
      const [p, v, k, c, on] = await Promise.all([
        supabase.from("programs").select("id, name, parent_id").order("name"),
        supabase.from("venues").select("id, name, city_id, active").order("name").limit(3000),
        supabase.from("contacts").select("id, name").order("name").limit(3000),
        supabase.from("cities").select("id, name").order("name"),
        loadOnline(),
      ]);
      const err = p.error ?? v.error ?? k.error ?? c.error;
      if (err) setMsg(err.message);
      setPrograms((p.data ?? []) as Program[]); setVenues((v.data ?? []) as Venue[]); setContacts((k.data ?? []) as Named[]); setCities((c.data ?? []) as Named[]);
      setOnline(on); setReady(true);
    })();
  }, []);

  const load = useCallback(async () => {
    if (!ready) return;
    let q = supabase.from("sessions").select(COLS, { count: "exact" }).or(sessionViewFilter(past, today()));
    if (u.g) q = q.eq("program_id", u.g);
    if (u.c) {
      const vs = venues.filter((v) => v.city_id === u.c).map((v) => v.id);
      q = q.or(vs.length ? `city_id.eq.${u.c},venue_id.in.(${vs.join(",")})` : `city_id.eq.${u.c}`);
    }
    const r = await q.order("start_date", { ascending: !past }).order("id").range(page * size, page * size + size - 1);
    if (r.error) {
      if (r.error.code === "PGRST103" && page > 0) return setU({ p: "0" });   // a page past the end, for example after a delete
      setRows([]); return setMsg(r.error.message);
    }
    const list = (r.data ?? []) as unknown as S[];
    const m = list.length ? await supabase.from("request_sessions").select("request_id, session_id").in("session_id", list.map((x) => x.id)) : { data: [], error: null };
    if (m.error) setMsg(m.error.message);
    setRequestOf(Object.fromEntries(((m.data ?? []) as { request_id: string; session_id: string }[]).map((x) => [x.session_id, x.request_id])));
    setTotal(r.count ?? 0); setRows(list);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, past, u.g, u.c, page, size, venues]);
  useEffect(() => { load(); }, [load]);

  // A program that only groups others has no sessions of its own.
  const leaf = useMemo(() => { const up = new Set(programs.map((p) => p.parent_id)); return programs.filter((p) => !up.has(p.id)); }, [programs]);
  const choices = form ? venues.filter((v) => (v.active !== false || v.id === form.venue) && (!form.city || v.city_id === form.city)) : [];

  const formOnline = !!form && siteOnline(online, programs.find((p) => p.id === form.program));   // an online program: a centre, and no venue

  const open = (s: S | null) => {
    setMsg(null); setWas(s);
    setForm(s ? {
      id: s.id, program: s.program_id ?? "", city: venues.find((v) => v.id === s.venue_id)?.city_id ?? s.city_id ?? "", venue: s.venue_id ?? "", contact: s.contact_id ?? "",
      start: s.start_date ?? "", end: s.end_date ?? "", from: s.start_time ?? "", to: s.end_time ?? "", language: s.language ?? "", published: !!s.is_published,
      reg: !!s.registrations_allowed, link: s.registration_link ?? "", walkin: !!s.open_without_registration,
    } : EMPTY);
    window.scrollTo(0, 0);
  };
  const set = (x: Partial<SessionForm>) => setForm({ ...form!, ...x });

  const save = async () => {
    if (!form) return;
    const bad = sessionProblem(form, formOnline);
    if (bad) return setMsg(bad);
    const body = {
      program_id: form.program, venue_id: formOnline ? null : form.venue, contact_id: form.contact || null, start_date: form.start, end_date: form.end || null, start_time: form.from || null, end_time: form.to || null,
      language: form.language || null, is_published: form.published, registrations_allowed: form.reg, registration_link: form.reg ? form.link.trim() || null : null, open_without_registration: form.walkin,
      // The website reads the centre from the venue; a session that also carries its own centre follows the venue.
      ...(formOnline ? { city_id: form.city } : was?.city_id ? { city_id: venues.find((v) => v.id === form.venue)?.city_id ?? was.city_id } : {}),
    };
    setBusy(true);
    const r = form.id ? await supabase.from("sessions").update(body).eq("id", form.id).select("id") : await supabase.from("sessions").insert(body).select("id");
    setBusy(false);
    if (r.error) return setMsg(r.error.message);
    if (!(r.data ?? []).length) return setMsg("Nothing was saved. The session may belong to a request, or may have been deleted.");
    setForm(null); setMsg(null); load();
  };

  const remove = async (s: S) => {
    if (!confirm(`Delete this session from the website?\n\n${s.programs?.name ?? "Program"}, ${formatDateRange(s.start_date, s.end_date)}\n\nThis cannot be undone. To only hide it, edit it and untick Publish.`)) return;
    const r = await supabase.from("sessions").delete().eq("id", s.id).select("id");
    if (r.error) return setMsg(r.error.message);
    if (!(r.data ?? []).length) return setMsg("Nothing was deleted. The session may belong to a request.");
    setMsg(null); load();
  };

  return (
    <SetPage title="Website sessions" sub="Every program date on the public website. Dates that came from a request are changed in the request.">
      {form && (
        <div className="card">
          <h2>{form.id ? "Edit session" : "Add session"}</h2>
          {!form.id && <div className="sub">New programs normally come from a request. Add one here only when it has no request.</div>}
          <div className="f" style={{ marginTop: 10 }}>
            <div><label htmlFor="ws_p">Program</label>
              <select id="ws_p" value={form.program} onChange={(e) => set({ program: e.target.value })}>
                <option value="">Choose program</option>{(leaf.some((p) => p.id === form.program) || !form.program ? leaf : programs).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select></div>
            <div><label htmlFor="ws_c">Centre</label>
              <select id="ws_c" value={form.city} onChange={(e) => set({ city: e.target.value, venue: "" })}><option value="">{formOnline ? "Choose centre" : "All centres"}</option><CityOptions cities={cities} districts={districts} /></select></div>
            {!formOnline && <div><label htmlFor="ws_v">Venue</label>
              <select id="ws_v" value={form.venue} onChange={(e) => set({ venue: e.target.value })}><option value="">Choose venue</option>{choices.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></div>}
            <div><label htmlFor="ws_k">Contact (optional)</label>
              <select id="ws_k" value={form.contact} onChange={(e) => set({ contact: e.target.value })}><option value="">No contact</option>{contacts.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></div>
            <div><label htmlFor="ws_s">Start date</label><input id="ws_s" type="date" value={form.start} onChange={(e) => set({ start: e.target.value })} /></div>
            <div><label htmlFor="ws_e">End date (optional)</label><input id="ws_e" type="date" min={form.start || undefined} value={form.end} onChange={(e) => set({ end: e.target.value })} /></div>
            <div><label htmlFor="ws_f">Start time (optional)</label><input id="ws_f" type="time" value={form.from} onChange={(e) => set({ from: e.target.value })} /></div>
            <div><label htmlFor="ws_t">End time (optional)</label><input id="ws_t" type="time" value={form.to} onChange={(e) => set({ to: e.target.value })} /></div>
            <div><label htmlFor="ws_l">Language (optional)</label>
              <select id="ws_l" value={form.language} onChange={(e) => set({ language: e.target.value })}>
                <option value="">Not set</option>{["English", "Malayalam", ...(["", "English", "Malayalam"].includes(form.language) ? [] : [form.language])].map((l) => <option key={l}>{l}</option>)}
              </select></div>
            {form.reg && <div><label htmlFor="ws_r">Registration link</label><input id="ws_r" inputMode="url" placeholder="https://" value={form.link} onChange={(e) => set({ link: e.target.value })} /></div>}
          </div>
          <div className="wck">
            <label><input type="checkbox" checked={form.reg} onChange={(e) => set({ reg: e.target.checked })} />Registration is open</label>
            <label><input type="checkbox" checked={form.walkin} onChange={(e) => set({ walkin: e.target.checked })} />People can come without registering</label>
            <label><input type="checkbox" checked={form.published} onChange={(e) => set({ published: e.target.checked })} />Publish on the website</label>
          </div>
          {msg && <div className="sub" role="alert">{msg}</div>}
          <div className="acts"><button disabled={busy} onClick={save}>{form.id ? "Save changes" : "Add session"}</button><button className="o" onClick={() => { setForm(null); setMsg(null); }}>Cancel</button></div>
        </div>
      )}
      <div className="card tw">
        <CardH title="Sessions" act={form ? undefined : <button onClick={() => open(null)}>Add session</button>} />
        <div className="filt" style={{ margin: "0 0 8px" }}>
          <div><label htmlFor="wf_v">Show</label>
            <select id="wf_v" value={u.view} onChange={(e) => setU({ view: e.target.value, p: "0" })}><option value="">Current and upcoming</option><option value="past">Past</option></select></div>
          <div><label htmlFor="wf_p">Program</label>
            <select id="wf_p" value={u.g} onChange={(e) => setU({ g: e.target.value, p: "0" })}><option value="">All programs</option>{leaf.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          <div><label htmlFor="wf_c">Centre</label>
            <select id="wf_c" value={u.c} onChange={(e) => setU({ c: e.target.value, p: "0" })}><option value="">All centres</option><CityOptions cities={cities} districts={districts} /></select></div>
          {filtered && <div style={{ alignSelf: "end" }}><a className="lk" href="#" onClick={(e) => { e.preventDefault(); clearU(); }}>Clear filters</a></div>}
        </div>
        {msg && !form && <div className="sub" role="alert">{msg}</div>}
        {rows && <Pager total={total} page={page} size={size} onPage={(n) => setU({ p: String(n) })} onSize={setSize} label="sessions" />}
        {rows === null ? <p className="sub">Loading…</p> : rows.length === 0 ? <p className="sub">No sessions found.</p> : (
          <table className="stt">
            <thead><tr><th>Program</th><th>Date</th><th>Venue</th><th>Website</th><th /></tr></thead>
            <tbody>
              {rows.map((s) => {
                const rq = requestOf[s.id], t = [time(s.start_time), time(s.end_time)].filter(Boolean).join(" – ");
                return (
                  <tr key={s.id}>
                    <td data-l="Program">{s.programs?.name ?? "No program"}{s.language ? <div className="sub">{s.language}</div> : null}</td>
                    <td data-l="Date">{formatDateRange(s.start_date, s.end_date)}{t ? <div className="sub">{t}</div> : null}</td>
                    <td data-l="Venue">{siteOnline(online, { id: s.program_id, parent_id: s.programs?.parent_id }, !!s.venue_id) ? "Online" : s.venues?.name ?? <span className="sub">no venue</span>}<div className="sub">{s.venues?.cities?.name ?? s.cities?.name}</div></td>
                    <td data-l="Website">{s.is_published ? "Published" : <span className="sub">Not published</span>}{s.registrations_allowed ? <div className="sub">Registration open</div> : null}</td>
                    <td style={{ textAlign: "right" }}>
                      {rq ? (staff ? <div className="acts" style={{ justifyContent: "flex-end" }}><button className="o sm" onClick={() => router.push(`/scheduling?open=${rq}`)}>Open request</button></div> : <span className="sub">From a request</span>)
                        : <div className="acts" style={{ justifyContent: "flex-end" }}><button className="o sm" onClick={() => open(s)}>Edit</button><button className="o sm" onClick={() => remove(s)}>Delete</button></div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </SetPage>
  );
}
