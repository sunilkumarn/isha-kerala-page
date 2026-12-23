"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { canTemplates } from "@/lib/scheduling";
import {
  LANGS, SAMPLE, TAGS, TAG_CHOICES, dateRange, fillMessage, fromMarked, langOf, messageContext, normalizeBody, pieces, problems, programKey, tagsInUse, tokenOf,
  variantFor, type MsgCtx, type MsgRequest, type Variant,
} from "@/lib/messageTags";
import { useMe } from "../../MeContext";
import { SetPage } from "../../SetPage";

/* Messages: one announcement message per program variant and language. One store (message_templates, sql/177); Save writes once. */

type Row = { id: string; program_name: string; label_id: string | null; language: string; body: string; updated_by_name: string | null; updated_at: string | null };
type Item = { key: string; id: string | null; program: string; label: string | null; language: string; body: string; by: string | null; at: string | null };
const keyOf = (program: string, label: string | null, language: string) => `${program}|${label ?? ""}|${language}`;
const REQ_COLS = "id, program_name, language, start_date, end_date, details, cities(name, name_ml), venues(name, name_ml, address, address_ml, pincode, google_maps_url)";

/* ---------- the editor: text with tag chips ---------- */

const chipHtml = (raw: string, type: string, text?: string) => {
  const def = TAGS[type];
  const label = type === "unknown" ? `? ${text ?? ""}` : def ? def.label : `{${type}}`;
  const cls = `mtag${type === "unknown" || !def ? " bad" : ""}${raw.endsWith("?}") ? " opt" : ""}`;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  return `<span class="${cls}" contenteditable="false" data-tok="${esc(raw)}" role="button" tabindex="0">${esc(label)}</span>`;
};
const toHtml = (body: string) => body.split("\n").map((line) => pieces(line).map((p) => ("t" in p ? p.t.replace(/&/g, "&amp;").replace(/</g, "&lt;") : chipHtml(p.tok.raw, p.tok.type, p.tok.text))).join("")).join("\n");
function serialize(el: Node): string {
  let out = "";
  el.childNodes.forEach((n) => {
    if (n.nodeType === 3) out += n.textContent ?? "";
    else if (n instanceof HTMLElement) {
      if (n.dataset.tok) out += n.dataset.tok;
      else if (n.tagName === "BR") out += "\n";
      else if (n.tagName === "DIV" || n.tagName === "P") out += (out && !out.endsWith("\n") ? "\n" : "") + serialize(n);
      else out += serialize(n);
    }
  });
  return out;
}

function Editor({ body, lang, samples, onChange }: { body: string; lang: string; samples: MsgCtx[]; onChange: (b: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const last = useRef<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; chip: HTMLElement | null; range: Range | null } | null>(null);
  // Re-draw only when the body changed from outside (another variant, a converted paste, a chip changed), so the caret stays put while typing.
  useEffect(() => {
    if (!el.current || last.current === body) return;
    el.current.innerHTML = toHtml(body);
    last.current = body;
  }, [body]);
  const commit = (b: string, redraw: boolean) => {
    if (redraw && el.current) {
      el.current.innerHTML = toHtml(b);
      const r = document.createRange(); r.selectNodeContents(el.current); r.collapse(false);
      const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(r);
    }
    last.current = b; onChange(b);
  };
  const onInput = () => {
    if (!el.current) return;
    const b = serialize(el.current);
    if (/#[^#\n]+#/.test(b)) commit(fromMarked(b, samples, lang), true);   // text between # marks turns into a tag
    else commit(b, false);
  };
  const onPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const t = e.clipboardData.getData("text/plain");
    document.execCommand("insertText", false, t);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") { e.preventDefault(); document.execCommand("insertText", false, "\n"); }
    if (e.key === "Escape") setMenu(null);
  };
  const onUp = () => {
    const s = window.getSelection();
    if (!s || s.isCollapsed || !el.current || !s.rangeCount) return;
    const r = s.getRangeAt(0);
    if (!el.current.contains(r.commonAncestorContainer) || !r.toString().trim() || r.toString().includes("\n")) return;
    const b = r.getBoundingClientRect();
    setMenu({ x: Math.min(b.left, window.innerWidth - 240), y: b.bottom + 6, chip: null, range: r.cloneRange() });
  };
  const onClick = (e: React.MouseEvent) => {
    const chip = (e.target as HTMLElement).closest?.(".mtag") as HTMLElement | null;
    if (!chip) return;
    const b = chip.getBoundingClientRect();
    setMenu({ x: Math.min(b.left, window.innerWidth - 240), y: b.bottom + 6, chip, range: null });
  };
  const pick = (type: string) => {
    if (!menu || !el.current) return;
    const def = TAGS[type];
    if (menu.range) {
      const text = menu.range.toString();
      const lng = langOf(lang);
      const param = (def.params ? def.params(text) : [undefined]).find((p) => samples.some((c) => def.render(c, lng, p).trim() === text.trim())) ?? (def.params ? def.params(text)[0] : undefined);
      const span = document.createElement("span");
      span.dataset.tok = tokenOf(type, param, !!def.optional);
      menu.range.deleteContents(); menu.range.insertNode(span);
    } else if (menu.chip) {
      const prev = menu.chip.dataset.tok ?? "";
      const text = /^\{unknown:/.test(prev) ? decodeURIComponent(prev.slice(9, -1)) : "";
      const param = def.params && text ? def.params(text)[0] : undefined;
      menu.chip.dataset.tok = tokenOf(type, param, prev.endsWith("?}") || !!def.optional);
    }
    setMenu(null); commit(serialize(el.current), true);
  };
  const toggleOpt = () => {
    if (!menu?.chip || !el.current) return;
    const t = menu.chip.dataset.tok ?? "";
    menu.chip.dataset.tok = t.endsWith("?}") ? `${t.slice(0, -2)}}` : `${t.slice(0, -1)}?}`;
    setMenu(null); commit(serialize(el.current), true);
  };
  const remove = () => {
    if (!menu?.chip || !el.current) return;
    menu.chip.remove(); setMenu(null); commit(serialize(el.current), true);
  };
  const chipTok = menu?.chip?.dataset.tok ?? "";
  return (
    <div className="msged">
      <div ref={el} className="msgta" contentEditable="plaintext-only" suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="Message"
        lang={lang === "Malayalam" ? "ml" : undefined} spellCheck={false}
        onInput={onInput} onPaste={onPaste} onKeyDown={onKey} onMouseUp={onUp} onKeyUp={(e) => { if (e.shiftKey) onUp(); }} onClick={onClick} />
      {menu && (
        <>
          <div className="msgmk" onClick={() => setMenu(null)} />
          <div className="msgmenu" role="menu" style={{ left: menu.x, top: menu.y }}>
            <div className="msgmt">{menu.chip ? "Tag type" : "Make this a tag"}</div>
            {TAG_CHOICES.map((c) => <button key={c.type} type="button" role="menuitem" className={`sm${chipTok.startsWith(`{${c.type}`) ? " on" : ""}`} onClick={() => pick(c.type)}>{c.label}</button>)}
            {menu.chip && <>
              <button type="button" role="menuitemcheckbox" aria-checked={chipTok.endsWith("?}")} className="sm" onClick={toggleOpt}>{chipTok.endsWith("?}") ? "✓ " : ""}Hide the line when empty</button>
              <button type="button" role="menuitem" className="sm msgrm" onClick={remove}>Remove tag</button>
            </>}
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- the page ---------- */

function MessagesInner() {
  const me = useMe();
  const canEd = canTemplates(me);
  const sp = useSearchParams();
  const [rows, setRows] = useState<Row[]>([]);
  const [programs, setPrograms] = useState<string[]>([]);
  const [variants, setVariants] = useState<Variant[]>([]);
  const [extra, setExtra] = useState<Item[]>([]);      // variants added here, not saved yet
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sel, setSel] = useState("");
  const [adding, setAdding] = useState<{ program: string; label: string; language: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reqs, setReqs] = useState<(MsgRequest & { id: string })[]>([]);
  const [sampleId, setSampleId] = useState("");
  const [converted, setConverted] = useState(0);

  const load = useCallback(async () => {
    const [t, p, v] = await Promise.all([
      supabase.from("message_templates").select("id, program_name, label_id, language, body, updated_by_name, updated_at").eq("active", true).order("program_name"),
      supabase.from("program_setup").select("name").eq("active", true).order("name"),
      supabase.from("plan_labels").select("id, program_name, days, language, label").not("program_name", "is", null).order("label"),
    ]);
    const err = t.error ?? p.error ?? v.error;
    if (err) setMsg(err.message);
    const got = (t.data ?? []) as Row[];
    setRows(got);
    // Messages written with the earlier placeholder names ({url}, {centre}, {date}, ...) open with today's tags; Save keeps them.
    const conv: Record<string, string> = {};
    got.forEach((r) => { const b = normalizeBody(r.body ?? ""); if (b !== (r.body ?? "")) conv[keyOf(r.program_name, r.label_id, langOf(r.language))] = b; });
    setConverted(Object.keys(conv).length);
    setDrafts((d) => ({ ...conv, ...d }));
    setPrograms(((p.data ?? []) as { name: string }[]).map((x) => x.name));
    setVariants((v.data ?? []) as Variant[]);
  }, []);
  useEffect(() => { if (canEd) void load(); }, [canEd, load]);

  const vName = useCallback((id: string | null) => (id ? variants.find((v) => v.id === id)?.label ?? "Variant" : "Whole program"), [variants]);
  const items: Item[] = useMemo(() => {
    const saved = rows.map((r) => ({ key: keyOf(r.program_name, r.label_id, langOf(r.language)), id: r.id, program: r.program_name, label: r.label_id, language: langOf(r.language), body: r.body ?? "", by: r.updated_by_name, at: r.updated_at }));
    return [...saved, ...extra.filter((e) => !saved.some((s) => s.key === e.key))]
      .sort((a, b) => a.program.localeCompare(b.program) || Number(!!a.label) - Number(!!b.label) || vName(a.label).localeCompare(vName(b.label)) || a.language.localeCompare(b.language));
  }, [rows, extra, vName]);
  const groups = useMemo(() => { const g = new Map<string, Item[]>(); items.forEach((i) => g.set(i.program, [...(g.get(i.program) ?? []), i])); return [...g]; }, [items]);
  const bodyOf = (i: Item) => drafts[i.key] ?? i.body;
  const dirty = items.filter((i) => drafts[i.key] !== undefined && drafts[i.key] !== i.body);

  // A link from a request's card (?program=&variant=&lang=) opens that message; otherwise the first one.
  useEffect(() => {
    if (sel || !items.length) return;
    const k = keyOf(sp.get("program") ?? "", sp.get("variant") || null, langOf(sp.get("lang")));
    setSel(items.some((i) => i.key === k) ? k : items[0].key);
  }, [items, sel, sp]);
  const cur = items.find((i) => i.key === sel) ?? null;

  // Sample requests for the preview: recent real requests of this variant, else the built-in sample.
  useEffect(() => {
    if (!cur) return;
    let live = true;
    void supabase.from("requests").select(REQ_COLS).in("program_name", [cur.program, `${cur.program} (Private institution)`])
      .not("status", "in", "(Cancelled,Archived)").order("start_date", { ascending: false, nullsFirst: false }).limit(25)
      .then(({ data }) => {
        if (!live) return;
        const all = ((data ?? []) as unknown as (MsgRequest & { id: string })[]).filter((r) => !!r.start_date && ((variantFor(r, variants)?.id ?? null) === cur.label || !cur.label));
        setReqs(all.slice(0, 10)); setSampleId("");
      });
    return () => { live = false; };
  }, [cur?.program, cur?.label, variants]); // eslint-disable-line react-hooks/exhaustive-deps
  const sampleCtx: MsgCtx = useMemo(() => {
    const r = reqs.find((x) => x.id === sampleId) ?? (sampleId === "builtin" ? null : reqs[0]);
    return r ? messageContext(r) : SAMPLE;
  }, [reqs, sampleId]);
  const samples = useMemo(() => [sampleCtx, SAMPLE, ...reqs.slice(0, 5).map(messageContext)], [sampleCtx, reqs]);

  if (!canEd) return <SetPage title="Messages" sub="One message per program variant and language."><div className="card"><div className="sub">Messages are managed by the communication coordinator.</div></div></SetPage>;

  const body = cur ? bodyOf(cur) : "";
  const filled = cur ? fillMessage(body, sampleCtx, cur.language, "\u2003\u2003") : null;
  const probs = cur ? problems(body) : [];
  const allProbs = dirty.flatMap((i) => problems(bodyOf(i)).map((p) => `${i.program} · ${vName(i.label)} · ${i.language}: ${p}`));

  const save = async () => {
    if (!dirty.length) return;
    if (allProbs.length) return setMsg(`Fix these before saving: ${allProbs.join(" ")}`);
    setBusy(true); setMsg(null);
    const { error } = await supabase.rpc("save_message_variants", { p_items: dirty.map((i) => ({ id: i.id, program_name: i.program, label_id: i.label, language: i.language, body: bodyOf(i), active: true })) });
    setBusy(false);
    if (error) return setMsg(error.message);
    setDrafts({}); setExtra([]); setConverted(0); setMsg("Saved."); void load();
  };
  const add = () => {
    if (!adding?.program) return;
    const it: Item = { key: keyOf(adding.program, adding.label || null, adding.language), id: null, program: adding.program, label: adding.label || null, language: adding.language, body: "", by: null, at: null };
    if (!items.some((i) => i.key === it.key)) setExtra((x) => [...x, it]);
    setSel(it.key); setAdding(null);
  };
  const sampleLabel = (c: MsgCtx) => [c.centre || "Sample", dateRange(c.start, c.end, "English", "words")].filter(Boolean).join(" · ");
  const status = (i: Item) => (bodyOf(i).trim() ? "Ready" : "Empty");

  return (
    <SetPage title="Messages" sub="One message per program variant and language.">
      <div className="msgsv">
        {dirty.length > 0 && <span className="sub">Unsaved changes</span>}
        <button type="button" disabled={busy || !dirty.length} onClick={save}>{busy ? "Saving…" : "Save"}</button>
      </div>
      {msg && <div className="sub" role="status">{msg}</div>}
      {converted > 0 && dirty.length > 0 && <div className="sub" role="note">{converted === 1 ? "One message was" : `${converted} messages were`} updated to the current tag names. Save to keep the change.</div>}
      <div className="msgg">
        <nav className="msgl" aria-label="Messages">
          <label className="msgpk"><span className="sub">Message</span>
            <select value={sel} onChange={(e) => setSel(e.target.value)}>
              {groups.map(([p, l]) => <optgroup key={p} label={p}>{l.map((i) => <option key={i.key} value={i.key}>{vName(i.label)} · {i.language} — {status(i)}</option>)}</optgroup>)}
            </select>
          </label>
          <div className="msgls">
            {groups.map(([p, l]) => (
              <div key={p} className="msggp">
                <div className="msggh">{p}</div>
                {l.map((i) => (
                  <button key={i.key} type="button" className={`msgit${i.key === sel ? " on" : ""}`} aria-current={i.key === sel ? "true" : undefined} onClick={() => setSel(i.key)}>
                    <span>{vName(i.label)} · {i.language}</span><span className="msgst">{status(i)}{drafts[i.key] !== undefined && drafts[i.key] !== i.body ? " · edited" : ""}</span>
                  </button>
                ))}
              </div>
            ))}
            {!items.length && <div className="sub">No messages yet.</div>}
          </div>
          {adding ? (
            <div className="msgadd">
              <label>Program<select value={adding.program} onChange={(e) => setAdding({ ...adding, program: e.target.value, label: "" })}><option value="">Choose…</option>{programs.map((p) => <option key={p}>{p}</option>)}</select></label>
              <label>Variant<select value={adding.label} onChange={(e) => setAdding({ ...adding, label: e.target.value })}><option value="">Whole program</option>{variants.filter((v) => programKey(v.program_name) === adding.program).map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>
              <label>Language<select value={adding.language} onChange={(e) => setAdding({ ...adding, language: e.target.value })}>{LANGS.map((l) => <option key={l}>{l}</option>)}</select></label>
              <div className="acts"><button type="button" className="sm" disabled={!adding.program} onClick={add}>Add</button><button type="button" className="sm o" onClick={() => setAdding(null)}>Cancel</button></div>
            </div>
          ) : <button type="button" className="sm o msgnew" onClick={() => setAdding({ program: cur?.program ?? "", label: "", language: "Malayalam" })}>+ Add variant</button>}
        </nav>

        {cur ? (
          <>
            <section className="msgc" aria-label="Editor">
              <div className="msgch"><b>{cur.program}</b><span className="sub">{vName(cur.label)} · {cur.language}</span></div>
              <Editor body={body} lang={cur.language} samples={samples} onChange={(b) => setDrafts((d) => ({ ...d, [cur.key]: b }))} />
              <div className="sub msghint">Paste the message with each detail between # marks (for example #January#): it becomes a tag. Or select text and choose “Make this a tag”.</div>
              <div className="sub msgiu">Tags in use: {tagsInUse(body).length ? tagsInUse(body).map((t) => <span key={t} className={`mtag${TAGS[t] ? "" : " bad"}`}>{TAGS[t]?.label ?? `{${t}}`}</span>) : "none"}</div>
              {probs.length > 0 && <ul className="msgpb" role="alert">{probs.map((p) => <li key={p}>{p}</li>)}</ul>}
              {cur.by && <div className="sub">Last saved by {cur.by}{cur.at ? ` · ${new Date(cur.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : ""}</div>}
            </section>
            <section className="msgp" aria-label="Preview">
              <label className="msgsm"><span className="sub">Using</span>
                <select value={sampleId || (reqs[0]?.id ?? "builtin")} onChange={(e) => setSampleId(e.target.value)}>
                  {reqs.map((r) => <option key={r.id} value={r.id}>{sampleLabel(messageContext(r))}</option>)}
                  <option value="builtin">{sampleLabel(SAMPLE)} (sample)</option>
                </select>
              </label>
              <div className="msgpv" lang={cur.language === "Malayalam" ? "ml" : undefined}>
                {filled && filled.lines.map((l, i) => (
                  <div key={i} className="msgln">{l.length ? l.map((s, j) => ("t" in s ? <span key={j}>{s.t}</span> : <span key={j} className={s.missing ? "msggap" : "msgval"} title={s.missing ? `${s.label}: no value yet` : s.label}>{s.value}</span>)) : "\u00a0"}</div>
                ))}
              </div>
              {filled && !filled.ready && <div className="sub">Not shown on requests until every tag has a value. Empty here: {[...new Set(filled.missing)].join(", ")}.</div>}
            </section>
          </>
        ) : <section className="msgc"><div className="sub">Choose a message, or add a variant.</div></section>}
      </div>
    </SetPage>
  );
}

export default function MessagesPage() {
  return <Suspense fallback={null}><MessagesInner /></Suspense>;
}
