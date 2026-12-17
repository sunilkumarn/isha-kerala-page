"use client";

/** The pieces of an open request's header on a phone: the date with its days, who sent it and when, and how many are expected.
 *  They come from the same rules as the details block, so every program type shows the same things in the same places. */
type HR = { program_name: string; details?: unknown; start_date?: string | null; end_date?: string | null; created_at?: string | null };

const flat = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const parts = (s: string) => s.slice(0, 10).split("-").map(Number);
const wdOf = (s: string) => { const [y, m, d] = parts(s); return WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; };

export function dateWords(r: HR) {
  if (!r.start_date) return "Date to be decided";
  const e = r.end_date ?? r.start_date, a = parts(r.start_date), b = parts(e);
  if (r.start_date === e) return `${wdOf(r.start_date)} ${a[2]} ${MON[a[1] - 1]}`;
  return a[1] === b[1] ? `${a[2]} to ${b[2]} ${MON[b[1] - 1]}` : `${a[2]} ${MON[a[1] - 1]} to ${b[2]} ${MON[b[1] - 1]}`;
}

export function headBits(r: HR, staff: boolean, creative = false) {
  const d = (r.details ?? {}) as Record<string, unknown>;
  const prog = r.program_name.replace(/\s*\(Private institution\)\s*$/i, "");
  const visit = !!d.visitType || /visit$|Shivaratri at Isha/i.test(prog);
  const temple = (d.temple && typeof d.temple === "object" ? d.temple : null) as Record<string, unknown> | null;
  const n = r.start_date && r.end_date ? Math.round((Date.parse(r.end_date) - Date.parse(r.start_date)) / 864e5) + 1 : 1;
  const days = !visit && !temple && (n > 1 || prog === "Monthly Satsang") ? `${n} ${n === 1 ? "day" : "days"}` : "";
  const exp = visit || temple ? flat(d.regExpected) || flat(temple?.tpe) : flat(d.regExpected);
  const expected = creative || !exp ? "" : `${exp} expected`;
  const sender = flat(d.sender);
  let top = "";
  if (r.created_at) {
    const k = Math.floor((Date.now() - Date.parse(r.created_at)) / 864e5);
    const ago = k <= 0 ? "today" : k === 1 ? "yesterday" : `${k} days ago`;
    top = staff && sender ? `Sent by ${sender} · ${ago}` : `Requested ${ago}`;
  } else if (staff && sender) top = `Sent by ${sender}`;
  return { days, expected, top };
}

/** Date line of the open header. Only phones show it. */
export function HeadDate({ r, staff, creative }: { r: HR; staff: boolean; creative?: boolean }) {
  const { days } = headBits(r, staff, creative);
  return <div className="mdl mdl3">{dateWords(r)}{days ? <span className="mdd"> · {days}</span> : null}</div>;
}
/** Top right of the open header: who sent it and when. */
export function HeadTop({ r, staff, creative }: { r: HR; staff: boolean; creative?: boolean }) {
  const { top } = headBits(r, staff, creative);
  return top ? <div className="mtr">{top}</div> : null;
}
/** Right of the centre line: how many are expected. */
export function HeadExpected({ r, staff, creative }: { r: HR; staff: boolean; creative?: boolean }) {
  const { expected } = headBits(r, staff, creative);
  return expected ? <span className="mex">{expected}</span> : null;
}
