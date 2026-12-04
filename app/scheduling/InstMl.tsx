"use client";

import { useState } from "react";
import { Ic } from "./Icons";

/** A private institution is the venue. The sender gives its name and address in Malayalam on the request, and the creative team copies them from here. */
export default function InstMl({ inst }: { inst: Record<string, string> | null }) {
  const [copied, setCopied] = useState("");
  if (!inst) return null;
  const copy = (t: string, k: string) => { try { navigator.clipboard.writeText(t).then(() => { setCopied(k); setTimeout(() => setCopied(""), 1500); }, () => {}); } catch { /* ignore */ } };
  const row = (label: string, en: string | undefined, ml: string | undefined, k: string) => (
    <div className="vmr">
      <span className="k">{label}</span>
      <div className="vmv">
        {ml ? <span className="vml1" lang="ml">{ml}<button type="button" className="cpi" title="Copy" aria-label="Copy" onClick={() => copy(ml, k)}><Ic n={copied === k ? "check" : "copy"} /></button></span> : <span className="vmn">Malayalam not added</span>}
        {en ? <span className="vme">{en}</span> : null}
      </div>
    </div>
  );
  return (
    <div className="pn vml">
      <div className="vmh">
        <b>Venue in Malayalam</b>
        <span className={`stc ${inst.inml ? "ok" : "wa"}`}>{inst.inml ? "Same as the institution" : "Not given"}</span>
      </div>
      {row("Venue name", inst.in, inst.inml, "n")}
      {row("Address", inst.ia, inst.iaml, "a")}
    </div>
  );
}
