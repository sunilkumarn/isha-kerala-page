"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { CONTACTS_ACCEPT, readContactsFile } from "@/lib/contactsFile";
import { buildVcf, contactPhone, longDate, parseContacts, recipientFor, showPhone, todayIst, vcfName, waLink, welcomeText, type MandalaProgram, type Recipient, type WaGroup } from "@/lib/waGroups";
import { Ic } from "../Icons";

/** What was typed for one program's contacts file. It stays in this browser: nothing is stored or sent. */
export type ContactsDraft = { text: string; prefix: string };
type Props = { program: MandalaProgram; group: WaGroup; template: string; days: number; recipients: Recipient[]; draft: ContactsDraft; onDraft: (d: ContactsDraft) => void; busy: boolean; onSent: (at: string | null) => void };

/** The welcome message and the contacts file of a program whose supporters and group are saved, then the three buttons (on phones, the bar at the bottom). */
export default function Message({ program: p, group: g, template, days, recipients, draft, onDraft, busy, onSent }: Props) {
  const [others, setOthers] = useState(false);
  const [toFix, setToFix] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null), pick = useRef<HTMLInputElement>(null);
  // The file last read: its lines go in the box, so they are checked and corrected there like typed ones. was: what the box had, for Undo.
  const [read, setRead] = useState<{ name: string; n: number; text: string; was: string } | null>(null);
  const [readErr, setReadErr] = useState<string | null>(null);
  const { ok, fix } = useMemo(() => parseContacts(draft.text), [draft.text]);
  const file = useMemo(() => (ok.length ? new File([buildVcf(ok, draft.prefix)], vcfName(g.name), { type: "text/vcard" }) : null), [ok, draft.prefix, g.name]);
  const to = recipientFor(recipients, null), rest = recipients.filter((x) => x !== to);
  const textFor = (r: Recipient | null) => welcomeText(template, p, g, days, r), linkFor = (r: Recipient | null) => waLink(r?.phone, textFor(r));
  const wa = linkFor(to), message = textFor(to);
  const canShare = !!file && typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [file] });

  const download = () => {
    if (!file) return box.current?.focus();
    const url = URL.createObjectURL(file);
    const a = document.createElement("a"); a.href = url; a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const choose = async (f: File | undefined) => {
    if (!f) return;
    setReadErr(null);
    try {
      const lines = await readContactsFile(new Uint8Array(await f.arrayBuffer()), contactPhone), text = lines.join("\n");
      setRead({ name: f.name, n: lines.length, text, was: draft.text });
      onDraft({ ...draft, text });
    } catch (e) { setReadErr(`${f.name}: ${(e as Error).message}`); }
  };
  const share = async () => {
    setNote(null);
    try { await navigator.share({ files: [file!], text: message }); } catch (e) { if ((e as Error).name !== "AbortError") setNote("This device could not share the file. Download it instead."); }
  };

  return (
    <>
      <section className="wms">
        <div className="wmhd"><h3>Welcome message</h3>
          {g.welcome_sent_at && <span className="sub">Sent on {longDate(todayIst(Date.parse(g.welcome_sent_at)))} <button type="button" className="wgb" disabled={busy} onClick={() => onSent(null)}>Undo</button></span>}</div>
        <div className="sub">Send this message with the contacts file below. The coordinator creates the WhatsApp group and adds everyone from the file.</div>
        <div className="wmhd">
          <span>{to ? <>To: <b>{to.name}</b>{to.role.startsWith("Meditators") ? "" : ` (${to.role})`} · {showPhone(to.phone) || "no phone"}</> : "This centre has no coordinators yet. They are added in Settings, Centres."}</span>
          {rest.length > 0 && <button type="button" className="wgb" aria-expanded={others} onClick={() => setOthers(!others)}>Other contacts</button>}
        </div>
        {to && !wa && <div className="sub">{to.name} has no phone number that WhatsApp can use. It is corrected in Settings, Centres.</div>}
        {others && rest.map((x) => {
          const link = linkFor(x);
          return <div key={x.id} className="wmot"><span><b>{x.name}</b> <span className="sub">{x.role}</span></span><span>{showPhone(x.phone) || "No phone"}</span>
            {link ? <a href={link} target="_blank" rel="noopener noreferrer" aria-label={`Send to ${x.name} on WhatsApp`}><Ic n="chat" /></a> : <span />}</div>;
        })}
        <div className="wmpv">{message}</div>
        <Link className="wgb" href="/scheduling/settings/mandala">Edit wording</Link>
      </section>
      <section className="wms">
        <h3>Contacts file</h3>
        <div className="wmcf">
          <div>
            <div className="wmhd"><label htmlFor={`cf_${p.id}`}>Names and phones, one person on each line</label>
              <button type="button" className="wgb" onClick={() => pick.current?.click()}>Upload a contacts file</button>
              <input ref={pick} type="file" accept={CONTACTS_ACCEPT} hidden aria-label="Contacts file" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ""; }} /></div>
            <textarea ref={box} id={`cf_${p.id}`} rows={read ? 8 : 4} placeholder={"Name, phone"} value={draft.text} onChange={(e) => onDraft({ ...draft, text: e.target.value })} />
            {readErr ? <div className="sub" role="alert">{readErr}</div>
              : read && read.text === draft.text ? <div className="sub" role="status">{read.n} {read.n === 1 ? "person" : "people"} read from {read.name}. <button type="button" className="wgb" onClick={() => { onDraft({ ...draft, text: read.was }); setRead(null); }}>Undo</button></div>
              : !draft.text && <div className="sub">Paste them here, or upload an Excel (.xlsx), CSV or .vcf file. The file stays on this device.</div>}
          </div>
          <div><label htmlFor={`cp_${p.id}`}>Prefix for the names</label><input id={`cp_${p.id}`} maxLength={40} value={draft.prefix} onChange={(e) => onDraft({ ...draft, prefix: e.target.value })} /></div>
        </div>
        <div className="wmhd">
          <span className="sub">{ok.length} {ok.length === 1 ? "contact" : "contacts"}, {fix.length ? <button type="button" className="wgb" aria-expanded={toFix} onClick={() => setToFix(!toFix)}>{fix.length} to fix</button> : "0 to fix"}</span>
          {canShare && <button type="button" className="wgb" onClick={share}>Share message and file</button>}
        </div>
        {toFix && fix.length > 0 && <ul className="wmx">{fix.map((x) => <li key={x.line}>Line {x.line}: {x.why}. <span className="sub">{x.text}</span></li>)}</ul>}
        {note && <div className="sub" role="status">{note}</div>}
        <div className="wmact">
          <button type="button" disabled={!wa} onClick={() => window.open(wa!, "_blank", "noopener,noreferrer")}>Send on WhatsApp</button>
          <button type="button" className="o" onClick={download}>Download contacts (.vcf)</button>
          {!g.welcome_sent_at && <button type="button" className="o" disabled={busy} onClick={() => onSent(new Date().toISOString())}>Mark sent</button>}
        </div>
      </section>
    </>
  );
}
