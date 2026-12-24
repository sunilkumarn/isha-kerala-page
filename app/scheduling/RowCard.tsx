"use client";

// One request in a list: the card the scheduling team and the centre coordinators both see. Moved here unchanged from the Home page
// so the centre coordinator's single list (CentreRequests.tsx) shows exactly the same card.
import { dateLabel, baseName, centreLabel, showsCentreLine, creativeForCentre, isCentreOnly, progTitle, readyCreatives, reqChip, venueChangeOf, webSubmitted, type RequestRow } from "@/lib/scheduling";
import { useMe } from "./MeContext";
import { Ic } from "./Icons";
import { HeadExpected, HeadTop } from "./headBits";

export type Row = RequestRow & { updated_at: string | null };

export const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const PK: Record<string, string> = {
  "Inner Engineering": "IE", "Monthly Satsang": "SA", "Isha Sangamam": "SA", "Guru Pooja": "GP", "Hatha Yoga": "HY", "Free Yoga": "FY", "Ashram Visit": "AV",
  "Samyama Satsang": "SA", "Bhairavi Sadhana": "SA", "Shivanga Sadhana": "SA", "Guru Purnima": "SA", "Enlightenment Day": "SA", "Sadhguru Satsang": "SA",
  "Free Inner Engineering Intro": "FY", "Temple offerings": "AV", "Temple visit": "AV", "Maha Shivaratri at Isha": "AV", Other: "FY",
};
export const ymd = (s: string) => s.split("-").map(Number);
export const wd = (s: string) => { const [y, m, d] = ymd(s); return DAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; };
export const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 6e4));
  if (Number.isNaN(m)) return "";
  return m < 1 ? "Just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} ${Math.round(m / 60) === 1 ? "hour" : "hours"} ago` : m < 2880 ? "Yesterday" : `${Math.round(m / 1440)} days ago`;
};
function Tile({ r }: { r: Row }) {
  const l = dateLabel(r.start_date, r.end_date);   // the one date label (lib/scheduling): one day is one date, never "3–3"
  return <div className="tile">{l.head && <b>{l.head}</b>}<div className={`d${l.cross ? " x" : ""}`}>{l.day}</div><div className="w">{l.wday || "\u00a0"}</div></div>;
}
function Chip({ s, sub = false, hide = false, cls = "" }: { s: string; staff?: boolean; sub?: boolean; hide?: boolean; cls?: string }) {
  const c = reqChip(s, sub);   // everyone sees the same word and the same colour
  return <span className={`stc ${c.tone}${c.icon === "send" ? " sfw" : ""}${hide ? " mhide" : ""}${cls ? ` ${cls}` : ""}`}><Ic n={c.icon} />{c.label}</span>;
}
// Phone list card: the date as words ("Sun 3 Jan", "20 to 26 Jan"). Hidden on wider screens, which show the date tile.
export function dateWords(r: Row) {
  return dateLabel(r.start_date, r.end_date).text;
}
export default function RowCard({ r, sel, open, onPick, staff, fs, fees, aud, ipub, ps, noFull, showCentre = false, group, onPickId, children }: { r: Row; sel: boolean; open: boolean; onPick: () => void; staff: boolean; group?: Row[]; onPickId?: (id: string) => void; noFull?: boolean; showCentre?: boolean; fs?: { ok: boolean; text: string; dup?: boolean } | null; fees?: Record<string, string>; aud?: Record<string, string>; ipub?: Record<string, boolean>; ps?: Record<string, { assign: string; need: boolean; say: boolean; lang?: boolean }>; children?: React.ReactNode }) {
  const prog = baseName(r.program_name);
  const plain = isCentreOnly(useMe());   // a centre coordinator sees outcomes, not which team a step waits on
  // The centre (and place) line; never for a centre coordinator (the picker says it): the program is then the title in every state.
  const centreOn = showsCentreLine(showCentre, open, plain);
  const d = (r.details ?? {}) as Record<string, unknown>;
  const private_ = /Private institution/i.test(r.program_name);
  const setupFee = (fees ?? {})[prog] ?? "";
  const visitFee = d.fee !== undefined && d.fee !== null && String(d.fee).trim() !== "" ? (Number(String(d.fee).replace(/,/g, "")) > 0 ? "Paid" : "Free") : "";
  const payLbl = d.youth === "Yes" ? "Free" : /^paid$/i.test(setupFee) ? "Paid" : /^free$/i.test(setupFee) ? "Free" : visitFee;
  // One line for every program: language, paid or free, and who it is for (Youth, Private, or the program's own audience).
  const audLbl = d.youth === "Yes" ? "Youth" : private_ ? "Private" : (aud ?? {})[prog] ?? "";
  // On phones the details line uses small icons and codes (rupee, gift, globe, lotus, padlock); the words stay for desktop, the open card header, screen readers and tooltips.
  const AUD_ICON: Record<string, string> = { Public: "globe", Meditators: "lotus", Private: "lock" };
  const pmx = (word: string, mark: React.ReactNode) => <span><span className="pmw">{word}</span><span className="pmi" role="img" aria-label={word} title={word}>{mark}</span></span>;
  const langNode: React.ReactNode = r.language && (ps ?? {})[prog]?.lang !== false ? r.language : null;   // hidden where the program setup does not ask for a language
  const pmParts: React.ReactNode[] = [
    payLbl === "Paid" ? pmx("Paid", <Ic n="rupee" />) : payLbl === "Free" ? pmx("Free", <Ic n="gift" />) : payLbl,
    AUD_ICON[audLbl] ? pmx(audLbl, <Ic n={AUD_ICON[audLbl]} />) : audLbl,
  ].filter(Boolean);
  const gone = r.status === "Cancelled" || r.status === "Postponed" || r.status === "Archived";
  // On phone list cards every card has three rows: centre and date, program and language, and a bottom row with the teacher (or "Not assigned yet") on the left and the fee and audience icons on the right.
  const showCwho = staff && !!r.teachers?.name;
  // Left side of the bottom row when nobody is named: amber "Not assigned yet" only when a teacher is required, otherwise a quiet grey line that says why there is none. A trip or visit (it has a visit type or boarding point) shows nothing.
  const setup = (ps ?? {})[prog];
  const tword = /hatha/i.test(prog) ? "Hatha teacher" : "Ishanga";
  const hasRole = !d.visitType && !String(d.boarding ?? "").trim();   // a trip or visit has no teacher; every other program can have one
  const centreSays = !!setup?.say && d.volAssigned === "Yes";
  let soft = "", needT = false;
  if (staff && !gone && !r.teachers?.name && hasRole) {
    if (r.status === "Submitted") { if (centreSays) soft = "Assigned by the centre"; else if (!setup || setup.assign === "Required") needT = true; else soft = `${tword} optional`; }
    else if (r.status === "Awaiting Web Update" || r.status === "Web updated") soft = centreSays ? "Assigned by the centre" : `No ${tword}`;
  }
  const showNeed = needT && !r.teacher_id;
  const SEP = <span className="sep"> · </span>;
  const pm = (langNode || pmParts.length) ? <>
    {langNode ? <span className="plang">{langNode}{pmParts.length ? SEP : null}</span> : null}
    {pmParts.length ? <span className="prest hr">{pmParts.map((x, i) => <span key={i}>{i ? SEP : null}{x}</span>)}</span> : null}
  </> : null;
  const rowIcons = pmParts.length ? <span className="rowicons">{pmParts.map((x, i) => <span key={i}>{x}</span>)}</span> : null;
  // A trip or visit has no teacher; its bottom row shows the boarding point and how many are expected.
  const boardTxt = String(d.boarding ?? "").trim(), expTxt = String(d.regExpected ?? "").trim();
  const visNode = staff && !!(d.visitType || boardTxt) && (boardTxt || expTxt) ? <div className="msoft mvis">{boardTxt ? <span><Ic n="pin" />{boardTxt}</span> : null}{expTxt ? <span><Ic n="users" />{expTxt} expected</span> : null}{rowIcons}</div> : null;
  const showReady = staff && !gone && r.status === "Awaiting Web Update" && !webSubmitted(r);
  // The same program and dates at several centres is one row: its centres, each opening its own request. Until one is opened the row
  // shows only what they share (dates, program, status), so lines that differ per request are left out and the row keeps its height.
  const many = (group?.length ?? 0) > 1 && !open;
  const centres = many ? [...group!].sort((a, b) => centreLabel(a).localeCompare(centreLabel(b))) : [];
  // the "Requested … ago" line stays (from the group's first request), so a grouped row is as tall as any other
  // "Not assigned yet" / "Ishanga optional" is shared when none of the centres has an Ishanga yet (same program and status)
  const noneNamed = many && group!.every((x) => !x.teachers?.name && !x.teacher_id);
  const asked = many ? group!.map((x) => x.created_at).filter(Boolean).sort()[0] ?? r.created_at : r.created_at;
  return (
    <div className={`rq ${PK[prog] ?? "IE"}${gone ? " cx" : ""} cmp${sel ? " sel" : ""}`}>
      <div className="top tg" role="button" tabIndex={0} onClick={onPick} onKeyDown={(e) => { if (e.key === "Enter") onPick(); }} title={open ? "Tap to close" : "Tap for details"}>
        {open ? <button type="button" className="mback" aria-label="Back to the list" onClick={(e) => { e.stopPropagation(); onPick(); }}>&#8249;</button> : null}
        <Tile r={r} />
        <div className={`mid${centreOn ? "" : " nocen"}`}>
          {open ? null : <div className="mdl">{dateWords(r)}</div>}
          {centreOn && many ? (
            <div className="cen cenm">{centres.map((x, i) => (
              <span key={x.id}>{i ? ", " : ""}<button type="button" className="cenb" onClick={(e) => { e.stopPropagation(); (onPickId ?? (() => onPick()))(x.id); }}>{centreLabel(x)}</button></span>
            ))}</div>
          ) : centreOn ? (() => { const t = centreLabel(r); return t || open ? <div className="cen">{t}{open ? <HeadExpected r={r} staff={staff} /> : null}</div> : null; })() : null}
          <div className="prog"><span className="pb"><i />{progTitle(prog, r as never)}</span>{pm && <span className="pm">{pm}</span>}{open && !centreOn ? <HeadExpected r={r} staff={staff} /> : null}</div>
          {!many && showCwho && <div className="cwho"><Ic n="person" /><span className="rl">{prog === "Hatha Yoga" ? "Hatha teacher" : "Ishanga"} </span><b>{r.teachers!.name}</b>{rowIcons}</div>}
          {(!many || noneNamed) && showNeed ? <div className="mneedl"><Ic n="person" />Not assigned yet{rowIcons}</div> : null}
          {many ? null : visNode}
          {(!many || noneNamed) && soft ? <div className="msoft"><Ic n="person" />{soft}{rowIcons}</div> : null}
          {!many && showReady ? <div className="mrdy"><Ic n="send" />Ready to submit for web update{showCwho || showNeed || soft || visNode ? null : rowIcons}</div> : null}
          {((many && !noneNamed) || (!showCwho && !showNeed && !soft && !visNode && !showReady)) && (rowIcons || !staff) ? <div className="r3">{!staff ? <Chip s={r.status} sub={webSubmitted(r)} cls="r3c" /> : null}{rowIcons}</div> : null}
          {!many && staff && noFull ? <div className="msoft mnofull">No Ishanga for the whole program</div> : null}
          {!many && staff && !gone && (r.status === "Awaiting Web Update" || r.status === "Web updated") && d.schedBy === "Ashram" && (ipub ?? {})[prog] && d.webOff === true ? <div className="mwhere"><Ic n="monitor" />Not on internal website</div> : null}
          {!gone && asked ? <div className="snc rqs">{(() => { const a = ago(asked); return a ? `Requested ${a.charAt(0).toLowerCase()}${a.slice(1)}` : ""; })()}</div> : null}
        </div>
        {open ? <HeadTop r={r} staff={staff} /> : null}
        <div className="rt2"><Chip s={r.status} staff={staff} sub={webSubmitted(r)} cls={staff ? "" : "lhide"} hide={staff && (r.status === "Submitted" || r.status === "Web updated" || (r.status === "Awaiting Web Update" && !webSubmitted(r)))} />{!staff && !gone && (() => { const c = creativeForCentre(r, plain); return c ? <span className={`stc ${c.tone}`}><Ic n={c.icon} />{c.label}</span> : null; })()}{!staff && (() => { const n = readyCreatives(r, new Date(Date.now() + 19800000).toISOString().slice(0, 10)).length; return n ? <span className="ccrdy" role="note"><Ic n="download" />{n} {n === 1 ? "creative" : "creatives"} ready</span> : null; })()}{venueChangeOf(r) ? <div className="vcn"><Ic n="alert" />Venue changed</div> : null}{fs && <div className={`fsm ${fs.ok ? "y" : "n"}${fs.dup ? " dup" : ""}`}><Ic n={fs.ok ? "check" : "alert"} />{fs.text}</div>}</div>
      </div>
      {children}
    </div>
  );
}
