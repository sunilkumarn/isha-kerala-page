"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isAdmin, onCalendar } from "@/lib/scheduling";
import { colLetters, matchSheetLabel, sheetIdFrom, suggestCentre, suggestTeacher, type Layout } from "@/lib/ishangaSheet";
import { useMe } from "../../MeContext";
import { CardH, SetPage } from "../../SetPage";
import { plainName } from "../../whoName";

type Settings = { sheet_id: string | null; tab_name: string; names_row: number | null; subheader_row: number | null; first_data_row: number; date_col: string; structure_fingerprint: string | null; confirmed_by_name: string | null; confirmed_at: string | null };
type Teacher = { id: string; name: string; full_time: boolean | null; tags: string[] | null; capabilities: string[] | null };
type City = { id: string; name: string; slug: string | null };
type SavedCol = { first_col: number; heading: string; teacher_id: string | null };
type SavedPlace = { place_key: string; place_text: string; kind: "centre" | "not_a_centre" | "ignore"; city_id: string | null };
type Log = { at: string; by_name: string; kind: string; changed_days: number; skipped_rows: number; note: string | null };
type ReadCol = { first_col: number; heading: string; letters: string };
type ReadResult = { sheet_id: string; layout: Layout; detected: boolean; columns: ReadCol[]; places: { key: string; text: string }[]; fingerprint: string };
type Plan = { key: string; changedDays: number; changes: number; skipped: number; unmatched: string[]; lines: { who: string; date: string; text: string }[]; requests: { request_id: string; title: string; teacher: string; lines: string[] }[] };
type Form = { sheet: string; tab_name: string; names_row: string; subheader_row: string; first_data_row: string; date_col: string };

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", weekday: "short" });
const ERR = { color: "#B3261E", fontWeight: 600 } as const;

async function api<T>(path: string, body?: object): Promise<{ ok: boolean; status: number; j: T & { error?: string } }> {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = (await res.json().catch(() => ({ error: "The server did not answer." }))) as T & { error?: string };
  return { ok: res.ok, status: res.status, j };
}

/** Manual sync of the Ishanga calendar from the Google Sheet. Admins set up the sheet and confirm which columns and places mean what;
 *  the scheduling volunteers and admins press Sync now. Nothing here writes to the app's own plans (teacher_plans). */
export default function IshangaSyncPage() {
  const me = useMe();
  const admin = isAdmin(me);
  const mayRun = admin || !!me?.roles.includes("scheduling");
  const myName = me?.full_name?.trim() || plainName(me?.email);

  const [s, setS] = useState<Settings | null>(null);
  const [form, setForm] = useState<Form>({ sheet: "", tab_name: "Ishanga Scheduler", names_row: "", subheader_row: "", first_data_row: "8", date_col: "A" });
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [savedCols, setSavedCols] = useState<SavedCol[]>([]);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
  const [last, setLast] = useState<Log | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ t: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const [read, setRead] = useState<ReadResult | null>(null);
  const [readFor, setReadFor] = useState("");                     // the fields the columns were read with; changing them means reading again
  const [colPick, setColPick] = useState<Record<number, string>>({});
  const [placePick, setPlacePick] = useState<Record<string, string>>({});

  const [plan, setPlan] = useState<Plan | null>(null);
  const [noLabel, setNoLabel] = useState<string[]>([]);   // synced sheet program texts that match no plan label (admins add them with the calendar's "Add your own")
  const [stopped, setStopped] = useState<string[] | null>(null);

  const load = useCallback(async () => {
    const [a, b, c, d, e, f] = await Promise.all([
      supabase.from("ishanga_calendar_settings").select("sheet_id, tab_name, names_row, subheader_row, first_data_row, date_col, structure_fingerprint, confirmed_by_name, confirmed_at").maybeSingle(),
      supabase.from("ishanga_calendar_columns").select("first_col, heading, teacher_id").order("first_col"),
      supabase.from("ishanga_calendar_place_map").select("place_key, place_text, kind, city_id").order("place_text"),
      supabase.from("ishanga_calendar_sync_log").select("at, by_name, kind, changed_days, skipped_rows, note").eq("kind", "sync").order("at", { ascending: false }).limit(1),
      supabase.from("teachers").select("id, name, full_time, tags, capabilities").eq("active", true).order("name"),
      supabase.from("cities").select("id, name, slug").neq("slug", "all-kerala").order("name"),
    ]);
    const err = a.error ?? b.error ?? c.error;
    if (err) setMsg({ t: err.message, err: true });
    const st = a.data as Settings | null;
    setS(st);
    if (st) setForm({ sheet: st.sheet_id ? `https://docs.google.com/spreadsheets/d/${st.sheet_id}` : "", tab_name: st.tab_name, names_row: st.names_row ? String(st.names_row) : "", subheader_row: st.subheader_row ? String(st.subheader_row) : "", first_data_row: String(st.first_data_row ?? 8), date_col: st.date_col || "A" });
    setSavedCols((b.data ?? []) as SavedCol[]);
    setSavedPlaces((c.data ?? []) as SavedPlace[]);
    setLast(((d.data ?? []) as Log[])[0] ?? null);
    setTeachers(((e.data ?? []) as Teacher[]).filter(onCalendar));
    setCities((f.data ?? []) as City[]);
  }, []);
  // Admins only: which synced sheet texts have no plan label yet, from today on.
  const loadNoLabel = useCallback(async () => {
    const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
    const texts: { program: string; place: string }[] = [];
    for (let from = 0; from < 20000; from += 1000) {
      const r = await supabase.from("ishanga_calendar_entries").select("program_text, place_text").gte("entry_date", today).order("entry_date").range(from, from + 999);
      if (r.error) return;
      ((r.data ?? []) as { program_text: string; place_text: string }[]).forEach((x) => { if (x.program_text.trim()) texts.push({ program: x.program_text.trim(), place: x.place_text ?? "" }); });
      if ((r.data ?? []).length < 1000) break;
    }
    const l = await supabase.from("plan_labels").select("label, kind");
    if (l.error) return;
    const labels = ((l.data ?? []) as { label: string; kind: string | null }[]).map((x) => ({ name: x.label, kind: x.kind }));
    const seen = new Map<string, string>();
    texts.forEach(({ program: t, place }) => { const k = t.replace(/\s+/g, " ").toLowerCase(); if (!matchSheetLabel(t, place, labels) && !seen.has(k)) seen.set(k, t.replace(/\s+/g, " ")); });
    setNoLabel(Array.from(seen.values()).sort((a, b) => a.localeCompare(b)));
  }, []);
  useEffect(() => { if (admin) loadNoLabel(); }, [admin, loadNoLabel]);
  useEffect(() => { load(); api<{ client_email: string | null }>("/api/ishanga-calendar").then((r) => setAccount(r.ok ? r.j.client_email : null)); }, [load]);

  const tName = useMemo(() => new Map(teachers.map((t) => [t.id, t.name])), [teachers]);
  const formKey = JSON.stringify([sheetIdFrom(form.sheet), form.tab_name.trim(), form.names_row, form.subheader_row, form.first_data_row, form.date_col.trim().toUpperCase()]);
  const stale = !!read && readFor !== formKey;

  // Suggestions for each column and place, used only to pre-select; the admin confirms.
  const colSuggest = useMemo(() => Object.fromEntries((read?.columns ?? []).map((c) => [c.first_col, suggestTeacher(c.heading, teachers)])), [read, teachers]);
  const placeSuggest = useMemo(() => Object.fromEntries((read?.places ?? []).map((p) => [p.key, suggestCentre(p.text, cities)])), [read, cities]);

  const readColumns = async () => {
    setBusy(true); setMsg(null); setPlan(null); setStopped(null);
    const r = await api<ReadResult>("/api/ishanga-calendar", { sheet: form.sheet, tab_name: form.tab_name, names_row: Number(form.names_row) || null, subheader_row: Number(form.subheader_row) || null, first_data_row: Number(form.first_data_row) || 8, date_col: form.date_col });
    setBusy(false);
    if (!r.ok) { setRead(null); return setMsg({ t: r.j.error ?? "Could not read the sheet.", err: true }); }
    const res = r.j;
    const nf = { ...form, names_row: String(res.layout.names_row ?? ""), subheader_row: String(res.layout.subheader_row ?? "") };
    setForm(nf);
    setReadFor(JSON.stringify([res.sheet_id, nf.tab_name.trim(), nf.names_row, nf.subheader_row, nf.first_data_row, nf.date_col.trim().toUpperCase()]));
    setRead(res);
    // Start from the saved mapping where the same heading is still in the same columns; otherwise from the name match.
    setColPick(Object.fromEntries(res.columns.map((c) => {
      const sv = savedCols.find((x) => x.first_col === c.first_col && x.heading === c.heading);
      return [c.first_col, sv ? sv.teacher_id ?? "" : suggestTeacher(c.heading, teachers) ?? ""];
    })));
    setPlacePick(Object.fromEntries(res.places.map((p) => {
      const sv = savedPlaces.find((x) => x.place_key === p.key);
      if (sv) return [p.key, sv.kind === "centre" ? (sv.city_id ? `c:${sv.city_id}` : "") : sv.kind];
      const sg = suggestCentre(p.text, cities);
      return [p.key, sg ? `c:${sg}` : ""];
    })));
    if (res.detected) setMsg({ t: `Found the names in row ${res.layout.names_row} and Program / Place in row ${res.layout.subheader_row}. Check the columns below and confirm.` });
  };

  const confirm = async () => {
    if (!read || stale) return;
    const picks = read.columns.map((c) => ({ ...c, teacher_id: colPick[c.first_col] || null }));
    const off = picks.filter((p) => p.teacher_id && !tName.has(p.teacher_id));
    if (off.length) return setMsg({ t: `${off.map((p) => p.heading || p.letters).join(", ")}: chosen person is not on the Ishanga Calendar (full time, 90 day, IE or Guru Pooja). Choose a calendar Ishanga or Ignore.`, err: true });
    const seen = new Map<string, string>();
    for (const p of picks) {
      if (!p.teacher_id) continue;
      if (seen.has(p.teacher_id)) return setMsg({ t: `${tName.get(p.teacher_id)} is chosen for both ${seen.get(p.teacher_id)} and ${p.letters}. Each Ishanga can have one pair of columns.`, err: true });
      seen.set(p.teacher_id, p.letters);
    }
    setBusy(true); setMsg(null);
    try {
      // Mappings first, the fingerprint last: a sync only runs against a fingerprint whose mapping is fully saved.
      const del = await supabase.from("ishanga_calendar_columns").delete().gte("first_col", 1);
      if (del.error) throw new Error(del.error.message);
      const ins = await supabase.from("ishanga_calendar_columns").insert(picks.map((p) => ({ first_col: p.first_col, heading: p.heading, teacher_id: p.teacher_id })));
      if (ins.error) throw new Error(ins.error.message);
      const chosen = read.places.filter((p) => placePick[p.key]);
      if (chosen.length) {
        const up = await supabase.from("ishanga_calendar_place_map").upsert(chosen.map((p) => {
          const v = placePick[p.key];
          return v.startsWith("c:") ? { place_key: p.key, place_text: p.text, kind: "centre", city_id: v.slice(2) } : { place_key: p.key, place_text: p.text, kind: v, city_id: null };
        }), { onConflict: "place_key" });
        if (up.error) throw new Error(up.error.message);
      }
      const cleared = read.places.filter((p) => !placePick[p.key] && savedPlaces.some((x) => x.place_key === p.key)).map((p) => p.key);
      if (cleared.length) { const r = await supabase.from("ishanga_calendar_place_map").delete().in("place_key", cleared); if (r.error) throw new Error(r.error.message); }
      const l = read.layout;
      const st = await supabase.from("ishanga_calendar_settings").update({
        sheet_id: read.sheet_id, tab_name: l.tab_name, names_row: l.names_row, subheader_row: l.subheader_row, first_data_row: l.first_data_row, date_col: l.date_col,
        structure_fingerprint: read.fingerprint, confirmed_by_name: myName, confirmed_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      }).eq("id", true).select("sheet_id");
      if (st.error) throw new Error(st.error.message);
      if (!st.data?.length) throw new Error("Nothing was saved. Your account may not be allowed to change these settings.");
      await supabase.from("ishanga_calendar_sync_log").insert({ by_name: myName, kind: "confirm", note: `${picks.filter((p) => p.teacher_id).length} Ishangas mapped, ${chosen.length} places matched` });
      setRead(null);
      setMsg({ t: "Mapping confirmed. Sync now uses it." });
      await load();
    } catch (e) {
      setMsg({ t: e instanceof Error ? e.message : "Could not save.", err: true });
    }
    setBusy(false);
  };

  const sync = async (apply: boolean) => {
    setBusy(true); setMsg(null); setStopped(null);
    const r = await api<{ plan?: Plan; stopped?: boolean; layoutChanges?: string[]; done?: boolean; warn?: string | null }>("/api/ishanga-calendar/sync", apply ? { mode: "apply", key: plan?.key } : { mode: "plan" });
    setBusy(false);
    if (r.j.stopped) { setPlan(null); return setStopped(r.j.layoutChanges ?? []); }
    if (!r.ok) { if (r.status === 409 && r.j.plan) setPlan(r.j.plan); return setMsg({ t: r.j.error ?? "The sync failed.", err: true }); }
    if (r.j.done) {
      setPlan(null);
      setMsg({ t: r.j.warn ?? `Synced. ${r.j.plan?.changes ? `${r.j.plan.changes} change${r.j.plan.changes === 1 ? "" : "s"} saved` : "Nothing had changed"}${r.j.plan?.requests.length ? `, ${r.j.plan.requests.length} request${r.j.plan.requests.length === 1 ? "" : "s"} notified` : ""}.`, err: !!r.j.warn });
      await load();
      if (admin) loadNoLabel();
      return;
    }
    setPlan(r.j.plan ?? null);
  };

  const set = (p: Partial<Form>) => setForm({ ...form, ...p });
  const noLabelLine = noLabel.length > 0 ? <div className="sub" style={{ marginTop: 6 }}>{noLabel.length} sheet entr{noLabel.length === 1 ? "y has" : "ies have"} no plan label: {noLabel.join(", ")}. Add them on the Ishanga Calendar with Add your own.</div> : null;
  const ready = !!s?.structure_fingerprint;
  const label = (v: string, sug: string | null) => (v ? (v === sug ? "Suggested from the name" : "") : sug ? "Ignore these columns" : "No match found");
  const placeLabel = (v: string, sug: string | null) => (v ? (v === (sug ? `c:${sug}` : "") ? "Suggested from the name" : "") : "No match found");

  return (
    <SetPage title="Ishanga calendar sync" sub="Brings the Ishanga Scheduler sheet into the app when you press Sync now. Only Ishangas on the Ishanga Calendar. The app's own plans are not changed.">
      {msg && <div className="card" role={msg.err ? "alert" : "status"}><div className="sub" style={msg.err ? ERR : undefined}>{msg.t}</div></div>}

      <div className="card">
        <CardH title="Sync" act={mayRun ? <button disabled={busy || !ready} onClick={() => sync(false)}>{busy && !plan ? "Reading…" : "Sync now"}</button> : undefined} />
        <div className="sub">
          {last ? <>Last sync {when(last.at)} by {last.by_name} · {last.changed_days} day{last.changed_days === 1 ? "" : "s"} changed{last.skipped_rows ? ` · ${last.skipped_rows} row${last.skipped_rows === 1 ? "" : "s"} without a date skipped` : ""}</> : "Not synced yet."}
          {s?.confirmed_at ? <> · Mapping confirmed by {s.confirmed_by_name} on {when(s.confirmed_at)}</> : null}
        </div>
        {!ready && <div className="sub" style={{ marginTop: 4 }}>An admin needs to read the columns and confirm the mapping first.</div>}

        {stopped && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontWeight: 600 }}>Stopped: the sheet&apos;s layout is not the one confirmed. Nothing was written.</div>
            <ul className="sub" style={{ margin: "4px 0 0", paddingLeft: 18 }}>{stopped.map((x) => <li key={x}>{x}</li>)}</ul>
            <div className="sub" style={{ marginTop: 4 }}>{admin ? "Read the columns below and confirm the mapping again." : "An admin needs to read the columns and confirm the mapping again."}</div>
          </div>
        )}

        {plan && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontWeight: 600 }}>{plan.changes ? `${plan.changes} change${plan.changes === 1 ? "" : "s"} on ${plan.changedDays} day${plan.changedDays === 1 ? "" : "s"}, from today on` : "The sheet matches the app from today on. Nothing to change."}</div>
            {plan.lines.length > 0 && (
              <div style={{ maxHeight: 220, overflowY: "auto", marginTop: 4 }}>
                {plan.lines.map((x, i) => <div key={i} className="sub" style={{ padding: "2px 0" }}>{day(x.date)} · <b style={{ fontWeight: 600 }}>{x.who}</b>: {x.text}</div>)}
                {plan.changes > plan.lines.length && <div className="sub">and {plan.changes - plan.lines.length} more</div>}
              </div>
            )}
            {plan.requests.length > 0 && (
              <div style={{ marginTop: 8 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>Assigned requests that no longer fit the sheet ({plan.requests.length}). Each gets a notification.</div>
                {plan.requests.map((r) => <div key={r.request_id} className="sub" style={{ padding: "2px 0" }}>{r.title}: {r.lines.map((l) => l.replace(/ \(request at [^)]*\)$/, "")).join("; ")}</div>)}
              </div>
            )}
            {plan.unmatched.length > 0 && <div className="sub" style={{ marginTop: 6 }}>{plan.unmatched.length} place{plan.unmatched.length === 1 ? " needs" : "s need"} matching: {plan.unmatched.join(", ")}</div>}
            {plan.skipped > 0 && <div className="sub">{plan.skipped} row{plan.skipped === 1 ? "" : "s"} without a date skipped.</div>}
            <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
              <button disabled={busy} onClick={() => sync(true)}>{busy ? "Saving…" : plan.changes ? "Apply changes" : "Record the sync"}</button>
              <button className="o" disabled={busy} onClick={() => setPlan(null)}>Cancel</button>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <CardH title="The sheet" act={admin ? <button className="o" disabled={busy || !sheetIdFrom(form.sheet) || !form.tab_name.trim()} onClick={readColumns}>Read columns</button> : undefined} />
        <div className="sub" style={{ marginBottom: 8 }}>{account ? <>Share the sheet with <b style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{account}</b> (Viewer). Only the tab named below is read.</> : "The server's Google account is not set up yet (GOOGLE_SERVICE_ACCOUNT_JSON)."}</div>
        <div className="icsf">
          <label className="icsw">Sheet link<input value={form.sheet} disabled={!admin} placeholder="https://docs.google.com/spreadsheets/d/…" onChange={(e) => set({ sheet: e.target.value })} /></label>
          <label>Tab<input value={form.tab_name} disabled={!admin} onChange={(e) => set({ tab_name: e.target.value })} /></label>
          <label>Names row<input inputMode="numeric" value={form.names_row} disabled={!admin} placeholder="Find" onChange={(e) => set({ names_row: e.target.value.replace(/\D/g, "") })} /></label>
          <label>Program/Place row<input inputMode="numeric" value={form.subheader_row} disabled={!admin} placeholder="Find" onChange={(e) => set({ subheader_row: e.target.value.replace(/\D/g, "") })} /></label>
          <label>First data row<input inputMode="numeric" value={form.first_data_row} disabled={!admin} onChange={(e) => set({ first_data_row: e.target.value.replace(/\D/g, "") })} /></label>
          <label>Date column<input value={form.date_col} disabled={!admin} maxLength={3} onChange={(e) => set({ date_col: e.target.value.replace(/[^a-zA-Z]/g, "").toUpperCase() })} /></label>
        </div>
        {admin && <div className="sub" style={{ marginTop: 6 }}>Leave both row numbers empty to find them from the Program and Place labels. Nothing is saved until you confirm the mapping.</div>}

        {!read && savedCols.length > 0 && (
          <div style={{ marginTop: 10 }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>Confirmed columns</div>
            {savedCols.map((c) => <div key={c.first_col} className="sub" style={{ padding: "1px 0" }}>{colLetters(c.first_col)}–{colLetters(c.first_col + 1)} {c.heading || "(no name)"}: {c.teacher_id ? tName.get(c.teacher_id) ?? "someone not on the calendar" : "ignored"}</div>)}
            <div className="sub" style={{ marginTop: 4 }}>{savedPlaces.length} place{savedPlaces.length === 1 ? "" : "s"} matched: {savedPlaces.filter((p) => p.kind === "centre").length} to centres, {savedPlaces.filter((p) => p.kind === "not_a_centre").length} not a centre, {savedPlaces.filter((p) => p.kind === "ignore").length} ignored.</div>
            {admin && noLabelLine}
          </div>
        )}
      </div>

      {read && admin && (
        <>
          <div className="card">
            <CardH title="Columns" sub={`${read.columns.length} pairs in ${read.layout.tab_name}`} />
            {read.columns.map((c) => {
              const v = colPick[c.first_col] ?? "";
              const lb = label(v, colSuggest[c.first_col] ?? null);
              return (
                <div key={c.first_col} className="icsr">
                  <div><b style={{ fontWeight: 600 }}>{c.heading || "(no name)"}</b> <span className="sub">{c.letters}</span></div>
                  <div>
                    <select aria-label={`Ishanga for ${c.letters}`} value={v} onChange={(e) => setColPick({ ...colPick, [c.first_col]: e.target.value })}>
                      <option value="">Ignore these columns</option>
                      {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                    {lb && <div className="sub">{lb}</div>}
                  </div>
                </div>
              );
            })}
            <div className="sub" style={{ marginTop: 6 }}>Only Ishangas on the Ishanga Calendar are listed (full time, 90 day, IE, Guru Pooja).</div>
          </div>

          <div className="card">
            <CardH title="Match places to centres" sub={`${read.places.length} places in the sheet`} />
            {read.places.map((p) => {
              const v = placePick[p.key] ?? "";
              const lb = placeLabel(v, placeSuggest[p.key] ?? null);
              return (
                <div key={p.key} className="icsr">
                  <div>{p.text}</div>
                  <div>
                    <select aria-label={`Centre for ${p.text}`} value={v} onChange={(e) => setPlacePick({ ...placePick, [p.key]: e.target.value })}>
                      <option value="">Not matched yet</option>
                      <option value="not_a_centre">Not a centre</option>
                      <option value="ignore">Ignore</option>
                      <optgroup label="Centres">{cities.map((c) => <option key={c.id} value={`c:${c.id}`}>{c.name}</option>)}</optgroup>
                    </select>
                    {lb && <div className="sub">{lb}</div>}
                  </div>
                </div>
              );
            })}
            {!read.places.length && <div className="sub">No places in the mapped columns.</div>}
            {noLabelLine}
            <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 12, flexWrap: "wrap" }}>
              <button disabled={busy || stale} onClick={confirm}>{busy ? "Saving…" : "Confirm mapping"}</button>
              <button className="o" disabled={busy} onClick={() => setRead(null)}>Cancel</button>
              {stale && <span className="sub">The sheet fields changed. Read the columns again first.</span>}
              {!stale && Object.values(placePick).some((v) => !v) && <span className="sub">Places not matched yet do not block a sync.</span>}
            </div>
            <div className="sub" style={{ marginTop: 6 }}>Confirming saves both lists and the sheet&apos;s layout, under your name ({myName}).</div>
          </div>
        </>
      )}
    </SetPage>
  );
}
