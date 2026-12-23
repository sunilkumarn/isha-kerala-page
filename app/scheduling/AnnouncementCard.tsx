"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Ic } from "./Icons";

type Got = { show: false } | { show: true; languages: string[]; language: string; ready: boolean; text: string | null; edit?: { program: string; label: string | null; language: string } };

/** The request's announcement message, filled in, with Copy. Read from the server only when the detail opens (no cost to the list). */
export default function AnnouncementCard({ id }: { id: string }) {
  const [got, setGot] = useState<Got | null>(null);
  const [lang, setLang] = useState("");
  const [copied, setCopied] = useState(false);
  const box = useRef<HTMLPreElement>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const s = await supabase.auth.getSession();
      const token = s.data.session?.access_token;
      if (!token) return;
      const res = await fetch(`/api/request-message?id=${encodeURIComponent(id)}${lang ? `&lang=${encodeURIComponent(lang)}` : ""}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
      const j = res && res.ok ? ((await res.json()) as Got) : ({ show: false } as Got);
      if (live) setGot(j);
    })();
    return () => { live = false; };
  }, [id, lang]);

  if (!got || !got.show) return null;
  const copy = () => {
    const t = got.text ?? "";
    const pick = () => {   // no clipboard (an old phone browser): select the text so it can be copied by hand
      const el = box.current; if (!el) return;
      const range = document.createRange(); range.selectNodeContents(el);
      const sel = window.getSelection(); sel?.removeAllRanges(); sel?.addRange(range);
    };
    try {
      if (!navigator.clipboard) return pick();
      navigator.clipboard.writeText(t).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, pick);
    } catch { pick(); }
  };
  const ml = got.language === "Malayalam";
  return (
    <div className="rb anm">
      <div className="anmh">
        <h3>Announcement message</h3>
        {got.languages.length > 1 && (
          <span className="anml" role="group" aria-label="Language">
            {got.languages.map((l) => <button key={l} type="button" className={`sm${l === got.language ? " on" : ""}`} aria-pressed={l === got.language} onClick={() => setLang(l)}>{l}</button>)}
          </span>
        )}
      </div>
      {got.ready && got.text ? (
        <>
          <pre ref={box} className="anmt" lang={ml ? "ml" : undefined}>{got.text}</pre>
          <button type="button" className="anmc" onClick={copy}><Ic n={copied ? "check" : "copy"} />{copied ? "Copied" : "Copy message"}</button>
        </>
      ) : <div className="sub">The message will appear here once the details are complete</div>}
      {got.edit ? (
        <Link className="lk2 anme" href={`/scheduling/settings/templates?program=${encodeURIComponent(got.edit.program)}${got.edit.label ? `&variant=${encodeURIComponent(got.edit.label)}` : ""}&lang=${encodeURIComponent(got.edit.language)}`}>Edit template</Link>
      ) : null}
    </div>
  );
}
