"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { TAGS, TAG_CHOICES, fromMarked, langOf, pieces, tokenOf, type MsgCtx } from "@/lib/messageTags";

/* The message editor: text with tags shown as chips. Paste text with #marks# and they become chips; select text for the tag bar;
   tap a chip to change its type or remove it; "+ Insert tag" adds one at the caret. Everything stays here until Save. */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const chipHtml = (raw: string, type: string, text?: string) => {
  const def = TAGS[type];
  const label = type === "unknown" ? text ?? "" : def ? def.label : `{${type}}`;
  return `<span class="mtag${type === "unknown" || !def ? " bad" : ""}" contenteditable="false" data-tok="${esc(raw)}" role="button" tabindex="0" title="${type === "unknown" || !def ? "Needs a tag type" : "Tag"}">${esc(label)}</span>`;
};
export const toHtml = (body: string) => body.split("\n").map((line) => pieces(line).map((p) => ("t" in p ? esc(p.t) : chipHtml(p.tok.raw, p.tok.type, p.tok.text))).join("")).join("\n");
export function serialize(el: Node): string {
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
/** A menu placed under (or above) an anchor, kept inside the screen; it scrolls instead of being cut off. */
const place = (r: DOMRect, w = 240, h = 320) => {
  const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
  const below = window.innerHeight - r.bottom - 12;
  return below >= Math.min(h, 200) ? { left, top: r.bottom + 6, maxHeight: Math.min(h, below) } : { left, bottom: window.innerHeight - r.top + 6, maxHeight: Math.min(h, r.top - 12) };
};

export default function MessageEditor({ body, lang, samples, readOnly, onChange, onLocked }: {
  body: string; lang: string; samples: MsgCtx[]; readOnly: boolean; onChange: (b: string) => void; onLocked: () => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const last = useRef<string | null>(null);
  const caret = useRef<Range | null>(null);
  const [bar, setBar] = useState<{ top: number; left: number; range: Range } | null>(null);
  const [chip, setChip] = useState<{ pos: ReturnType<typeof place>; tok: string } | null>(null);
  const chipEl = useRef<HTMLElement | null>(null);   // the chip being changed (a DOM node, kept out of state)
  const [ins, setIns] = useState<ReturnType<typeof place> | null>(null);
  const insBtn = useRef<HTMLButtonElement>(null);

  // Re-draw only when the body changed from outside (another message, a converted paste, a chip), so the caret stays while typing.
  useLayoutEffect(() => {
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
  const remember = () => {
    const s = window.getSelection();
    if (s && s.rangeCount && el.current?.contains(s.getRangeAt(0).commonAncestorContainer)) caret.current = s.getRangeAt(0).cloneRange();
  };
  const onInput = () => {
    if (!el.current) return;
    const b = serialize(el.current);
    if (/#[^#\n]+#/.test(b)) commit(fromMarked(b, samples, lang), true);   // text between # marks becomes a tag
    else commit(b, false);
  };
  const onPaste = (e: React.ClipboardEvent) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") { e.preventDefault(); document.execCommand("insertText", false, "\n"); }
    if (e.key === "Escape") { setBar(null); setChip(null); setIns(null); }
  };
  const onSelect = () => {
    remember();
    if (readOnly) return;
    const s = window.getSelection();
    if (!s || s.isCollapsed || !el.current || !s.rangeCount) { setBar(null); return; }
    const r = s.getRangeAt(0);
    const t = r.toString();
    if (!el.current.contains(r.commonAncestorContainer) || !t.trim() || t.includes("\n")) { setBar(null); return; }
    const b = r.getBoundingClientRect();
    setBar({ top: b.top > 60 ? b.top - 48 : b.bottom + 8, left: Math.max(8, Math.min(b.left, window.innerWidth - 328)), range: r.cloneRange() });
  };
  const onClick = (e: React.MouseEvent) => {
    if (readOnly) { onLocked(); return; }
    const c = (e.target as HTMLElement).closest?.(".mtag") as HTMLElement | null;
    if (c) { chipEl.current = c; setChip({ pos: place(c.getBoundingClientRect()), tok: c.dataset.tok ?? "" }); }
  };
  const paramFor = (type: string, text: string) => {
    const def = TAGS[type], l = langOf(lang);
    const opts = def.params ? def.params(text) : [undefined];
    return opts.find((p) => text && samples.some((c) => def.render(c, l, p).trim() === text.trim())) ?? opts[0];
  };
  const tagSelection = (type: string) => {
    if (!bar || !el.current) return;
    const span = document.createElement("span");
    span.dataset.tok = tokenOf(type, paramFor(type, bar.range.toString()));
    bar.range.deleteContents(); bar.range.insertNode(span);
    setBar(null); commit(serialize(el.current), true);
  };
  const retype = (type: string) => {
    const c = chipEl.current;
    if (!c || !el.current) return;
    const prev = c.dataset.tok ?? "";
    const text = /^\{unknown:/.test(prev) ? decodeURIComponent(prev.slice(9, -1)) : "";
    c.dataset.tok = tokenOf(type, paramFor(type, text), prev.endsWith("?}"));
    setChip(null); commit(serialize(el.current), true);
  };
  const removeChip = () => { if (!chipEl.current || !el.current) return; chipEl.current.remove(); setChip(null); commit(serialize(el.current), true); };
  const insert = (type: string) => {
    if (!el.current) return;
    const span = document.createElement("span");
    span.dataset.tok = tokenOf(type);
    const r = caret.current && el.current.contains(caret.current.commonAncestorContainer) ? caret.current : (() => { const x = document.createRange(); x.selectNodeContents(el.current!); x.collapse(false); return x; })();
    r.deleteContents(); r.insertNode(span);
    setIns(null); commit(serialize(el.current), true);
  };
  const tok = chip?.tok ?? "";

  return (
    <div className="msged">
      {!readOnly && (
        <div className="msgeh">
          <span className="sub">Paste the message with each detail between # marks, or select text to make it a tag.</span>
          <button ref={insBtn} type="button" className="sm o msgins" aria-haspopup="menu" aria-expanded={!!ins}
            onMouseDown={(e) => e.preventDefault()} onClick={() => setIns(ins ? null : place(insBtn.current!.getBoundingClientRect()))}>+ Insert tag ▾</button>
        </div>
      )}
      <div ref={el} className={`msgta${readOnly ? " ro" : ""}`} contentEditable={readOnly ? false : "plaintext-only"} suppressContentEditableWarning
        role="textbox" aria-multiline="true" aria-readonly={readOnly} aria-label="Message" tabIndex={0} lang={lang === "Malayalam" ? "ml" : undefined} spellCheck={false}
        onInput={onInput} onPaste={onPaste} onKeyDown={onKey} onMouseUp={onSelect} onKeyUp={onSelect} onTouchEnd={() => setTimeout(onSelect, 0)} onClick={onClick} />
      {bar && (
        <div className="msgbar" role="toolbar" aria-label="Make this a tag" style={{ top: bar.top, left: bar.left }} onMouseDown={(e) => e.preventDefault()}>
          <span className="sub">Tag:</span>
          {TAG_CHOICES.filter((c) => c.type !== "optional").map((c) => <button key={c.type} type="button" className="sm" onClick={() => tagSelection(c.type)}>{c.label}</button>)}
        </div>
      )}
      {(chip || ins) && <div className="msgmk" onClick={() => { setChip(null); setIns(null); }} />}
      {chip && (
        <div className="msgmenu" role="menu" style={chip.pos}>
          <div className="msgmt">Tag type</div>
          {TAG_CHOICES.map((c) => <button key={c.type} type="button" role="menuitem" className={`sm${tok.startsWith(`{${c.type}`) ? " on" : ""}`} onClick={() => retype(c.type)}>{c.label}</button>)}
          <button type="button" role="menuitem" className="sm msgrm" onClick={removeChip}>Remove tag</button>
        </div>
      )}
      {ins && (
        <div className="msgmenu" role="menu" style={ins} onMouseDown={(e) => e.preventDefault()}>
          {TAG_CHOICES.map((c) => <button key={c.type} type="button" role="menuitem" className="sm" onClick={() => insert(c.type)}>{c.label}</button>)}
        </div>
      )}
    </div>
  );
}
