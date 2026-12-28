"use client";

import { useMemo, useState } from "react";
import { buildVcf, contactName, monYY, parseContacts, recipientFor, showPhone, vcfName, waLink, welcomeText, type MandalaProgram, type Recipient, type WaGroup } from "@/lib/waGroups";

/** One program's welcome message, its WhatsApp link and its contacts file: used by the row's buttons and by the open details.
 *  The pasted contacts stay in this browser: nothing is stored or sent. */
export function useWelcome(p: MandalaProgram, g: WaGroup | null, template: string, days: number, list: Recipient[]) {
  const [pick, setPick] = useState<string | null>(null);
  const to = recipientFor(list, pick);
  const [text, setText] = useState("");
  const [prefix, setPrefix] = useState(`${p.centre} ${monYY(p.end_date ?? p.start_date)}`);
  const { ok, fix } = useMemo(() => parseContacts(text), [text]);
  const name = g?.name ?? "";
  const file = useMemo(() => (ok.length ? new File([buildVcf(ok, prefix)], vcfName(name), { type: "text/vcard" }) : null), [ok, prefix, name]);
  const message = g ? welcomeText(template, p, g, days, to) : "", wa = waLink(to?.phone, message);
  const send = () => { if (wa) window.open(wa, "_blank", "noopener,noreferrer"); };
  const download = () => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const a = document.createElement("a"); a.href = url; a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return { id: `wm_${p.id}`, list, to, setPick, text, setText, prefix, setPrefix, ok, fix, file, message, wa, send, download };
}

/** The message and the contacts, inside the open row. children: the buttons the row itself does not show. */
export default function Welcome({ w, children }: { w: ReturnType<typeof useWelcome>; children?: React.ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null);
  const { ok, fix, file } = w;
  const canShare = !!file && typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [file] });
  const share = async () => {
    setMsg(null);
    try { await navigator.share({ files: [file!], text: w.message }); } catch (e) { if ((e as Error).name !== "AbortError") setMsg("This device could not share the file. Download it instead."); }
  };
  return (
    <div className="wmw">
      <h3>Welcome message</h3>
      {w.to && <div className="f"><div><label htmlFor={`${w.id}_s`}>Send to</label>
        <select id={`${w.id}_s`} value={w.to.id} onChange={(e) => w.setPick(e.target.value)}>{w.list.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.role}){w.list.some((y) => y !== x && y.name === x.name && y.role === x.role) ? ` ${showPhone(x.phone)}` : ""}</option>)}</select>
        <div className="sub">{showPhone(w.to.phone) || "No phone"}</div>
      </div></div>}
      <div className="wmt">{w.message}</div>
      <div className="f">
        <div><label htmlFor={`${w.id}_t`}>Contacts</label>
          <textarea id={`${w.id}_t`} rows={4} placeholder={"Name, phone\nOne person on each line"} value={w.text} onChange={(e) => w.setText(e.target.value)} />
          <div className="sub">Paste a name and a phone on each line, with a comma, tab or semicolon between them. The list stays in this browser and is not saved.</div>
        </div>
        <div><label htmlFor={`${w.id}_p`}>Prefix for the names</label>
          <input id={`${w.id}_p`} maxLength={40} value={w.prefix} onChange={(e) => w.setPrefix(e.target.value)} />
          {ok.length > 0 && (
            <div className="wmp"><div className="sub">{ok.length} {ok.length === 1 ? "contact" : "contacts"} ready</div>
              {ok.slice(0, 3).map((c) => <div key={c.phone}>{contactName(w.prefix, c.name)} <span className="sub">{c.phone}</span></div>)}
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
      {!w.wa && <div className="sub">{w.to ? `${w.to.name} has no phone number that WhatsApp can use. Choose someone else, or correct it in Settings, Centres.` : "This centre has no coordinators yet. They are added in Settings, Centres."}</div>}
      <div className="acts">{children}{canShare && <button className="o" onClick={share}>Share message and file</button>}</div>
      {msg && <div className="sub" role="status">{msg}</div>}
    </div>
  );
}
