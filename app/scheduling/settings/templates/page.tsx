"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { loadOnline } from "@/lib/onlinePrograms";
import { canTemplates, markOnline } from "@/lib/scheduling";
import { LANGS, SAMPLE, fillMessage, langOf, messageContext, messageName, monthName, normalizeBody, problems, programKey, dateRange, type MsgCtx, type MsgRequest, type Variant } from "@/lib/messageTags";
import { nextPeriod, type MsgTemplate, type MsgVersion, type Versioning } from "@/lib/messageVersions";
import { useMe } from "../../MeContext";
import { Ic } from "../../Icons";
import MessageEditor from "./MessageEditor";
import WaPreview from "./WaPreview";
import { markerWarnings } from "@/lib/waFormat";

/* Messages: one screen for every announcement message. Pick a message (program · variant · language) and, for a rolling message, a
   version; edit a draft with tags; see it as WhatsApp shows it; approve it. Edits stay here until Save draft or Approve (one write). */

type Ver = MsgVersion & { approved_by_name: string | null; approved_at: string | null };
type Row = { key: string; tpl: MsgTemplate; ver: Ver | null; group: string; label: string; lang: string; state: string; draft: boolean; approved: boolean };
const REQ_COLS = "id, program_name, language, start_date, end_date, details, cities(name, name_ml), venues(name, name_ml, address, address_ml, pincode, google_maps_url)";
const day = (s: string | null | undefined) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");
const monthLabel = (p: string | null) => (p ? `${monthName(Number(p.slice(5, 7)), "English")} ${p.slice(0, 4)}` : "");
const NO_ML: MsgCtx = { ...SAMPLE, centreMl: "" };
const VERSIONING: Record<Versioning, string> = {
  rolling: "Rolling (new cards use the active version)",
  monthly: "Monthly (one message per month, picked by the program's month and year)",
};

const VS_NAME: Record<Versioning, string> = { rolling: "Rolling", monthly: "Monthly" };

function MessagesInner() {
  const me = useMe();
  const canEd = canTemplates(me);
  const [tpls, setTpls] = useState<MsgTemplate[]>([]);
  const [vers, setVers] = useState<Ver[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [programs, setPrograms] = useState<string[]>([]);
  const [sel, setSel] = useState<{ tpl: string; ver: string | null } | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [picker, setPicker] = useState(false);
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"all" | "draft" | "approved">("all");
  const [verMenu, setVerMenu] = useState(false);
  const [adding, setAdding] = useState<{ program: string; label: string; language: string; versioning: Versioning; period: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [vConfirm, setVConfirm] = useState<Versioning | null>(null);   // changing rolling/monthly on a message that has approved texts
  const [note, setNote] = useState<string | null>(null);
  const [doing, setDoing] = useState("");            // the action that is running (its button says so); "" = none
  const busy = !!doing;
  const [fail, setFail] = useState<string | null>(null);   // why the last action did not work, under the buttons
  const [vsMenu, setVsMenu] = useState<{ top: number; left: number } | null>(null);   // the Rolling / Monthly menu, under its text button
  const [reqs, setReqs] = useState<(MsgRequest & { id: string })[]>([]);
  const [sample, setSample] = useState("");

  const load = useCallback(async (select?: { tpl: string; ver: string | null }) => {
    const [t, p, l] = await Promise.all([
      supabase.from("message_templates").select("id, program_name, label_id, language, versioning, active_version, active").eq("active", true).order("program_name"),
      supabase.from("program_setup").select("name").eq("active", true).order("name"),
      supabase.from("plan_labels").select("id, program_name, days, language, label").not("program_name", "is", null).order("label"),
    ]);
    const ts = (t.data ?? []) as MsgTemplate[];
    const v = ts.length ? await supabase.from("message_versions").select("id, template_id, version, period, body, status, approved_by_name, approved_at, created_at, updated_at").in("template_id", ts.map((x) => x.id)).order("version", { ascending: false }) : { data: [], error: null };
    const err = t.error ?? p.error ?? l.error ?? v.error;
    if (err) setNote(err.message);
    setTpls(ts); setVers((v.data ?? []) as Ver[]);
    setPrograms(((p.data ?? []) as { name: string }[]).map((x) => x.name));
    setVariants((l.data ?? []) as Variant[]);
    // a new message: its variant is found from the new version
    if (select) setSel(select.tpl ? select : { tpl: ((v.data ?? []) as Ver[]).find((x) => x.id === select.ver)?.template_id ?? "", ver: select.ver });
  }, []);
  useEffect(() => { if (canEd) void load(); }, [canEd, load]);

  const vName = useCallback((id: string | null) => (id ? variants.find((v) => v.id === id)?.label ?? "Variant" : "Whole program"), [variants]);
  const versOf = useCallback((tplId: string) => vers.filter((v) => v.template_id === tplId).sort((a, b) => b.version - a.version), [vers]);

  // One picker row per rolling message, one per month of a monthly message.
  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    for (const t of tpls) {
      const vs = versOf(t.id), lang = langOf(t.language);
      if (t.versioning === "monthly") {
        for (const v of vs.filter((x) => x.period).sort((a, b) => (b.period ?? "").localeCompare(a.period ?? ""))) {
          out.push({ key: v.id, tpl: t, ver: v, group: `${t.program_name} · ${lang}`, label: `${monthLabel(v.period)}${t.label_id ? ` · ${vName(t.label_id)}` : ""}`, lang: "", state: v.status === "approved" ? "Approved" : "Draft", draft: v.status === "draft", approved: v.status === "approved" });
        }
        if (!vs.length) out.push({ key: t.id, tpl: t, ver: null, group: `${t.program_name} · ${lang}`, label: vName(t.label_id), lang: "", state: "Empty", draft: false, approved: false });
        continue;
      }
      const act = vs.find((v) => v.id === t.active_version);
      const draft = vs.some((v) => v.status === "draft");
      const appr = vs.some((v) => v.status === "approved");
      out.push({ key: t.id, tpl: t, ver: null, group: t.program_name, label: vName(t.label_id), lang, draft, approved: appr,
        state: act ? `v${act.version} active${draft ? " · draft" : ""}` : appr ? "Approved" : vs.length ? "Draft" : "Empty" });
    }
    return out.sort((a, b) => a.group.localeCompare(b.group));
  }, [tpls, versOf, vName]);
  const needs = rows.filter((r) => r.draft).length;

  const pickRow = useCallback((r: Row) => {
    if (r.ver) return setSel({ tpl: r.tpl.id, ver: r.ver.id });
    const vs = versOf(r.tpl.id);
    const v = vs.find((x) => x.status === "draft") ?? vs.find((x) => x.id === r.tpl.active_version) ?? vs[0] ?? null;
    setSel({ tpl: r.tpl.id, ver: v?.id ?? null });
  }, [versOf]);
  useEffect(() => {
    if (!sel && rows.length) pickRow(rows.find((r) => r.draft) ?? rows[0]);
    // a message chosen without a version (after changing rolling/monthly): its draft, else its active or newest text
    else if (sel && !sel.ver) { const r = rows.find((x) => x.tpl.id === sel.tpl); if (r && versOf(sel.tpl).length) pickRow(r.ver ? r : rows.find((x) => x.tpl.id === sel.tpl && x.draft) ?? r); }
  }, [rows, sel, pickRow, versOf]);

  const tpl = tpls.find((t) => t.id === sel?.tpl) ?? null;
  const ver = vers.find((v) => v.id === sel?.ver) ?? null;
  const rolling = tpl?.versioning === "rolling";
  const readOnly = !ver || ver.status === "approved";
  const body = ver ? drafts[ver.id] ?? normalizeBody(ver.body) : "";
  const dirty = !!ver && drafts[ver.id] !== undefined && drafts[ver.id] !== ver.body;
  const active = tpl ? vers.find((v) => v.id === tpl.active_version) ?? null : null;
  const lang = langOf(tpl?.language);

  // Samples for the preview: recent real requests of the program, the built-in sample, and one without a Malayalam centre name.
  useEffect(() => {
    if (!tpl) return;
    let live = true;
    void supabase.from("requests").select(REQ_COLS).in("program_name", [tpl.program_name, `${tpl.program_name} (Private institution)`])
      .not("status", "in", "(Cancelled,Archived)").not("start_date", "is", null).order("start_date", { ascending: false }).limit(8)
      .then(async ({ data }) => { const on = await loadOnline(); if (live) { setReqs(markOnline((data ?? []) as unknown as (MsgRequest & { id: string })[], on)); setSample(""); } });
    return () => { live = false; };
  }, [tpl?.program_name]); // eslint-disable-line react-hooks/exhaustive-deps
  const ctx: MsgCtx = useMemo(() => {
    if (sample === "builtin") return SAMPLE;
    if (sample === "noml") return NO_ML;
    const r = reqs.find((x) => x.id === sample) ?? reqs[0];
    return r ? messageContext(r) : SAMPLE;
  }, [reqs, sample]);
  const samples = useMemo(() => [ctx, SAMPLE, ...reqs.slice(0, 5).map(messageContext)], [ctx, reqs]);
  const filled = fillMessage(body, ctx, lang, "");
  const unknown = problems(body).length;
  const marks = markerWarnings(body);
  const missing = [...new Set(filled.missing.filter((m) => !m.startsWith("Unknown tag")))];

  if (!canEd) return <div className="spg"><div className="pghd"><h1>Messages</h1></div><div className="card"><div className="sub">Messages are managed by the communication coordinator.</div></div></div>;

  // One write at a time: the pressed button shows it is working until the screen has the new state; an error is always shown.
  const run = async (fn: string, args: Record<string, unknown>, after?: (data: unknown) => { tpl: string; ver: string | null } | void, done?: string | ((data: unknown) => string), as = fn) => {
    setDoing(as); setNote(null); setFail(null);
    try {
      const { data, error } = await supabase.rpc(fn, args);
      if (error) { setFail(error.message || "That did not work. Try again."); return; }
      setConfirm(false);
      if (ver) setDrafts((d) => { const n = { ...d }; delete n[ver.id]; return n; });
      await load(after ? after(data) ?? undefined : undefined);
      if (done) setNote(typeof done === "string" ? done : done(data));
    } catch (e) {
      setFail((e as Error)?.message || "That did not work. Try again.");
    } finally { setDoing(""); setVerMenu(false); }
  };
  const save = () => ver && run("save_message_draft", { p_version: ver.id, p_body: body }, undefined, "Draft saved.");
  const doApprove = (makeActive: boolean) => ver && run("approve_message_version", { p_version: ver.id, p_body: body, p_make_active: makeActive }, undefined,
    !rolling ? `Approved. Cards for ${monthLabel(ver.period)} show it.` : makeActive || !tpl?.active_version ? `v${ver.version} is approved and active: new cards use it.` : `v${ver.version} is approved. New cards still use v${active?.version}.`, makeActive ? "approve" : "approve-only");
  const unapprove = () => ver && run("unapprove_message_version", { p_version: ver.id }, undefined, (n) =>
    !rolling ? `${monthLabel(ver.period)} is a draft again. Cards for that month show nothing.`
      : tpl?.active_version === ver.id ? (n ? `v${ver.version} is a draft again. v${n} is now the active version.` : `v${ver.version} is a draft again. No approved version is left: new cards get no message.`)
        : `v${ver.version} is a draft again. It no longer shows on any card.`);
  const makeActiveV = (v: Ver) => run("make_active_message_version", { p_version: v.id }, () => ({ tpl: v.template_id, ver: v.id }), `v${v.version} is now active: new cards use it.`, `active-${v.id}`);
  const setVersioning = (to: Versioning) => tpl && run("set_message_versioning", { p_template: tpl.id, p_versioning: to }, () => { setVConfirm(null); return { tpl: tpl.id, ver: null }; },
    to === "monthly" ? "Now monthly: each card uses the approved message of its program's month and year." : "Now rolling: new cards use the active version.");
  const pickVersioning = (to: Versioning) => {
    setVsMenu(null);
    if (!tpl || to === tpl.versioning) return setVConfirm(null);
    if (versOf(tpl.id).some((v) => v.status === "approved")) return setVConfirm(to);
    void setVersioning(to);
  };
  const newVersion = () => ver && run("new_message_version", { p_from: ver.id }, (id) => ({ tpl: ver.template_id, ver: String(id) }), "New draft started from this version.");
  const newMonth = () => {
    if (!tpl) return;
    const vs = versOf(tpl.id);
    const latest = [...vs].sort((a, b) => (b.period ?? "").localeCompare(a.period ?? ""))[0];
    const period = nextPeriod(vs.map((v) => v.period));
    setPicker(false);
    void run("create_message", { p_program: tpl.program_name, p_label: tpl.label_id, p_language: lang, p_versioning: "monthly", p_body: latest?.body ?? "", p_period: period },
      (id) => ({ tpl: tpl.id, ver: String(id) }), `${monthLabel(period)} started as a draft copy of ${latest ? monthLabel(latest.period) : "an empty message"}.`);
  };
  const create = () => {
    if (!adding?.program) return;
    const a = adding;
    setAdding(null); setPicker(false);
    void run("create_message", { p_program: a.program, p_label: a.label || null, p_language: a.language, p_versioning: a.versioning, p_body: "", p_period: a.versioning === "monthly" ? a.period : null },
      (id) => ({ tpl: "", ver: String(id) }), "New message started as a draft.");
  };

  const subline = !ver ? "Empty. Start with + New message or + New month." : ver.status === "draft"
    ? "Draft. Not shown on any card yet."
    : !rolling ? `Approved${ver.approved_by_name ? ` by ${ver.approved_by_name}` : ""}${ver.approved_at ? ` on ${day(ver.approved_at)}` : ""}. Cards for ${monthLabel(ver.period)} show it.`
      : tpl?.active_version === ver.id ? `Approved${ver.approved_by_name ? ` by ${ver.approved_by_name}` : ""}${ver.approved_at ? ` on ${day(ver.approved_at)}` : ""}. New cards use this version.`
        : active ? `Not the active version: new cards use v${active.version}.` : "No active version: new cards get no message.";
  const pillState = (r: Row | undefined) => r?.state ?? "";
  const curRow = rows.find((r) => (r.ver ? r.ver.id === sel?.ver : r.tpl.id === sel?.tpl));
  const shown = rows.filter((r) => (tab === "all" || (tab === "draft" ? r.draft : r.approved)) && `${r.group} ${r.label} ${r.lang}`.toLowerCase().includes(q.trim().toLowerCase()));
  const groups = [...new Set(shown.map((r) => r.group))];
  const unapproveBtn = <button type="button" className="o" disabled={busy} onClick={() => void unapprove()}>{doing === "unapprove_message_version" ? "Unapproving…" : "Unapprove"}</button>;
  const status = dirty ? "Unsaved changes" : readOnly && ver ? "Approved versions can't be edited." : "Saved";

  return (
    <div className="spg msgs">
      <div className="msgtop">
        <h1>Messages</h1>
        <div className="msgpills">
          <button type="button" className="msgpill" aria-haspopup="dialog" aria-expanded={picker} onClick={() => { setPicker(!picker); setVerMenu(false); }}>
            <span className="msgpl">{tpl ? messageName(tpl.program_name, vName(tpl.label_id), lang) : "Choose a message"}{tpl && !rolling && ver ? ` · ${monthLabel(ver.period)}` : ""}</span>
            <span className="msgps">{pillState(curRow)}</span><span aria-hidden="true">▾</span>
          </button>
          {rolling && ver && (
            <button type="button" className="msgpill msgvp" aria-haspopup="menu" aria-expanded={verMenu} onClick={() => { setVerMenu(!verMenu); setPicker(false); }}>
              v{ver.version} · {ver.id === tpl?.active_version ? "Active" : ver.status === "approved" ? "Approved" : "Draft"} <span aria-hidden="true">▾</span>
            </button>
          )}
        </div>
      </div>
      <div className="sub msgsl">{subline}{needs ? ` · ${needs} ${needs === 1 ? "message has" : "messages have"} a draft` : ""}
        {tpl && <>{" · "}<button type="button" className="msgvs" aria-haspopup="menu" aria-expanded={!!vsMenu} aria-label={`Versioning: ${VS_NAME[tpl.versioning]}`} disabled={busy}
          onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); setPicker(false); setVerMenu(false); setVsMenu(vsMenu ? null : { top: b.bottom + 4, left: Math.max(16, Math.min(b.left, window.innerWidth - 376)) }); }}>
          {doing === "set_message_versioning" ? "Saving…" : <>{VS_NAME[tpl.versioning]} <span aria-hidden="true">▾</span></>}</button></>}
      </div>
      {tpl && vConfirm && (
        <div className="msgvc">
            <div className="msgvw" role="alert">
              <span className="sub">{vConfirm === "monthly"
                ? "This message has approved versions. As monthly, each card uses the approved message of its program's month, so cards stop using the active version, and only the newest text becomes this month's message."
                : "This message has approved months. As rolling, cards use the version attached when they are Web updated, so no card shows these months any more."}</span>
              <span className="msgvwb">
                <button type="button" disabled={busy} onClick={() => void setVersioning(vConfirm)}>Change to {vConfirm}</button>
                <button type="button" className="o" onClick={() => setVConfirm(null)}>Cancel</button>
              </span>
            </div>
        </div>
      )}
      {note && <div className="sub msgnote" role="status">{note}</div>}
      {fail && !ver && <div className="sub msgerr" role="alert">{fail}</div>}

      {(picker || verMenu || vsMenu) && <div className="msgmk" onClick={() => { setPicker(false); setVerMenu(false); setVsMenu(null); }} />}
      {vsMenu && tpl && (
        <div className="msgvsm" role="menu" aria-label="Versioning" style={{ top: vsMenu.top, left: vsMenu.left }} onKeyDown={(e) => { if (e.key === "Escape") setVsMenu(null); }}>
          {(["rolling", "monthly"] as const).map((k) => (
            <button key={k} type="button" role="menuitemradio" aria-checked={tpl.versioning === k} autoFocus={tpl.versioning === k} className={tpl.versioning === k ? "on" : ""} onClick={() => pickVersioning(k)}>{VERSIONING[k]}</button>
          ))}
        </div>
      )}
      {picker && (
        <div className="msgpk" role="dialog" aria-label="Choose a message">
          <input type="search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search messages" />
          <div className="msgtabs" role="tablist">
            {([["all", "All"], ["draft", `Needs approval · ${needs}`], ["approved", "Approved"]] as const).map(([k, t]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{t}</button>
            ))}
          </div>
          <div className="msgrows">
            {groups.map((g) => (
              <div key={g}>
                <div className="msggh">{g}</div>
                {shown.filter((r) => r.group === g).map((r) => {
                  const on = curRow?.key === r.key;
                  return (
                    <button key={r.key} type="button" className={`msgrow${on ? " on" : ""}`} aria-current={on ? "true" : undefined} onClick={() => { pickRow(r); setPicker(false); setConfirm(false); setFail(null); setVConfirm(null); }}>
                      <span>{r.label}{r.lang ? <span className="sub"> · {r.lang}</span> : null}</span>
                      <span className="msgst">{r.draft ? <Ic n="clock" /> : null}{r.state}{on ? <Ic n="check" /> : null}</span>
                    </button>
                  );
                })}
              </div>
            ))}
            {!shown.length && <div className="sub msgempty">Nothing here.</div>}
          </div>
          {adding ? (
            <div className="msgadd">
              <label>Program<select value={adding.program} onChange={(e) => setAdding({ ...adding, program: e.target.value, label: "" })}><option value="">Choose…</option>{programs.map((p) => <option key={p}>{p}</option>)}</select></label>
              <label>Variant<select value={adding.label} onChange={(e) => setAdding({ ...adding, label: e.target.value })}><option value="">Whole program</option>{variants.filter((v) => programKey(v.program_name) === adding.program).map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
              <label>Language<select value={adding.language} onChange={(e) => setAdding({ ...adding, language: e.target.value })}>{LANGS.map((x) => <option key={x}>{x}</option>)}</select></label>
              <label>Versions<select value={adding.versioning} onChange={(e) => setAdding({ ...adding, versioning: e.target.value as Versioning })}><option value="rolling">{VERSIONING.rolling}</option><option value="monthly">{VERSIONING.monthly}</option></select></label>
              {adding.versioning === "monthly" && <label>First month<input type="month" value={adding.period} onChange={(e) => setAdding({ ...adding, period: e.target.value })} /></label>}
              <div className="msgaddb"><button type="button" disabled={!adding.program || busy} onClick={create}>Create</button><button type="button" className="o" onClick={() => setAdding(null)}>Cancel</button></div>
            </div>
          ) : (
            <div className="msgpkf">
              {tpl && !rolling && <button type="button" className="o" onClick={newMonth}>+ New month for {tpl.program_name} · {lang}</button>}
              <button type="button" className="o" onClick={() => setAdding({ program: tpl?.program_name ?? "", label: "", language: "Malayalam", versioning: "rolling", period: nextPeriod([]) })}>+ New message</button>
            </div>
          )}
        </div>
      )}
      {verMenu && tpl && (
        <div className="msgvm" role="menu" aria-label="Versions">
          {versOf(tpl.id).map((v) => (
            <div key={v.id} className={`msgvr${v.id === ver?.id ? " on" : ""}`}>
              <button type="button" role="menuitem" onClick={() => { setSel({ tpl: tpl.id, ver: v.id }); setVerMenu(false); setConfirm(false); setFail(null); }}>
                <b>v{v.version}</b><span className="sub">{v.id === tpl.active_version ? "Active" : v.status === "approved" ? `approved · ${day(v.approved_at)}` : "draft"}</span>
              </button>
              {v.status === "approved" && v.id !== tpl.active_version && <button type="button" className="lk2 msgma" disabled={busy} onClick={() => void makeActiveV(v)}>{doing === `active-${v.id}` ? "Making active…" : "Make active"}</button>}
            </div>
          ))}
        </div>
      )}

      {ver ? (
        <div className="msgbody">
          <section className="card msgcard" aria-label="Editor">
            <MessageEditor key={ver.id} body={body} lang={lang} samples={samples} readOnly={readOnly}
              onChange={(b) => setDrafts((d) => ({ ...d, [ver.id]: b }))}
              onLocked={() => setNote(rolling ? "Approved versions can't be edited. Start a new version to change the text." : "Approved messages can't be edited. Unapprove it to change the text.")} />
            <div className="sub msgchk">
              <span>{unknown ? <><Ic n="clock" />{unknown} {unknown === 1 ? "marker still needs" : "markers still need"} a tag</> : "All tags recognised"}</span>
              <span>{missing.length ? `Missing for this request: ${missing.join(", ")}` : "Complete for this request"}</span>
            </div>
            {marks.length > 0 && <ul className="sub msgmw" role="status">{marks.map((m) => <li key={m}><Ic n="clock" />{m}</li>)}</ul>}
          </section>
          <section className="card msgcard" aria-label="Preview">
            <div className="msgsm">
              <select aria-label="Sample request" value={sample || (reqs[0]?.id ?? "builtin")} onChange={(e) => setSample(e.target.value)}>
                {reqs.map((r) => { const c = messageContext(r); return <option key={r.id} value={r.id}>{c.centre || "Request"} · {dateRange(c.start, c.end, "English")}</option>; })}
                <option value="builtin">Sample: {SAMPLE.centre} · {dateRange(SAMPLE.start, SAMPLE.end, "English")}</option>
                <option value="noml">Sample without a Malayalam centre name</option>
              </select>
              <span className="sub">{lang}</span>
            </div>
            <WaPreview lines={filled.lines} title={(lang === "Malayalam" ? ctx.centreMl : ctx.centre) || ctx.centre || "Centre"} lang={lang} />
          </section>
        </div>
      ) : <div className="card"><div className="sub">No version yet.</div></div>}

      {ver && (
        <div className="msgact">
          <span className="sub">{status}</span>
          <div className="msgab">
            {confirm ? (
              rolling && tpl?.active_version ? <>
                <button type="button" disabled={busy} onClick={() => void doApprove(true)}>{doing === "approve" ? "Approving…" : "Approve and make active"}</button>
                <button type="button" className="o" disabled={busy} onClick={() => void doApprove(false)}>{doing === "approve-only" ? "Approving…" : "Approve only"}</button>
                <button type="button" className="o" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
              </> : <>
                <button type="button" disabled={busy} onClick={() => void doApprove(true)}>{doing === "approve" ? "Approving…" : "Approve"}</button>
                <button type="button" className="o" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
              </>
            ) : ver.status === "draft" ? <>
              <button type="button" className="o" disabled={busy || !dirty} onClick={() => void save()}>{doing === "save_message_draft" ? "Saving…" : "Save draft"}</button>
              <button type="button" disabled={busy || unknown > 0} title={unknown ? "Give every marker a tag first" : undefined} onClick={() => setConfirm(true)}>Approve</button>
            </> : rolling ? <>
              <button type="button" disabled={busy} onClick={() => void newVersion()}>{doing === "new_message_version" ? "Creating…" : "New version"}</button>
              {unapproveBtn}
            </> : unapproveBtn}
          </div>
          {fail && <div className="sub msgerr" role="alert">{fail}</div>}
        </div>
      )}
    </div>
  );
}

export default function MessagesPage() {
  return <Suspense fallback={null}><MessagesInner /></Suspense>;
}
