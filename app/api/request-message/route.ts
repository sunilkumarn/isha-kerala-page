import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseAdminServerClient } from "@/lib/supabase-server";
import { markOnline } from "@/lib/scheduling";
import { readOnline } from "@/lib/onlinePrograms";
import { fillMessage, messageContext, type Variant } from "@/lib/messageTags";
import { cardFor, WHY_TEXT, type CardRequest, type MsgTemplate, type MsgVersion } from "@/lib/messageVersions";

/**
 * GET /api/request-message?id=<request id>&lang=<English|Malayalam>
 * A request's announcement message, filled in. Only the filled text leaves the server, never a template or a draft.
 * The request is read with the caller's own sign-in, so the database's rules decide whether they may see it (a centre coordinator:
 * their own centres only). Templates and versions are read on the server: sql/177 lets only the communication coordinator and admin
 * read them directly. Those two also get the version number and, when nothing shows, why.
 */
export const dynamic = "force-dynamic";

const NONE = { show: false } as const;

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
    .select("id, program_name, language, status, start_date, end_date, details, message_version_id, message_detached, cities(name, name_ml), venues(name, name_ml, address, address_ml, pincode, google_maps_url)")
    .eq("id", id).maybeSingle();
  if (r.error) return NextResponse.json(NONE);
  if (!r.data) return NextResponse.json({ error: "No such request." }, { status: 404 });   // not theirs, or gone: the same answer
  const row = r.data as unknown as CardRequest & { details: Record<string, unknown> | null };
  if (row.details?.kind === "custom") return NextResponse.json(NONE);

  let admin;
  try { admin = createSupabaseAdminServerClient(); } catch { return NextResponse.json(NONE); }
  const [t, l, roles, online] = await Promise.all([
    admin.from("message_templates").select("id, program_name, label_id, language, versioning, active_version, active").eq("active", true),
    admin.from("plan_labels").select("id, program_name, days, language, label"),
    Promise.all([db.rpc("has_role", { r: "communication" }), db.rpc("has_role", { r: "admin" })]),
    readOnline(admin),
  ]);
  if (t.error || l.error) return NextResponse.json(NONE);
  const templates = (t.data ?? []) as MsgTemplate[];
  const ids = templates.map((x) => x.id);
  const v = ids.length
    ? await admin.from("message_versions").select("id, template_id, version, period, body, status, approved_at").in("template_id", ids)
      .or(`status.eq.approved${row.message_version_id ? `,id.eq.${row.message_version_id}` : ""}`)
    : { data: [], error: null };
  if (v.error) return NextResponse.json(NONE);
  const card = cardFor(row, q.get("lang"), { templates, versions: (v.data ?? []) as MsgVersion[] }, (l.data ?? []) as Variant[]);
  const staff = roles.some((x) => x.data === true);
  if (!card) return NextResponse.json(NONE);

  const filled = card.version && !card.why ? fillMessage(card.version.body, messageContext(markOnline([row], online)[0]), card.language) : null;
  const show = !!filled && filled.ready;
  const info = staff ? {
    staff: {
      template: card.template.id, versioning: card.template.versioning, version: card.version?.version ?? null, versionId: card.version?.id ?? null,
      why: card.why ? WHY_TEXT[card.why] : filled && !filled.ready ? "Not shown yet: some details of the request are still missing." : null,
    },
  } : {};
  if (!show && !staff) return NextResponse.json(NONE);
  return NextResponse.json({ show, languages: card.languages, language: card.language, text: show ? filled!.text : null, ...info });
}
