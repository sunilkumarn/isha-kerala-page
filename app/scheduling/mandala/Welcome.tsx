"use client";

import { useMemo, useState } from "react";
import { buildVcf, contactName, fillWelcome, longDate, monYY, parseContacts, vcfName, waLink, type GroupContact, type MandalaProgram, type WaGroup } from "@/lib/waGroups";

/** The welcome message and the contacts file for a saved group. The pasted contacts stay in this browser: nothing is stored or sent. */
export default function Welcome({ program: p, group, contact, template }: { program: MandalaProgram; group: WaGroup; contact: GroupContact | null; template: string }) {
  const [text, setText] = useState("");
  const [prefix, setPrefix] = useState(`${p.centre} ${monYY(p.end_date ?? p.start_date)}`);
  const [msg, setMsg] = useState<string | null>(null);
  const { ok, fix } = useMemo(() => parseContacts(text), [text]);
  const message = fillWelcome(template, {
    contact: contact?.full_name?.trim() || "", program: p.program_name, centre: p.centre, end: longDate(p.end_date ?? p.start_date), group: group.name,
    main: p.main_name?.trim() || "Not decided yet", supporters: (p.supporter_names ?? []).join(", ") || "Not decided yet",
  });
  const wa = waLink(contact?.phone, message);
  const file = useMemo(() => (ok.length ? new File([buildVcf(ok, prefix)], vcfName(group.name), { type: "text/vcard" }) : null), [ok, prefix, group.name]);
  const canShare = !!file && typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [file] });
  const share = async () => {
    setMsg(null);
    try { await navigator.share({ files: [file!], text: message }); } catch (e) { if ((e as Error).name !== "AbortError") setMsg("This device could not share the file. Download it instead."); }
  };
  const download = () => {
    const url = URL.createObjectURL(file!);
    const a = document.createElement("a"); a.href = url; a.download = file!.name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const id = (k: string) => `wm_${p.id}_${k}`;
  return (
    <div className="wmw">
      <h3>Welcome message</h3>
      <div className="wmt">{message}</div>
      <div className="f">
        <div><label htmlFor={id("t")}>Contacts</label>
          <textarea id={id("t")} rows={5} placeholder={"Name, phone\nOne person on each line"} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="sub">Paste a name and a phone on each line, with a comma, tab or semicolon between them. The list stays in this browser and is not saved.</div>
        </div>
        <div><label htmlFor={id("p")}>Prefix for the names</label>
          <input id={id("p")} maxLength={40} value={prefix} onChange={(e) => setPrefix(e.target.value)} />
          {ok.length > 0 && (
            <div className="wmp"><div className="sub">{ok.length} {ok.length === 1 ? "contact" : "contacts"} ready</div>
              {ok.slice(0, 3).map((c) => <div key={c.phone}>{contactName(prefix, c.name)} <span className="sub">{c.phone}</span></div>)}
              {ok.length > 3 && <div className="sub">and {ok.length - 3} more</div>}
            </div>
          )}
        </div>
      </div>
      {fix.length > 0 && (
        <div className="why"><b>{fix.length} {fix.length === 1 ? "line" : "lines"} to fix. These are not in the file.</b>
          <ul className="wmx">{fix.map((x) => <li key={x.line}>Line {x.line}: {x.why}. <span className="sub">{x.text}</span></li>)}</ul>
        </div>
      )}
      {!wa && <div className="sub">{contact ? "The point of contact has no valid mobile number. An admin adds it in Team." : "Choose a point of contact above and save, to send the message."}</div>}
      <div className="acts">
        {wa && <a className="wmb" href={wa} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>}
        {canShare && <button className="o" onClick={share}>Share message and file</button>}
        <button className="o" disabled={!file} onClick={download}>Download contacts (.vcf)</button>
      </div>
      {msg && <div className="sub" role="status">{msg}</div>}
    </div>
  );
}
