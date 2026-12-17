import { supabase } from "@/lib/supabase";
import { daysBetween } from "@/lib/scheduling";
import { cached } from "@/lib/refcache";

/** The minimum fee assured to a Hatha teacher for a program, after the hall rent and other expenses. */
export const MIN_HATHA = 20000;
/** Inner Engineering: the hall rent should stay within this share of the expected fee income. */
export const IE_PCT = 30;

export type FeeCtx = {
  fees: Record<string, number>;
  tier: Record<string, number>;
  district: Record<string, string | null>;
  cityName: Record<string, string>;
  over: { scope: "district" | "centre"; name: string; key: string; amount: number }[];
  /** Each program's Paid or Free setting and who registers it (Ashram = the Foundation portal), from Program setup. */
  programs?: Record<string, { paid: boolean; by: string }>;
};

export function loadFeeCtx(): Promise<FeeCtx> {
  return cached("fee-ctx", readFeeCtx);   // fees and centre tiers rarely change; the Fees and Centres settings pages clear this when they save
}

async function readFeeCtx(): Promise<FeeCtx> {
  const [f, c, o, pg] = await Promise.all([
    supabase.from("fees").select("key, amount"),
    supabase.from("centre_settings").select("city_id, tier, district, cities(name)"),
    supabase.from("fee_overrides").select("scope, name, key, amount"),
    supabase.from("program_setup").select("name, fee, conducted_by"),
  ]);
  const bad = f.error ?? c.error ?? o.error;
  if (bad) throw new Error(bad.message);   // not cached; the caller already copes with a failed load
  const ctx: FeeCtx = { fees: {}, tier: {}, district: {}, cityName: {}, over: [] };
  ((f.data ?? []) as { key: string; amount: number }[]).forEach((x) => { ctx.fees[x.key] = Number(x.amount); });
  ((c.data ?? []) as unknown as { city_id: string; tier: number | null; district: string | null; cities: { name: string } | null }[]).forEach((x) => {
    ctx.tier[x.city_id] = x.tier === 2 ? 2 : 3;
    ctx.district[x.city_id] = x.district;
    ctx.cityName[x.city_id] = x.cities?.name ?? "";
  });
  ctx.over = (o.data ?? []) as FeeCtx["over"];
  // If Program setup cannot be read, only Inner Engineering is checked (as before); nothing else breaks.
  ctx.programs = {};
  if (!pg.error) ((pg.data ?? []) as { name: string; fee: string | null; conducted_by: string | null }[]).forEach((x) => { ctx.programs![x.name] = { paid: /^paid$/i.test((x.fee ?? "").trim()), by: x.conducted_by ?? "" }; });
  return ctx;
}

/** The standard fee for a key such as "Hatha|Angamardana" or "IE|7|Malayalam": the centre's own amount, then the district's, then its tier's. */
export function stdFee(ctx: FeeCtx, cityId: string, base: string): number | null {
  const name = ctx.cityName[cityId];
  const dist = ctx.district[cityId];
  const hit = ctx.over.find((o) => o.scope === "centre" && o.name === name && o.key === base) ?? ctx.over.find((o) => o.scope === "district" && o.name === dist && o.key === base);
  if (hit) return Number(hit.amount);
  const v = ctx.fees[`${base}|T${ctx.tier[cityId] === 2 ? 2 : 3}`] ?? ctx.fees[base];
  return v === undefined || Number.isNaN(v) ? null : v;
}

export const num = (x: unknown) => { const n = Number(String(x ?? "").replace(/,/g, "")); return Number.isNaN(n) ? 0 : n; };
export const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

type Req = { city_id: string; program_name: string; start_date: string | null; end_date: string | null; language: string | null; details: Record<string, unknown> | null };
const base = (n: string) => n.replace(/\s*\(Private institution\)\s*$/i, "");

export type HathaCheck = { inc: number; rent: number; oe: number; left: number; min: number; ok: boolean; names: string[] };
/** Does the money from the fees cover the hall rent and other expenses, leaving the teacher's minimum fee? */
export function hathaCheck(ctx: FeeCtx, r: Req, o: { regs?: Record<string, string>; fees?: Record<string, string>; rent?: string; oe?: string } = {}): HathaCheck | null {
  const d = (r.details ?? {}) as Record<string, unknown>;
  if (base(r.program_name) !== "Hatha Yoga" || !d.practices || typeof d.practices !== "object") return null;
  const names = Object.keys(d.practices as object);
  if (!names.length) return null;
  const sr = (d.regs ?? {}) as Record<string, unknown>;
  const sf = (d.fees ?? {}) as Record<string, unknown>;
  let inc = 0;
  names.forEach((n) => {
    const reg = o.regs?.[n] ?? sr[n] ?? d.regExpected;
    const fee = o.fees?.[n] ?? sf[n] ?? stdFee(ctx, r.city_id, `Hatha|${n}`);
    inc += num(reg) * num(fee);
  });
  const rent = num(o.rent ?? d.hallRent), oe = num(o.oe ?? d.oe);
  const left = inc - rent - oe;
  return { inc, rent, oe, left, min: MIN_HATHA, ok: left >= MIN_HATHA, names };
}
export const hathaNote = (f: HathaCheck) => `${rupees(Math.max(f.left, 0))} left for the Hatha teacher against ${rupees(f.min)} assured (${f.left >= f.min ? `${rupees(f.left - f.min)} extra` : `${rupees(f.min - f.left)} short`})`;

export type IeCheck = { inc: number; lim: number; rent: number; ok: boolean; fee: number };
/** The hall rent within a share of the expected fee income. It applies to Inner Engineering, and to every paid program registered on the Foundation portal
 *  (set in Program setup; the request's own "registered by" answer wins where the centre can choose). Hatha Yoga has its own teacher-expenses check. */
const FEE_KEY: Record<string, string> = { "Guru Pooja": "GP" };   // programs whose standard fee is in Settings > Fees under their own key
export function ieCheck(ctx: FeeCtx, r: Req, o: { reg?: string; rent?: string; fee?: string } = {}): IeCheck | null {
  const b = base(r.program_name);
  const isIE = b === "Inner Engineering";
  const d = (r.details ?? {}) as Record<string, unknown>;
  if (!isIE) {
    const p = ctx.programs?.[b];
    const by = d.regBy === "Ashram" || d.regBy === "Centre" ? String(d.regBy) : p?.by;
    if (b === "Hatha Yoga" || !p || !p.paid || by !== "Ashram") return null;
    const hr = o.rent ?? d.hallRent;
    if (hr === undefined || hr === null || String(hr).trim() === "") return null;   // no hall rent entered: nothing to check
  }
  const days = r.start_date && r.end_date ? daysBetween(r.start_date, r.end_date) + 1 : 4;
  // The fee set for this request, else the standard one.
  const own = o.fee !== undefined ? num(o.fee) : num(d.feeAmt);
  const std = isIE ? stdFee(ctx, r.city_id, `IE|${days >= 7 ? 7 : 4}|${r.language === "Malayalam" ? "Malayalam" : "English"}`) : FEE_KEY[b] ? stdFee(ctx, r.city_id, FEE_KEY[b]) : null;
  const fee = own > 0 ? own : std;
  const regRaw = o.reg ?? d.regExpected;
  if (!fee || regRaw === undefined || regRaw === null || String(regRaw).trim() === "") return null;
  const inc = num(regRaw) * fee, lim = (inc * IE_PCT) / 100, rent = num(o.rent ?? d.hallRent);
  return { inc, lim, rent, ok: rent <= lim, fee };
}
export const ieNote = (f: IeCheck) => `Rent ${rupees(f.rent)} against ${rupees(f.lim)} (${IE_PCT}% of the expected fee income)`;
