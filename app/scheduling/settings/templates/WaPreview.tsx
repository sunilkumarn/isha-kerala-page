"use client";

import type { ReactNode } from "react";
import type { Seg } from "@/lib/messageTags";

/* The filled message as it will look in a WhatsApp group: *bold*, _italic_, "> " quote lines, time and ticks.
   A value still missing shows as a red dashed gap named after its tag. */

const GAP = "\uE000", END = "\uE001";

function inline(text: string, gaps: string[], k: string): ReactNode[] {
  const out: ReactNode[] = [];
  const gapped = (s: string, kk: string) => s.split(new RegExp(`(${GAP}\\d+${END})`)).map((p, i) => {
    const m = new RegExp(`^${GAP}(\\d+)${END}$`).exec(p);
    return m ? <span key={`${kk}g${i}`} className="wagap">{gaps[Number(m[1])]}</span> : p;
  });
  let at = 0, n = 0;
  for (const m of text.matchAll(/\*([^*\n]+)\*|_([^_\n]+)_/g)) {
    if (m.index! > at) out.push(...gapped(text.slice(at, m.index), `${k}t${n}`));
    out.push(m[1] != null ? <b key={`${k}b${n}`}>{gapped(m[1], `${k}bb${n}`)}</b> : <i key={`${k}i${n}`}>{gapped(m[2], `${k}ii${n}`)}</i>);
    at = m.index! + m[0].length; n++;
  }
  if (at < text.length) out.push(...gapped(text.slice(at), `${k}e`));
  return out;
}

export default function WaPreview({ lines, title, lang }: { lines: Seg[][]; title: string; lang: string }) {
  const gaps: string[] = [];
  const rows = lines.map((l) => l.map((s) => ("t" in s ? s.t : s.missing ? `${GAP}${gaps.push(s.label) - 1}${END}` : s.value)).join(""));
  const blocks: ReactNode[] = [];
  rows.forEach((line, i) => {
    if (line.startsWith("> ")) blocks.push(<div key={i} className="waq">{inline(line.slice(2), gaps, `q${i}`)}</div>);
    else blocks.push(<div key={i} className="wal">{line ? inline(line, gaps, `l${i}`) : "\u00a0"}</div>);
  });
  return (
    <div className="wa" lang={lang === "Malayalam" ? "ml" : undefined}>
      <div className="wah"><span className="waav" aria-hidden="true">{title.slice(0, 1).toUpperCase()}</span><div><b>{title}</b><span>group</span></div></div>
      <div className="wabg">
        <div className="wab">
          {blocks}
          <div className="wat">9:41 <span aria-label="Read">✓✓</span></div>
        </div>
      </div>
    </div>
  );
}
