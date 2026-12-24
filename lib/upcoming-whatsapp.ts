export type WaItem = {
  location_name: string;
  program_name: string;
  start_date: string;
  end_date?: string | null;
  status: string;
};

export const WA_ICONS: Record<string, string> = {
  confirmed: "✅",
  planned: "🗓️",
  ishanga_pending: "❓",
  center_unconfirmed: "‼️",
  hall_unfinalized: "❕",
  cancelled: "❌",
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const d = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00Z`);

function when(a: string, b?: string | null) {
  const x = d(a);
  // one day (no end, or the same day) is one date and one weekday, never "Jan 3 to 3 (Sun–Sun)"
  if (!b || b.slice(0, 10) <= a.slice(0, 10)) return `*${MON[x.getUTCMonth()]} ${x.getUTCDate()}* (${WD[x.getUTCDay()]})`;
  const y = d(b);
  const to =
    x.getUTCMonth() === y.getUTCMonth()
      ? `${y.getUTCDate()}`
      : `${MON[y.getUTCMonth()]} ${y.getUTCDate()}`;
  return `*${MON[x.getUTCMonth()]} ${x.getUTCDate()} to ${to}* (${WD[x.getUTCDay()]}–${WD[y.getUTCDay()]})`;
}

/**
 * WhatsApp text for the shared list. Uses WhatsApp's own *bold* and _italic_,
 * groups by month, and puts cancelled programs last. Names of people are never included.
 */
export function formatUpcomingWhatsapp(items: WaItem[], today = new Date()): string {
  const live = items.filter((i) => i.status !== "cancelled");
  const off = items.filter((i) => i.status === "cancelled");
  const t = today;
  let out = `*ISHA KERALA PROGRAMS*\nUpcoming programs in Kerala\n_Updated ${t.getUTCDate()} ${MON[t.getUTCMonth()]} ${t.getUTCFullYear()}_\n`;

  const line = (i: WaItem) =>
    `🌊 ${when(i.start_date, i.end_date)}\n${i.location_name} ${WA_ICONS[i.status] ?? ""}\n${i.program_name}\n`;

  let last = "";
  live.forEach((i) => {
    const x = d(i.start_date);
    const h = `${MONTH[x.getUTCMonth()]} ${x.getUTCFullYear()}`;
    if (h !== last) {
      out += `\n*${h}*\n\n`;
      last = h;
    }
    out += line(i) + "\n";
  });
  if (off.length) {
    out += `\n*CANCELLED OR POSTPONED*\n\n`;
    off.forEach((i) => (out += line(i) + "\n"));
  }

  out += `──────────\n`;
  out += `✅ Confirmed\n🗓️ Planned, yet to be confirmed\n❓ Ishanga yet to be assigned\n‼️ Centre yet to confirm\n❕ Hall yet to be finalised\n❌ Cancelled or postponed\n\n`;
  out += `Full list: https://isha.co/Kerala`;
  return out.replace(/\n{3,}/g, "\n\n");
}
