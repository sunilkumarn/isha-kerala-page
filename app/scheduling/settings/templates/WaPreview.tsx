"use client";

import type { Seg } from "@/lib/messageTags";
import WaText, { GAP, GAP_END } from "../../WaText";

/* The filled message as it will look in a WhatsApp group: the same formatter as the request card (WaText, lib/waFormat),
   time and ticks. Values are filled first, then formatted; a missing value is a red dashed gap named after its tag. */

export default function WaPreview({ lines, title, lang }: { lines: Seg[][]; title: string; lang: string }) {
  const gaps: string[] = [];
  const text = lines.map((l) => l.map((s) => ("t" in s ? s.t : s.missing ? `${GAP}${gaps.push(s.label) - 1}${GAP_END}` : s.value)).join("")).join("\n");
  return (
    <div className="wa" lang={lang === "Malayalam" ? "ml" : undefined}>
      <div className="wah"><span className="waav" aria-hidden="true">{title.slice(0, 1).toUpperCase()}</span><div><b>{title}</b><span>group</span></div></div>
      <div className="wabg">
        <div className="wab">
          <WaText text={text} gaps={gaps} />
          <div className="wat">9:41 <span aria-label="Read">✓✓</span></div>
        </div>
      </div>
    </div>
  );
}
