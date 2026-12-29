"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Ic } from "./Icons";
import WaText from "./WaText";

type Staff = { template: string; versioning: "rolling" | "monthly"; version: number | null; versionId: string | null; why: string | null };
type Got = { show: boolean; languages?: string[]; language?: string; text?: string | null; staff?: Staff };
type Ver = { id: string; version: number; approved_at: string | null; approved_by_name: string | null };
type Change = { id: number; from_version: string | null; to_version: string | null; detached: boolean; changed_by_name: string | null; changed_at: string };

const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");

/** The request's announcement message, filled in, with Copy. Read from the server only when the detail opens (no cost to the list).
 *  A centre coordinator sees the message and Copy, or nothing. The communication coordinator and admin also see the version, why
 *  nothing shows, and can move this request to another approved version or detach it.
 *  folded: only its heading with Show, for the people who do not send the message (foldMessage in lib/scheduling.ts). */
export default function AnnouncementCard({ id, folded = false }: { id: string; folded?: boolean }) {
  const [open, setOpen] = useState(!folded);
  const [got, setGot] = useState<Got | null>(null);
  const [lang, setLang] = useState("");
  const [copied, setCopied] = useState(false);
  const [tick, setTick] = useState(0);
  const [pick, setPick] = useState<{ vers: Ver[]; hist: Change[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const s = await supabase.auth.getSession();
      const token = s.data.session?.access_token;
      if (!token) return;
      const res = await fetch(`/api/request-message?id=${encodeURIComponent(id)}${lang ? `&lang=${encodeURIComponent(lang)}` : ""}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
      const j = res && res.ok ? ((await res.json()) as Got) : { show: false };
      if (live) setGot(j);
    })();
    return () => { live = false; };
  }, [id, lang, tick]);

  if (!got || (!got.show && !got.staff)) return null;
  const st = got.staff;
  const copy = () => {
    const t = got.text ?? "";
    const sel = () => {   // no clipboard (an old phone browser): select the text so it can be copied by hand
      const el = box.current; if (!el) return;
      const range = document.createRange(); range.selectNodeContents(el);
      const w = window.getSelection(); w?.removeAllRanges(); w?.addRange(range);
    };
    try {
      if (!navigator.clipboard) return sel();
      navigator.clipboard.writeText(t).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, sel);
    } catch { sel(); }
  };
  const openPick = async () => {
    if (!st) return;
    setErr(null);
    const [v, h] = await Promise.all([
      supabase.from("message_versions").select("id, version, approved_at, approved_by_name").eq("template_id", st.template).eq("status", "approved").order("version", { ascending: false }),
      supabase.from("request_message_changes").select("id, from_version, to_version, detached, changed_by_name, changed_at").eq("request_id", id).order("changed_at", { ascending: false }).limit(20),
    ]);
    if (v.error || h.error) return setErr((v.error ?? h.error)!.message);
    setPick({ vers: (v.data ?? []) as Ver[], hist: (h.data ?? []) as Change[] });
  };
  const setVersion = async (versionId: string | null, detach: boolean) => {
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc("set_request_message_version", { p_request: id, p_version: versionId, p_detach: detach });
    setBusy(false);
    if (error) return setErr(error.message);
    setPick(null); setTick((t) => t + 1);
  };
  const num = (vid: string | null) => pick?.vers.find((x) => x.id === vid)?.version;
  const ml = got.language === "Malayalam";
  return (
    <div className="rb anm">
      <div className="anmh">
        <h3>Announcement message</h3>
        {folded && <button type="button" className="lk2 anmlk" style={{ minHeight: 36, padding: "0 8px" }} aria-expanded={open} aria-label={open ? "Hide the announcement message" : "Show the announcement message"} onClick={() => setOpen(!open)}>{open ? "Hide" : "Show"}</button>}
        {open && (got.languages?.length ?? 0) > 1 && (
          <span className="anml" role="group" aria-label="Language">
            {got.languages!.map((l) => <button key={l} type="button" className={`sm${l === got.language ? " on" : ""}`} aria-pressed={l === got.language} onClick={() => setLang(l)}>{l}</button>)}
          </span>
        )}
      </div>
      {open && got.show && got.text ? (
        <>
          {/* drawn with WhatsApp's formatting (the same renderer as the Messages preview); Copy copies the text with its markers */}
          <div ref={box} className="anmt" lang={ml ? "ml" : undefined}><WaText text={got.text} /></div>
          <button type="button" className="anmc" onClick={copy}><Ic n={copied ? "check" : "copy"} />{copied ? "Copied" : "Copy message"}</button>
        </>
      ) : null}
      {open && st && (
        <div className="anmv">
          {st.why ? <div className="sub anmw"><Ic n="clock" />{st.why}</div> : null}
          <div className="sub">
            {st.versioning === "rolling" ? <>{st.version ? `v${st.version}` : "No version"}{" · "}
              <button type="button" className="lk2 anmlk" onClick={() => (pick ? setPick(null) : void openPick())}>{pick ? "Close" : "Change version"}</button></> : "Monthly message"}
          </div>
          {pick && (
            <div className="anmp">
              {pick.vers.length === 0 && <div className="sub">No approved version yet.</div>}
              {pick.vers.map((v) => (
                <button key={v.id} type="button" className={`anmpv${v.id === st.versionId ? " on" : ""}`} disabled={busy || v.id === st.versionId} onClick={() => void setVersion(v.id, false)}>
                  <span>v{v.version}</span><span className="sub">approved{v.approved_at ? ` · ${day(v.approved_at)}` : ""}</span>{v.id === st.versionId ? <Ic n="check" /> : null}
                </button>
              ))}
              <button type="button" className="sm o" disabled={busy} onClick={() => void setVersion(null, true)}>Detach from the message</button>
              {pick.hist.length > 0 && (
                <ul className="anmh2">
                  {pick.hist.map((h) => (
                    <li key={h.id} className="sub">{h.detached ? "Detached" : `Moved to v${num(h.to_version) ?? "?"}`}{h.changed_by_name ? ` by ${h.changed_by_name}` : ""} · {day(h.changed_at)}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {err && <div className="sub" role="alert">{err}</div>}
        </div>
      )}
    </div>
  );
}
