"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isAdmin, onCalendar } from "@/lib/scheduling";
import { useRouter } from "next/navigation";
import { canSyncRoles, changeGroups, colLetters, runGuard, safeBack, takeRunFlag, dayRange, matchSheetLabel, placeKey, sheetIdFrom, suggestCentre, suggestTeacher, type Layout } from "@/lib/ishangaSheet";
import { useMe } from "../../MeContext";
import { SetPage } from "../../SetPage";
import { plainName } from "../../whoName";

type Settings = { sheet_id: string | null; tab_name: string; names_row: number | null; subheader_row: number | null; first_data_row: number; date_col: string; structure_fingerprint: string | null; confirmed_by_name: string | null; confirmed_at: string | null };
type Teacher = { id: string; name: string; full_time: boolean | null; tags: string[] | null; capabilities: string[] | null };
type City = { id: string; name: string; slug: string | null };
type SavedCol = { first_col: number; heading: string; teacher_id: string | null };
type PlaceKind = "centre" | "not_a_centre" | "ignore";
type SavedPlace = { place_key: string; place_text: string; kind: PlaceKind; city_id: string | null };
type Log = { at: string; by_name: string; kind: string; changed_days: number; skipped_rows: number; note: string | null };
type ReadCol = { first_col: number; heading: string; letters: string };
type ReadResult = { sheet_id: string; layout: Layout; detected: boolean; columns: ReadCol[]; places: { key: string; text: string }[]; fingerprint: string };
type Line = { who: string; teacher_id: string; date: string; text: string; now: { label: string; colour: string; place: string } | null; was: string; travel?: boolean };
/** A day edited in the app that the sheet says something else about: kept as it is. */
type KeptLine = { who: string; teacher_id: string; date: string; app: string; sheet: string };
type Note = { request_id: string; title: string; teacher: string; teacher_id: string; program: string; centre: string; start: string; end: string; lines: string[] };
type Plan = { key: string; changedDays: number; changes: number; skipped: number; unmatched: string[]; lines: Line[]; requests: Note[]; kept?: KeptLine[] };
type Form = { sheet: string; tab_name: string; names_row: string; subheader_row: string; first_data_row: string; date_col: string };
type Result = { t: string; err?: boolean; detail?: string };

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ROWS = 4;
// Who hears about a request the sync affects: the Bell shows "Ishanga calendar changed" to the scheduling volunteers and admins.
const NOTIFIED = "Program Scheduling";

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

/** A failed call in plain words first; the server's own words go in Details, for admins only. */
const plainError = (status: number, fallback: string) =>
  status === 403 ? "You are not allowed to do this." : status === 502 ? "The app could not read the sheet." : fallback;

/** A place pick: "" not matched yet, "c:" centre with no centre chosen yet, "c:<city id>", "not_a_centre", "ignore". */
const pickOf = (p: SavedPlace | undefined) => (!p ? "" : p.kind === "centre" ? `c:${p.city_id ?? ""}` : p.kind);
const typeOf = (v: string) => (v.startsWith("c:") ? "centre" : v);

/** Ishanga calendar sync. Admins set up the sheet and confirm which columns and places mean what; the scheduling volunteers and admins
 *  press Sync now, look over the changes, and apply them. Nothing here writes to the app's own plans (teacher_plans). */
export default function IshangaSyncPage() {
  const me = useMe();
  const admin = isAdmin(me);
  const mayRun = canSyncRoles(me?.roles);   // the sync API's own check (canSync)
  const router = useRouter();
  const myName = me?.full_name?.trim() || plainName(me?.email);

  const [s, setS] = useState<Settings | null>(null);
  const [form, setForm] = useState<Form>({ sheet: "", tab_name: "Ishanga Scheduler", names_row: "", subheader_row: "", first_data_row: "8", date_col: "A" });
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [savedCols, setSavedCols] = useState<SavedCol[]>([]);
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
  const [last, setLast] = useState<Log | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [busy, setBusy] = useState(false);

  const [read, setRead] = useState<ReadResult | null>(null);
  const [readFor, setReadFor] = useState("");                     // the fields the columns were read with; changing them means reading again
  const [colPick, setColPick] = useState<Record<number, string>>({});
  const [placePick, setPlacePick] = useState<Record<string, string>>({});
  const [unmatched, setUnmatched] = useState<string[]>([]);       // sheet places the last sync found with no match yet
  const [editConn, setEditConn] = useState(false);
  const [open, setOpen] = useState<{ cols: boolean; places: boolean }>({ cols: false, places: false });
  const [more, setMore] = useState<{ cols: boolean; places: boolean }>({ cols: false, places: false });
  const [mapMsg, setMapMsg] = useState<Result | null>(null);
  const [copied, setCopied] = useState(false);

  const [review, setReview] = useState<Plan | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [applying, setApplying] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  // Opened from the calendar's Sync now: ?run=1 starts the check by itself (once), ?back= is where "Back to calendar" goes (safeBack).
  const [loaded, setLoaded] = useState(false);
  const [wantRun, setWantRun] = useState(false);
  const [back, setBack] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);       // applied, or nothing to apply: "Back to calendar" shows
  const guard = useRef(runGuard());
  const [noLabel, setNoLabel] = useState<string[]>([]);   // synced sheet programme texts that match no plan label (admins add them with the calendar's "Add your own")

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
    setLoadErr(err ? err.message : "");
    const st = a.data as Settings | null;
    setS(st);
    if (st) setForm({ sheet: st.sheet_id ? `https://docs.google.com/spreadsheets/d/${st.sheet_id}` : "", tab_name: st.tab_name, names_row: st.names_row ? String(st.names_row) : "", subheader_row: st.subheader_row ? String(st.subheader_row) : "", first_data_row: String(st.first_data_row ?? 8), date_col: st.date_col || "A" });
    const sc = (b.data ?? []) as SavedCol[], sp = (c.data ?? []) as SavedPlace[];
    setSavedCols(sc);
    setSavedPlaces(sp);
    setColPick(Object.fromEntries(sc.map((x) => [x.first_col, x.teacher_id ?? ""])));
    setPlacePick(Object.fromEntries(sp.map((x) => [x.place_key, pickOf(x)])));
    setLast(((d.data ?? []) as Log[])[0] ?? null);
    setTeachers(((e.data ?? []) as Teacher[]).filter(onCalendar));
    setCities((f.data ?? []) as City[]);
    setLoaded(true);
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
  const confirmed = !!s?.structure_fingerprint;

  // ---------- The two lists: from the last Read columns when there is one, otherwise the saved mapping (plus places the last sync found unmatched) ----------
  const colRows = useMemo(() => {
    if (read) return read.columns.map((c) => {
      const sv = savedCols.find((x) => x.first_col === c.first_col && x.heading === c.heading);
      return { first_col: c.first_col, heading: c.heading, letters: c.letters, orig: sv ? sv.teacher_id ?? "" : null };
    });
    return savedCols.map((c) => ({ first_col: c.first_col, heading: c.heading, letters: `${colLetters(c.first_col)}–${colLetters(c.first_col + 1)}`, orig: (c.teacher_id ?? "") as string | null }));
  }, [read, savedCols]);
  const placeRows = useMemo(() => {
    const base = read ? read.places.map((p) => ({ key: p.key, text: p.text })) : savedPlaces.map((p) => ({ key: p.place_key, text: p.place_text }));
    const extra = read ? [] : unmatched.map((t) => ({ key: placeKey(t), text: t })).filter((p) => !base.some((b) => b.key === p.key));
    return [...base, ...extra].map((p) => { const sv = savedPlaces.find((x) => x.place_key === p.key); return { ...p, orig: (sv ? pickOf(sv) : null) as string | null }; });
  }, [read, savedPlaces, unmatched]);

  const colVal = (c: { first_col: number }) => colPick[c.first_col] ?? "";
  const placeVal = (p: { key: string }) => placePick[p.key] ?? "";
  // A row is new when the saved mapping does not have it, or has it unmatched (a place "not matched yet", a column with no saved choice).
  const colNew = (c: { orig: string | null }) => c.orig === null;
  const placeOpen = (p: { orig: string | null; key: string }) => p.orig === null || p.orig === "" || p.orig === "c:";
  const changedCols = colRows.filter((c) => colVal(c) !== (c.orig ?? "")).length;
  const changedPlaces = placeRows.filter((p) => placeVal(p) !== (p.orig ?? "")).length;
  const changed = changedCols + changedPlaces;
  const showBar = admin && (!!read || changed > 0);
  const newCols = colRows.some(colNew), newPlaces = placeRows.some(placeOpen);
  const colsShown = !confirmed || open.cols || editConn || !!read || newCols;
  const placesShown = !confirmed || open.places || editConn || !!read || newPlaces;
  const connOpen = admin && (editConn || (!confirmed && !read));   // first time: the fields are open, there is nothing to collapse to

  const startPicks = (res: ReadResult) => {
    // Start from the saved mapping where the same heading is still in the same columns; otherwise from the name match.
    setColPick(Object.fromEntries(res.columns.map((c) => {
      const sv = savedCols.find((x) => x.first_col === c.first_col && x.heading === c.heading);
      return [c.first_col, sv ? sv.teacher_id ?? "" : suggestTeacher(c.heading, teachers) ?? ""];
    })));
    setPlacePick(Object.fromEntries(res.places.map((p) => {
      const sv = savedPlaces.find((x) => x.place_key === p.key);
      if (sv) return [p.key, pickOf(sv)];
      const sg = suggestCentre(p.text, cities);
      return [p.key, sg ? `c:${sg}` : ""];
    })));
  };

  const readColumns = async () => {
    setBusy(true); setMapMsg(null);
    const r = await api<ReadResult>("/api/ishanga-calendar", { sheet: form.sheet, tab_name: form.tab_name, names_row: Number(form.names_row) || null, subheader_row: Number(form.subheader_row) || null, first_data_row: Number(form.first_data_row) || 8, date_col: form.date_col });
    setBusy(false);
    if (!r.ok) { setRead(null); return setMapMsg({ t: r.status === 502 ? "The app could not read the sheet. Check the link and the tab name, and that the sheet is shared with the address above." : r.j.error ?? "Could not read the sheet.", err: true, detail: r.j.error }); }
    const res = r.j;
    const nf = { ...form, names_row: String(res.layout.names_row ?? ""), subheader_row: String(res.layout.subheader_row ?? "") };
    setForm(nf);
    setReadFor(JSON.stringify([res.sheet_id, nf.tab_name.trim(), nf.names_row, nf.subheader_row, nf.first_data_row, nf.date_col.trim().toUpperCase()]));
    setRead(res);
    startPicks(res);
    setEditConn(false);
    setMore({ cols: false, places: false });
    setMapMsg({ t: res.detected ? `Found the names in row ${res.layout.names_row} and Program / Place in row ${res.layout.subheader_row}. Check the Ishangas and places, then confirm.` : "Read the sheet. Check the Ishangas and places, then confirm." });
  };

  const discard = () => {
    setRead(null); setMapMsg(null);
    setColPick(Object.fromEntries(savedCols.map((x) => [x.first_col, x.teacher_id ?? ""])));
    setPlacePick(Object.fromEntries(savedPlaces.map((x) => [x.place_key, pickOf(x)])));
    if (s) setForm({ sheet: s.sheet_id ? `https://docs.google.com/spreadsheets/d/${s.sheet_id}` : "", tab_name: s.tab_name, names_row: s.names_row ? String(s.names_row) : "", subheader_row: s.subheader_row ? String(s.subheader_row) : "", first_data_row: String(s.first_data_row ?? 8), date_col: s.date_col || "A" });
  };

  /** One save for every change together. After Read columns it saves both lists and the sheet's layout (as before);
   *  without one, only the rows that changed, and the sheet's layout stays as it was confirmed. */
  const confirm = async () => {
    if (stale) return setMapMsg({ t: "The sheet connection changed. Press Read columns again first.", err: true });
    const picks = colRows.map((c) => ({ first_col: c.first_col, heading: c.heading, letters: c.letters, teacher_id: colVal(c) || null }));
    const off = picks.filter((p) => p.teacher_id && !tName.has(p.teacher_id));
    if (off.length) return setMapMsg({ t: `${off.map((p) => p.heading || p.letters).join(", ")}: the chosen person is not on the Ishanga Calendar. Choose a calendar Ishanga, or Ignored.`, err: true });
    const seen = new Map<string, string>();
    for (const p of picks) {
      if (!p.teacher_id) continue;
      if (seen.has(p.teacher_id)) return setMapMsg({ t: `${tName.get(p.teacher_id)} is chosen for both ${seen.get(p.teacher_id)} and ${p.heading || p.letters}. Each Ishanga can have one sheet column.`, err: true });
      seen.set(p.teacher_id, p.heading || p.letters);
    }
    const noCentre = placeRows.filter((p) => placeVal(p) === "c:");
    if (noCentre.length) return setMapMsg({ t: `Choose the centre for ${noCentre.map((p) => p.text).join(", ")}.`, err: true });
    const row = (p: { key: string; text: string }) => { const v = placeVal(p); return v.startsWith("c:") ? { place_key: p.key, place_text: p.text, kind: "centre", city_id: v.slice(2) } : { place_key: p.key, place_text: p.text, kind: v, city_id: null }; };
    setBusy(true); setMapMsg(null);
    try {
      const now = new Date().toISOString();
      if (read) {
        // Mappings first, the layout last: a sync only runs against a layout whose mapping is fully saved.
        const del = await supabase.from("ishanga_calendar_columns").delete().gte("first_col", 1);
        if (del.error) throw new Error(del.error.message);
        const ins = await supabase.from("ishanga_calendar_columns").insert(picks.map((p) => ({ first_col: p.first_col, heading: p.heading, teacher_id: p.teacher_id })));
        if (ins.error) throw new Error(ins.error.message);
      } else {
        const ch = picks.filter((p, i) => (p.teacher_id ?? "") !== (colRows[i].orig ?? ""));
        if (ch.length) { const up = await supabase.from("ishanga_calendar_columns").upsert(ch.map((p) => ({ first_col: p.first_col, heading: p.heading, teacher_id: p.teacher_id })), { onConflict: "first_col" }); if (up.error) throw new Error(up.error.message); }
      }
      const touched = read ? placeRows : placeRows.filter((p) => placeVal(p) !== (p.orig ?? ""));
      const chosen = touched.filter((p) => placeVal(p));
      if (chosen.length) { const up = await supabase.from("ishanga_calendar_place_map").upsert(chosen.map(row), { onConflict: "place_key" }); if (up.error) throw new Error(up.error.message); }
      const cleared = touched.filter((p) => !placeVal(p) && savedPlaces.some((x) => x.place_key === p.key)).map((p) => p.key);
      if (cleared.length) { const r = await supabase.from("ishanga_calendar_place_map").delete().in("place_key", cleared); if (r.error) throw new Error(r.error.message); }
      const l = read?.layout;
      const st = await supabase.from("ishanga_calendar_settings").update(read && l ? {
        sheet_id: read.sheet_id, tab_name: l.tab_name, names_row: l.names_row, subheader_row: l.subheader_row, first_data_row: l.first_data_row, date_col: l.date_col,
        structure_fingerprint: read.fingerprint, confirmed_by_name: myName, confirmed_at: now, updated_at: now,
      } : { confirmed_by_name: myName, confirmed_at: now, updated_at: now }).eq("id", true).select("sheet_id");
      if (st.error) throw new Error(st.error.message);
      if (!st.data?.length) throw new Error("Nothing was saved. Your account may not be allowed to change these settings.");
      await supabase.from("ishanga_calendar_sync_log").insert({ by_name: myName, kind: "confirm", note: `${picks.filter((p) => p.teacher_id).length} Ishangas mapped, ${placeRows.filter((p) => placeVal(p)).length} places matched` });
      setRead(null);
      setUnmatched((u) => u.filter((t) => !chosen.some((p) => p.key === placeKey(t))));
      setOpen({ cols: false, places: false });
      setMapMsg({ t: "Mapping confirmed. Sync now uses it." });
      await load();
    } catch (e) {
      setMapMsg({ t: "The mapping could not be saved. Nothing was changed.", err: true, detail: e instanceof Error ? e.message : undefined });
    }
    setBusy(false);
  };

  // ---------- Sync now: read and show the changes; apply only from the review ----------
  // The sync card's button and the calendar's Sync now (?run=1) both call this. One at a time: a second start while one runs is ignored.
  const syncNow = async () => {
    if (!guard.current.start()) return;
    setSyncing(true); setResult(null); setReviewNote(""); setFinished(false);
    const r = await api<{ plan?: Plan; stopped?: boolean; layoutChanges?: string[] }>("/api/ishanga-calendar/sync", { mode: "plan" }).finally(() => guard.current.finish());
    setSyncing(false);
    if (r.j.stopped) return setResult({ t: "The sheet's layout has changed, so the sync stopped. Nothing was changed. Ask an admin to check the Ishangas and places below, and confirm the mapping again.", err: true, detail: (r.j.layoutChanges ?? []).join("\n") || undefined });
    if (!r.ok || !r.j.plan) return setResult({ t: plainError(r.status, r.j.error ?? "The sync could not finish. Nothing was changed."), err: true, detail: r.j.error });
    setUnmatched(r.j.plan.unmatched ?? []);
    if (!r.j.plan.changes) { setFinished(true); load(); }   // nothing to apply: this run is done (and is in the History)
    setReview(r.j.plan);
  };
  // ?run=1 / ?back=: read once; run=1 leaves the address at once (history.replaceState), so a refresh never starts another sync.
  useEffect(() => {
    const f = takeRunFlag(window.location.search);
    if (f.back !== null) setBack(safeBack(f.back));
    if (!f.run) return;
    try { window.history.replaceState(null, "", `${window.location.pathname}${f.search}`); } catch { /* the address is only a convenience */ }
    setWantRun(true);
  }, []);
  // Start it once the settings are loaded and the person is known: only for someone who may sync, with the mapping confirmed. Otherwise ignored.
  useEffect(() => {
    if (!wantRun || !loaded || !me) return;
    setWantRun(false);
    if (mayRun && confirmed && !showBar) syncNow();
  });   // eslint-disable-line react-hooks/exhaustive-deps
  const apply = async () => {
    if (!review || applying) return;
    setApplying(true);
    const r = await api<{ plan?: Plan; done?: boolean; warn?: string | null }>("/api/ishanga-calendar/sync", { mode: "apply", key: review.key });
    setApplying(false);
    if (r.status === 409 && r.j.plan) { setReview(r.j.plan); setReviewNote("The sheet changed while you were looking. These are the changes now."); return; }
    if (!r.ok || !r.j.done) { setReview(null); return setResult({ t: plainError(r.status, "The changes could not be applied. Nothing was changed."), err: true, detail: r.j.error }); }
    const p = r.j.plan ?? review, n = p.requests.length;
    setReview(null);
    setFinished(true);
    setResult({ t: `Synced ${when(new Date().toISOString())}. ${plural(p.changedDays, "day")} changed.${n ? ` ${plural(n, "notification")} sent to ${NOTIFIED}.` : ""}${r.j.warn ? ` ${r.j.warn}` : ""}`, err: !!r.j.warn });
    await load();
    if (admin) loadNoLabel();
  };

  // "Use the sheet again" for days edited in the app: the marks are taken off, then the sheet is read again, so they show as ordinary changes.
  const follow = async (days: { teacher_id: string; entry_date: string }[]) => {
    const r = await supabase.rpc("calendar_follow_sheet", { p: days });
    if (r.error) { setReview(null); return setResult({ t: "The days could not be set to follow the sheet. Nothing was changed.", err: true, detail: r.error.message }); }
    await syncNow();
  };

  const set = (p: Partial<Form>) => setForm({ ...form, ...p });
  const copy = async () => { if (!account) return; try { await navigator.clipboard.writeText(account); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* the address is on screen */ } };

  const matchedN = colRows.filter((c) => colVal(c)).length;
  const kindN = (k: string) => placeRows.filter((p) => typeOf(placeVal(p)) === k && (k !== "centre" || placeVal(p) !== "c:")).length;
  const placeHead = [
    kindN("centre") ? plural(kindN("centre"), "centre") : "",
    kindN("not_a_centre") ? `${kindN("not_a_centre")} not a centre` : "",
    kindN("ignore") ? `${kindN("ignore")} information only` : "",
    placeRows.filter((p) => !placeVal(p) || placeVal(p) === "c:").length ? `${placeRows.filter((p) => !placeVal(p) || placeVal(p) === "c:").length} not matched yet` : "",
  ].filter(Boolean).join(" · ") || "No places yet";

  // Unmatched rows first when there are new ones.
  const colOpen = (c: (typeof colRows)[number]) => colNew(c) || !colVal(c);
  const colList = newCols ? [...colRows].sort((a, b) => Number(!colOpen(a)) - Number(!colOpen(b))) : colRows;
  const placeList = newPlaces ? [...placeRows].sort((a, b) => Number(!placeOpen(a)) - Number(!placeOpen(b))) : placeRows;

  const showMore = (k: "cols" | "places", total: number) => (total > ROWS && !more[k]
    ? <button type="button" className="o sm icsmore" onClick={() => setMore({ ...more, [k]: true })}>Show {total - ROWS} more</button> : null);

  return (
    <SetPage title="Ishanga calendar sync" sub="Brings the sheet into the Ishanga Calendar. The app's own plans are not changed.">
      {loadErr && <div className="card" role="alert"><div className="sub icserr">The settings could not be loaded.</div>{admin && <Details text={loadErr} />}</div>}

      {/* Sync */}
      <div className="card icsc">
        <div className="icshd">
          <div>
            <div className="icsnow">{last ? `Synced ${when(last.at)}` : "Not synced yet"}</div>
            <div className="sub">
              {[last ? `By ${last.by_name}` : "", last ? `${plural(last.changed_days, "day")} changed` : "", s?.confirmed_at ? `Mapping confirmed by ${s.confirmed_by_name ?? "an admin"}, ${when(s.confirmed_at)}` : "Mapping not confirmed yet"].filter(Boolean).join(" · ")}
            </div>
          </div>
          {mayRun && <button disabled={busy || syncing || !confirmed || showBar} onClick={syncNow}>{syncing ? "Reading the sheet…" : "Sync now"}</button>}
        </div>
        {!confirmed && <div className="sub icsgap">{admin ? "Connect the sheet below, press Read columns, then confirm the mapping. Sync now is ready after that." : "An admin needs to connect the sheet and confirm the mapping first."}</div>}
        {showBar && <div className="sub icsgap">Confirm or discard the mapping changes first.</div>}
        {result && <div className="icsres" role={result.err ? "alert" : "status"}><div className={result.err ? "icserr" : undefined}>{result.t}</div>{admin && result.detail && <Details text={result.detail} />}</div>}
        {back && finished && !review && <div className="icsbtns icsgap"><button type="button" className="icsback" onClick={() => router.push(back)}>Back to calendar</button></div>}
        {admin && noLabel.length > 0 && <div className="sub icsgap">{plural(noLabel.length, "programme")} in the sheet {noLabel.length === 1 ? "has" : "have"} no plan label yet: {noLabel.join(", ")}. Add them on the Ishanga Calendar with Add your own.</div>}
      </div>

      {mapMsg && <div className="card" role={mapMsg.err ? "alert" : "status"}><div className={`sub${mapMsg.err ? " icserr" : ""}`}>{mapMsg.t}</div>{admin && mapMsg.detail && <Details text={mapMsg.detail} />}</div>}

      {/* Ishangas */}
      <div className="card icsc">
        <div className="icshd">
          <div><h2>Ishangas</h2><div className="sub">{colRows.length ? `${matchedN} matched · ${colRows.length - matchedN} ignored` : "No sheet columns yet"}</div></div>
          {confirmed && !read && !newCols && !editConn && colRows.length > 0 && <button type="button" className="o sm" aria-expanded={colsShown} onClick={() => setOpen({ ...open, cols: !open.cols })}>{colsShown ? "Hide" : "Show"}</button>}
        </div>
        {colsShown && colRows.length > 0 && (
          <table className="icst">
            <thead><tr><th>Sheet column</th><th>Ishanga</th><th aria-label="Matched" /></tr></thead>
            <tbody>
              {(more.cols ? colList : colList.slice(0, ROWS)).map((c) => {
                const v = colVal(c);
                return (
                  <tr key={c.first_col} className={colNew(c) ? "icsnew" : undefined}>
                    <td data-l="Sheet column"><b>{c.heading || "(no name)"}</b> <span className="sub">{c.letters}</span>{colNew(c) && <span className="sub"> · new</span>}</td>
                    <td data-l="Ishanga">
                      {admin ? (
                        <select aria-label={`Ishanga for ${c.heading || c.letters}`} value={v} onChange={(e) => setColPick({ ...colPick, [c.first_col]: e.target.value })}>
                          <option value="">Ignored</option>
                          {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                      ) : <span>{v ? tName.get(v) ?? "Someone not on the calendar" : <span className="sub">Ignored</span>}</span>}
                    </td>
                    <td className="icsok">{v ? <span aria-label="Matched" title="Matched">✓</span> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {colsShown && showMore("cols", colRows.length)}
        {colsShown && admin && colRows.length > 0 && <div className="sub icsgap">Only Ishangas on the Ishanga Calendar are listed.</div>}
      </div>

      {/* Places */}
      <div className="card icsc">
        <div className="icshd">
          <div><h2>Places</h2><div className="sub">{placeHead}</div></div>
          {confirmed && !read && !newPlaces && !editConn && placeRows.length > 0 && <button type="button" className="o sm" aria-expanded={placesShown} onClick={() => setOpen({ ...open, places: !open.places })}>{placesShown ? "Hide" : "Show"}</button>}
        </div>
        {placesShown && placeRows.length > 0 && (
          <table className="icst">
            <thead><tr><th>Sheet place</th><th>Type</th><th>Centre, or shown as</th></tr></thead>
            <tbody>
              {(more.places ? placeList : placeList.slice(0, ROWS)).map((p) => {
                const v = placeVal(p), ty = typeOf(v);
                const city = v.startsWith("c:") ? cities.find((c) => c.id === v.slice(2)) : undefined;
                return (
                  <tr key={p.key} className={placeOpen(p) ? "icsnew" : undefined}>
                    <td data-l="Sheet place">{p.text}{p.orig === null && <span className="sub"> · new</span>}</td>
                    <td data-l="Type">
                      {admin ? (
                        <select aria-label={`Type of ${p.text}`} value={ty} onChange={(e) => {
                          const t = e.target.value;
                          const sg = t === "centre" ? suggestCentre(p.text, cities) : null;
                          setPlacePick({ ...placePick, [p.key]: t === "centre" ? `c:${v.startsWith("c:") ? v.slice(2) : sg ?? ""}` : t });
                        }}>
                          <option value="">Not matched yet</option>
                          <option value="centre">Centre</option>
                          <option value="not_a_centre">Not a centre</option>
                          <option value="ignore">Information only</option>
                        </select>
                      ) : <span>{ty === "centre" ? "Centre" : ty === "not_a_centre" ? "Not a centre" : ty === "ignore" ? "Information only" : <span className="sub">Not matched yet</span>}</span>}
                    </td>
                    <td data-l="Centre, or shown as">
                      {ty === "centre" ? (admin ? (
                        <select aria-label={`Centre for ${p.text}`} value={v.slice(2)} onChange={(e) => setPlacePick({ ...placePick, [p.key]: `c:${e.target.value}` })}>
                          <option value="">Choose the centre</option>
                          {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      ) : <span>{city?.name ?? ""}</span>) : <span className="sub">{p.text}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {placesShown && showMore("places", placeRows.length)}
      </div>

      {/* Sheet connection */}
      <div className="card icsc">
        <div className="icshd icsconn">
          <div className="sub">
            {s?.sheet_id ? <>Tab {s.tab_name} · names row {s.names_row ?? "not set"} · first data row {s.first_data_row}</> : "No sheet connected yet"}
            {account ? <> · shared with <b className="icsmail">{account}</b> <button type="button" className="o sm" onClick={copy}>{copied ? "Copied" : "Copy"}</button></> : null}
          </div>
          {admin && !connOpen && <button type="button" className="o sm" onClick={() => setEditConn(true)}>Edit</button>}
        </div>
        {connOpen && (
          <div className="icsgap">
            {!account && <div className="sub icsgap">The server&apos;s Google account is not set up yet.</div>}
            <div className="icsf">
              <label className="icsw">Sheet link<input value={form.sheet} placeholder="https://docs.google.com/spreadsheets/d/…" onChange={(e) => set({ sheet: e.target.value })} /></label>
              <label>Tab<input value={form.tab_name} onChange={(e) => set({ tab_name: e.target.value })} /></label>
              <label>Names row<input inputMode="numeric" value={form.names_row} placeholder="Find" onChange={(e) => set({ names_row: e.target.value.replace(/\D/g, "") })} /></label>
              <label>Program/Place row<input inputMode="numeric" value={form.subheader_row} placeholder="Find" onChange={(e) => set({ subheader_row: e.target.value.replace(/\D/g, "") })} /></label>
              <label>First data row<input inputMode="numeric" value={form.first_data_row} onChange={(e) => set({ first_data_row: e.target.value.replace(/\D/g, "") })} /></label>
              <label>Date column<input value={form.date_col} maxLength={3} onChange={(e) => set({ date_col: e.target.value.replace(/[^a-zA-Z]/g, "").toUpperCase() })} /></label>
            </div>
            <div className="sub icsgap">Leave both row numbers empty to find them from the Program and Place labels. Share the sheet with the address above as a viewer. Nothing is saved until you confirm the mapping.</div>
            <div className="icsbtns">
              <button disabled={busy || !sheetIdFrom(form.sheet) || !form.tab_name.trim()} onClick={readColumns}>{busy ? "Reading…" : "Read columns"}</button>
              {confirmed && <button type="button" className="o" disabled={busy} onClick={() => { setEditConn(false); if (!read) discard(); }}>Cancel</button>}
            </div>
          </div>
        )}
      </div>

      {showBar && <div className="icsroom" aria-hidden="true" />}
      {showBar && (
        <div className="icsbar" role="region" aria-label="Unsaved mapping">
          <span>{read && !changed ? "The sheet was read. Nothing is saved until you confirm." : `You changed ${plural(changed, "row")}. Nothing is saved until you confirm.`}{stale ? " The sheet connection changed: press Read columns again." : ""}</span>
          <span className="icsbtns">
            <button type="button" className="o" disabled={busy} onClick={discard}>Discard</button>
            <button type="button" disabled={busy || stale} onClick={confirm}>{busy ? "Saving…" : "Confirm mapping"}</button>
          </span>
        </div>
      )}

      {review && <Review plan={review} note={reviewNote} applying={applying} onCancel={() => { if (!applying) setReview(null); }} onApply={apply} onFollow={follow} onBack={back ? () => router.push(back) : undefined} />}
    </SetPage>
  );
}

/** The server's own words, folded away. Admins only. */
function Details({ text }: { text: string }) {
  return <details className="icsdet"><summary>Details</summary><pre>{text}</pre></details>;
}

/** The changes Sync now found, to look over before applying: a dialog on desktop, a bottom sheet on phones. Only the list scrolls. */
function Review({ plan, note, applying, onCancel, onApply, onFollow, onBack }: { plan: Plan; note: string; applying: boolean; onCancel: () => void; onApply: () => void; onFollow: (days: { teacher_id: string; entry_date: string }[]) => Promise<void>; onBack?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const cancelRef = useRef(onCancel);
  useEffect(() => { cancelRef.current = onCancel; }, [onCancel]);
  const groups = useMemo(() => changeGroups(plan.lines, (x) => JSON.stringify([x.now, x.was, !!x.travel])), [plan.lines]);
  const ishangas = new Set(plan.lines.map((x) => x.teacher_id)).size;
  const none = !plan.changes;
  const kept = useMemo(() => changeGroups(plan.kept ?? [], (x) => JSON.stringify([x.app, x.sheet])), [plan.kept]);
  const [setting, setSetting] = useState(false);
  const daysOf = (tid: string, from: string, to: string) => (plan.kept ?? []).filter((x) => x.teacher_id === tid && x.date >= from && x.date <= to).map((x) => ({ teacher_id: tid, entry_date: x.date }));
  const summary = none ? (kept.length ? "Nothing to apply. The days below were edited in the app and stay as they are." : "The sheet and the app already match. Nothing to apply.")
    : `${plural(plan.changedDays, "day")} changed for ${plural(ishangas, "Ishanga")}${plan.requests.length ? ` · ${plural(plan.requests.length, "request")} affected` : ""}. Nothing is changed until you apply.`;
  const shownNotes = new Set(groups.map((g) => g.teacher_id));
  const restNotes = plan.requests.filter((n) => !shownNotes.has(n.teacher_id));

  // Focus stays inside; Escape closes; the page behind does not scroll.
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    box.current?.querySelector<HTMLElement>("button")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); cancelRef.current(); return; }
      if (e.key !== "Tab" || !box.current) return;
      const f = Array.from(box.current.querySelectorAll<HTMLElement>("button:not([disabled]), [href], summary, [tabindex]:not([tabindex='-1'])"));
      if (!f.length) return;
      const first = f[0], lastEl = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); lastEl.focus(); }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = overflow; prev?.focus?.(); };
  }, []);

  const sentence = (n: Note) => `This affects the request for ${n.program} at ${n.centre}, ${dayRange(n.start, n.end)}, assigned to ${n.teacher}. ${NOTIFIED} will get a notification.`;

  return (
    <div className="icsov" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="icsdlg" ref={box} role="dialog" aria-modal="true" aria-labelledby="icsdlg-t" aria-describedby="icsdlg-s">
        <div className="icsdh">
          <h2 id="icsdlg-t">{none ? "No changes in the sheet" : "Changes found in the sheet"}</h2>
          <div id="icsdlg-s" className="sub" role="status">{summary}</div>
          {note && <div className="sub icsgap">{note}</div>}
        </div>
        {(!none || kept.length > 0) && (
          <div className="icsdb" tabIndex={0} aria-label="Changes">
            {groups.map((g) => (
              <section key={g.teacher_id} className="icsg">
                <h3>{g.who}</h3>
                {g.runs.map((r) => {
                  const x = r.item;
                  return (
                    <div key={r.from} className="icsrow">
                      <span className="icsd">{r.range}</span>
                      <span className="icsw2">
                        {x.now ? <>
                          {x.now.label ? <span className="icschip" style={{ ["--c" as string]: x.now.colour } as React.CSSProperties}>{x.now.label}</span> : null}
                          {x.now.place ? <span>{x.now.label ? "at " : ""}{x.now.place}</span> : null}
                        </> : <span>Not in the sheet any more</span>}
                        {x.travel && <span className="sub">travel day</span>}
                        <span className="sub icsearl">earlier: {x.was || "not in the sheet"}</span>
                      </span>
                    </div>
                  );
                })}
                {plan.requests.filter((n) => n.teacher_id === g.teacher_id).map((n) => <p key={n.request_id} className="icsreq">{sentence(n)}</p>)}
              </section>
            ))}
            {plan.changes > plan.lines.length && <div className="sub">and {plural(plan.changes - plan.lines.length, "more change")} not listed here.</div>}
            {restNotes.map((n) => <p key={n.request_id} className="icsreq">{sentence(n)}</p>)}
            {kept.map((g) => (
              <section key={`k${g.teacher_id}`} className="icsg">
                <h3>{g.who}</h3>
                {g.runs.map((r) => (
                  <div key={r.from} className="icsrow">
                    <span className="icsd">{r.range}</span>
                    <span className="icsw2">
                      <span>{r.item.app || "Removed in the app"}</span>
                      <span className="sub icsearl">differs from sheet, kept · sheet: {r.item.sheet || "nothing"} · <button type="button" className="iglk" disabled={applying || setting} onClick={() => { if (!window.confirm(`Use the sheet again for ${g.who}, ${r.range}?\n\nThese days will be listed as changes, and the sheet's program comes back when you apply them.`)) return; setSetting(true); onFollow(daysOf(g.teacher_id, r.from, r.to)).finally(() => setSetting(false)); }}>Use the sheet again</button></span>
                    </span>
                  </div>
                ))}
              </section>
            ))}
          </div>
        )}
        <div className="icsdf">
          {!none && <div className="sub">Only today onward is compared. Plans made in the app, and sheet days edited in the app, stay as they are. Differences are marked ≠ on the calendar.</div>}
          <div className="icsbtns">
            {none ? <>
              <button type="button" className={onBack ? "o" : undefined} onClick={onCancel}>Close</button>
              {onBack && <button type="button" className="icsback" onClick={onBack}>Back to calendar</button>}
            </> : <>
              <button type="button" className="o" disabled={applying} onClick={onCancel}>Cancel</button>
              <button type="button" disabled={applying} aria-disabled={applying} onClick={onApply}>{applying ? "Applying…" : `Apply ${plural(plan.changedDays, "change")}`}</button>
            </>}
          </div>
        </div>
      </div>
    </div>
  );
}
