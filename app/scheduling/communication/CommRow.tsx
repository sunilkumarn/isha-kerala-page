"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { downloadUrl } from "@/lib/messageVersions";
import { Ic } from "../Icons";

/* One request on the Communication page: date, centre and program with ONE quiet status line, and the actions on the right
   (Creative menu, Copy message, Mark delivered for programs that track delivery). Phones: a compact card with a 2-column action grid
   and a bottom sheet for the Creative menu. Nothing here blocks Copy message or Mark delivered on the creative. */

export type CreativeLink = { name: string; url: string };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ymd = (d: string) => d.split("-").map(Number);
const wd = (d: string) => { const [y, m, dd] = ymd(d); return DAY[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]; };

/** "27 Dec" over "Sun"; a range "23-29 Dec" over "Wed-Tue" (across months "30 Dec-5 Jan"). */
export function dateLines(start: string | null, end: string | null): [string, string] {
  if (!start) return ["Date to be decided", ""];
  const e = end && end > start ? end : start;
  const [, m1, d1] = ymd(start), [, m2, d2] = ymd(e);
  if (e === start) return [`${d1} ${MON[m1 - 1]}`, wd(start)];
  return [m1 === m2 ? `${d1}-${d2} ${MON[m1 - 1]}` : `${d1} ${MON[m1 - 1]}-${d2} ${MON[m2 - 1]}`, `${wd(start)}-${wd(e)}`];
}

/* ---------- copy or share the creative's image (client only, on tap) ---------- */

const canCopyImage = () => typeof window !== "undefined" && typeof ClipboardItem !== "undefined" && !!navigator.clipboard?.write;
const canShareFiles = () => {
  try {
    return typeof window !== "undefined" && !!navigator.canShare && window.matchMedia("(pointer: coarse)").matches
      && navigator.canShare({ files: [new File([new Uint8Array([0])], "x.png", { type: "image/png" })] });
  } catch { return false; }
};
/** The creative as a blob, through our server (a browser cannot read a Google Drive file from this page itself). */
async function fetchCreative(url: string): Promise<Blob> {
  const s = await supabase.auth.getSession();
  const res = await fetch(`/api/creative-file?u=${encodeURIComponent(url)}`, { headers: { Authorization: `Bearer ${s.data.session?.access_token ?? ""}` } });
  if (!res.ok) throw new Error("fetch");
  return res.blob();
}
/** Any image as PNG (the clipboard takes PNG only): a JPEG is drawn on a canvas and exported. */
async function asPng(b: Blob): Promise<Blob> {
  if (b.type === "image/png") return b;
  const img = await createImageBitmap(b);
  const c = document.createElement("canvas");
  c.width = img.width; c.height = img.height;
  c.getContext("2d")!.drawImage(img, 0, 0);
  return new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error("png"))), "image/png"));
}

function CreativeMenu({ links, sheet }: { links: CreativeLink[]; sheet: boolean }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<Record<number, string>>({});
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const share = canShareFiles(), copy = !share && canCopyImage();
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    pop.current?.querySelector<HTMLElement>("a,button")?.focus();
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);
  const flash = (i: number, t: string) => { setNote((n) => ({ ...n, [i]: t })); setTimeout(() => setNote((n) => { const x = { ...n }; delete x[i]; return x; }), 2000); };
  const doCopy = (i: number, url: string) => {
    try {
      // the promise goes straight into the ClipboardItem, inside the tap, so the browser keeps it as the person's own action
      void navigator.clipboard.write([new ClipboardItem({ "image/png": fetchCreative(url).then(asPng) })])
        .then(() => flash(i, "Image copied"), () => flash(i, "Couldn't copy, use Download"));
    } catch { flash(i, "Couldn't copy, use Download"); }
  };
  const doShare = async (i: number, l: CreativeLink) => {
    try {
      const b = await fetchCreative(l.url);
      const ext = (b.type.split("/")[1] || "png").replace("jpeg", "jpg");
      const file = new File([b], `${(l.name || "creative").replace(/[^\w-]+/g, "-")}.${ext}`, { type: b.type });
      if (!navigator.canShare?.({ files: [file] })) return flash(i, "Couldn't share, use Download");
      await navigator.share({ files: [file] });
    } catch (e) { if ((e as Error)?.name !== "AbortError") flash(i, "Couldn't share, use Download"); }
  };
  const toggle = () => {
    if (!open && btn.current && !sheet) { const r = btn.current.getBoundingClientRect(); setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) }); }
    setOpen(!open);
  };
  return (
    <>
      <button ref={btn} type="button" className="cma cmcre" aria-haspopup="menu" aria-expanded={open} onClick={toggle}><Ic n="image" /><span>Creative</span><Ic n="down" /></button>
      {open && sheet && <div className="cmsk" onClick={() => setOpen(false)} />}
      {open && (
        <div ref={pop} className={sheet ? "cmpop cmsheet" : "cmpop"} role="menu" aria-label="Creative" style={sheet || !pos ? undefined : { top: pos.top, right: pos.right }}>
          {links.map((l, i) => (
            <div key={i} className="cmpg">
              {links.length > 1 && <div className="cmpt">{l.name || `Creative ${i + 1}`}</div>}
              <a role="menuitem" href={l.url} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}><Ic n="eye" />View</a>
              {share && <button type="button" role="menuitem" onClick={() => void doShare(i, l)}><Ic n="share" />{note[i] ?? "Share"}</button>}
              {copy && <button type="button" role="menuitem" onClick={() => doCopy(i, l.url)}><Ic n={note[i] === "Image copied" ? "check" : "image"} />{note[i] ?? "Copy image"}</button>}
              <a role="menuitem" href={downloadUrl(l.url)} target="_blank" rel="noopener noreferrer" download onClick={() => setOpen(false)}><Ic n="download" />Download</a>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export type CommRowProps = {
  id: string; stripe: string; centre: string; program: string; meta: string; start: string | null; end: string | null;
  status: (string | { clock: true; text: string })[]; links: CreativeLink[]; text: string; tracked: boolean; delivered: boolean;
  busy: boolean; open: boolean; onToggle: () => void; onDeliver: () => void; onUndo: () => void; phone: boolean; children?: React.ReactNode;
};

export default function CommRow(p: CommRowProps) {
  const [copied, setCopied] = useState(false);
  const [d1, d2] = dateLines(p.start, p.end);
  const copyMsg = () => {
    try { void navigator.clipboard.writeText(p.text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); } catch { /* no clipboard */ }
  };
  const status = p.status.map((x, i) => (typeof x === "string" ? <span key={i}>{x}</span> : <span key={i} className="cmck"><Ic n="clock" />{x.text}</span>));
  return (
    <div className={`rq cmp cmrow ${p.stripe}${p.open ? " sel" : ""}`}>
      <div className="cmgrid">
        <div className="cmdate"><b>{d1}</b>{d2 && <span>{d2}</span>}</div>
        <div className="cmmid" role="button" tabIndex={0} aria-expanded={p.open} onClick={p.onToggle} onKeyDown={(e) => { if (e.key === "Enter") p.onToggle(); }}>
          <div className="cmc"><b>{p.centre}</b><span className="cmdp">{d1}{d2 ? ` · ${d2}` : ""}</span></div>
          <div className="cmpr"><i aria-hidden="true" />{p.program}{p.meta ? <span> · {p.meta}</span> : null}</div>
          <div className="cmsl">{status.flatMap((s, i) => (i ? [<span key={`d${i}`} aria-hidden="true"> · </span>, s] : [s]))}</div>
        </div>
        {(p.text || p.links.length > 0 || p.delivered) && (
          <div className={`cmact${p.links.length ? "" : " one"}`}>
            {p.text && (
              <button type="button" className="cma" onClick={copyMsg}>
                <Ic n={copied ? "check" : "copy"} />{copied ? <span>Copied</span> : <><span className="lw">Copy message</span><span className="ln">Copy</span></>}
              </button>
            )}
            {p.links.length > 0 && <CreativeMenu links={p.links} sheet={p.phone} />}
            {p.tracked && !p.delivered && p.text && (
              <button type="button" className="cma cmdel" disabled={p.busy} onClick={p.onDeliver}><Ic n="check" /><span className="lw">Mark delivered</span><span className="ln">Delivered</span></button>
            )}
            {p.delivered && <button type="button" className="cma cmundo" disabled={p.busy} onClick={p.onUndo}>Undo</button>}
          </div>
        )}
      </div>
      {p.children}
    </div>
  );
}
