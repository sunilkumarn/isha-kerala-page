import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseAdminServerClient } from "@/lib/supabase-server";
import { fillMessage, langOf, languagesFor, messageContext, resolveTemplate, type MsgRequest, type Template, type Variant } from "@/lib/messageTags";

/**
 * GET /api/request-message?id=<request id>&lang=<English|Malayalam>
 * The announcement message of one request, filled in. Only the filled text leaves the server, never a template.
 * The request is read with the caller's own sign-in, so the database's rules decide whether they may see it (a centre coordinator:
 * their own centres only). The templates and variants are then read on the server (sql/177 lets only the communication
 * coordinator and admin read them directly).
 */
export const dynamic = "force-dynamic";

const NONE = { show: false } as const;
const HIDDEN = ["Cancelled", "Postponed", "Archived"];

export async function GET(req: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? "";
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const q = new URL(req.url).searchParams;
  const id = q.get("id") ?? "";
  if (!url || !anon || !token) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  if (!/^[\w-]{8,64}$/.test(id)) return NextResponse.json({ error: "No such request." }, { status: 400 });

  const db = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const u = await db.auth.getUser(token);
  if (!u.data.user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });

  const r = await db.from("requests")
    .select("id, program_name, language, status, start_date, end_date, details, cities(name, name_ml), venues(name, name_ml, address, address_ml, pincode, google_maps_url)")
    .eq("id", id).maybeSingle();
  if (r.error) return NextResponse.json(NONE);
  if (!r.data) return NextResponse.json({ error: "No such request." }, { status: 404 });   // not theirs, or gone: the same answer
  const row = r.data as unknown as MsgRequest & { status: string; details: Record<string, unknown> | null };
  if (HIDDEN.includes(row.status) || row.details?.kind === "custom") return NextResponse.json(NONE);

  let admin;
  try { admin = createSupabaseAdminServerClient(); } catch { return NextResponse.json(NONE); }
  const [t, v, roles] = await Promise.all([
    admin.from("message_templates").select("id, program_name, label_id, language, body, active").eq("active", true),
    admin.from("plan_labels").select("id, program_name, days, language, label"),
    Promise.all([db.rpc("has_role", { r: "communication" }), db.rpc("has_role", { r: "admin" })]),
  ]);
  if (t.error || v.error) return NextResponse.json(NONE);
  const templates = (t.data ?? []) as Template[];
  const variants = (v.data ?? []) as Variant[];
  const languages = languagesFor(row, templates, variants);
  if (!languages.length) return NextResponse.json(NONE);

  const asked = q.get("lang");
  const language = languages.includes(langOf(asked)) && asked ? langOf(asked) : languages.includes(langOf(row.language)) ? langOf(row.language) : languages[0];
  const tpl = resolveTemplate(row, language, templates, variants)!;
  const filled = fillMessage(tpl.body, messageContext(row), language);
  const canEdit = roles.some((x) => x.data === true);
  return NextResponse.json({
    show: true, languages, language, ready: filled.ready, text: filled.ready ? filled.text : null,
    ...(canEdit ? { edit: { program: tpl.program_name, label: tpl.label_id, language } } : {}),
  });
}
