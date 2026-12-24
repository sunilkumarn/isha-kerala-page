"use client";

import type { ReactNode } from "react";
import { waFormat, type WaNode } from "@/lib/waFormat";

/* A filled message drawn with WhatsApp's formatting (lib/waFormat): the one renderer for the Messages preview and the request card.
   A missing value travels in the text as \uE000<n>\uE001 and is drawn as a red dashed gap named after its tag. */

export const GAP = "\uE000", GAP_END = "\uE001";
const GAP_RE = new RegExp(`(${GAP}\\d+${GAP_END})`);

function nodes(list: WaNode[], gaps: string[], k: string): ReactNode[] {
  return list.flatMap((n, i): ReactNode[] => {
    const kk = `${k}.${i}`;
    if (typeof n === "string") {
      return n.split(GAP_RE).map((p, j) => {
        const m = new RegExp(`^${GAP}(\\d+)${GAP_END}$`).exec(p);
        return m ? <span key={`${kk}g${j}`} className="wagap">{gaps[Number(m[1])]}</span> : p;
      });
    }
    const inner = nodes(n.c, gaps, kk);
    if (n.k === "b") return [<b key={kk}>{inner}</b>];
    if (n.k === "i") return [<i key={kk}>{inner}</i>];
    if (n.k === "s") return [<s key={kk}>{inner}</s>];
    return [<code key={kk}>{inner}</code>];
  });
}

export default function WaText({ text, gaps = [] }: { text: string; gaps?: string[] }) {
  return <>{waFormat(text).map((l, i) => (l.quote
    ? <div key={i} className="waq">{nodes(l.nodes, gaps, `q${i}`)}</div>
    : <div key={i} className="wal">{l.nodes.length ? nodes(l.nodes, gaps, `l${i}`) : "\u00a0"}</div>))}</>;
}
