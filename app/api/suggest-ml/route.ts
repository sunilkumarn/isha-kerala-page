import { NextRequest, NextResponse } from "next/server";

// Suggests a Malayalam version of a venue name and address using Sarvam AI.
// Nothing is saved here: the page fills the boxes and a person checks and saves.
// Needs SARVAM_API_KEY as a server environment variable (never sent to the browser).
export const runtime = "nodejs";

const ROLES = ["scheduling", "web_update", "creative_coordinator"];

async function allowed(token: string): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return false;
  for (const r of ROLES) {
    const res = await fetch(`${url}/rest/v1/rpc/has_role`, {
      method: "POST",
      headers: { apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ r }),
    });
    if (res.ok && (await res.json()) === true) return true;
  }
  return false;
}

async function translate(text: string, key: string): Promise<string> {
  if (!text.trim()) return "";
  const res = await fetch("https://api.sarvam.ai/translate", {
    method: "POST",
    headers: { "api-subscription-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ input: text, source_language_code: "en-IN", target_language_code: "ml-IN", model: "sarvam-translate:v1" }),
  });
  if (res.status === 402) throw new Error("The Sarvam credits are used up. Add credits on the Sarvam dashboard, or type the Malayalam by hand.");
  if (res.status === 429) throw new Error("Too many requests. Try again in a minute.");
  if (!res.ok) throw new Error(`The translation service did not answer (${res.status}). You can type the Malayalam by hand.`);
  const j = (await res.json()) as { translated_text?: string };
  return (j.translated_text ?? "").trim();
}

async function rpc(name: string, token: string, args: Record<string, unknown>) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  return fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: anon, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
}

export async function POST(req: NextRequest) {
  const key = process.env.SARVAM_API_KEY;
  if (!key) return NextResponse.json({ error: "Automatic suggestions are not set up yet. Type the Malayalam by hand." }, { status: 501 });
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token || !(await allowed(token))) return NextResponse.json({ error: "You are not allowed to do this." }, { status: 403 });
  let body: { name?: string; address?: string; venue_id?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad request." }, { status: 400 }); }
  // A new venue: claim it once, translate, save as a suggestion. Does nothing for venues that are not new.
  if (body.venue_id) {
    const claim = await rpc("claim_venue_ml", token, { p_venue: body.venue_id });
    const rows = claim.ok ? ((await claim.json()) as { name: string; address: string | null }[]) : [];
    if (!rows.length) return NextResponse.json({ skipped: true });
    try {
      const [n, a] = await Promise.all([translate(String(rows[0].name ?? "").slice(0, 300), key), translate(String(rows[0].address ?? "").slice(0, 500), key)]);
      await rpc("save_venue_ml_suggestion", token, { p_venue: body.venue_id, p_name: n, p_address: a });
      return NextResponse.json({ name_ml: n, address_ml: a });
    } catch (e) {
      await rpc("save_venue_ml_suggestion", token, { p_venue: body.venue_id, p_name: null, p_address: null });   // release, so a person can type it
      return NextResponse.json({ error: e instanceof Error ? e.message : "Translation failed." }, { status: 502 });
    }
  }
  const name = String(body.name ?? "").slice(0, 300);
  const address = String(body.address ?? "").slice(0, 500);
  try {
    const [name_ml, address_ml] = await Promise.all([translate(name, key), translate(address, key)]);
    return NextResponse.json({ name_ml, address_ml });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Translation failed." }, { status: 502 });
  }
}
