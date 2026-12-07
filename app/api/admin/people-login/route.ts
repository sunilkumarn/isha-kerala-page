import { NextResponse } from "next/server";

import {
  createSupabaseAdminServerClient,
  createSupabaseServerClient,
} from "@/lib/supabase-server";

/** Only an admin of the scheduling app may create or reset a login. */
async function requireAdmin() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const email = user?.email?.trim().toLowerCase() ?? "";
  if (!email) return null;
  const { data } = await supabase
    .from("app_users")
    .select("roles, active")
    .ilike("email", email)
    .maybeSingle();
  const row = data as { roles: string[] | null; active: boolean | null } | null;
  return row && row.active !== false && (row.roles ?? []).includes("admin") ? email : null;
}

/**
 * Creates the sign-in for a person already added on People, or sets a new password if one exists.
 * Body: { email, password }. The password is never logged or returned.
 */
export async function POST(request: Request) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "Only an admin can do this." }, { status: 403 });
  }
  let body: { email?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  const email = (body.email ?? "").trim().toLowerCase();
  const password = body.password ?? "";
  if (!/^\S+@\S+\.\S+$/.test(email)) return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
  if (password.length < 8) return NextResponse.json({ error: "The password needs at least 8 characters." }, { status: 400 });

  const admin = createSupabaseAdminServerClient();
  // Only people who are on the People list may get a login.
  const known = await admin.from("app_users").select("email").ilike("email", email).maybeSingle();
  if (!known.data) return NextResponse.json({ error: "Add the person on People first." }, { status: 400 });

  const made = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (!made.error) return NextResponse.json({ ok: true, created: true });

  // Already has a login: set the new password instead.
  let found: string | null = null;
  for (let page = 1; page <= 20 && !found; page++) {
    const list = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (list.error) return NextResponse.json({ error: list.error.message }, { status: 500 });
    found = list.data.users.find((u) => (u.email ?? "").toLowerCase() === email)?.id ?? null;
    if (list.data.users.length < 200) break;
  }
  if (!found) return NextResponse.json({ error: made.error.message }, { status: 500 });
  const upd = await admin.auth.admin.updateUserById(found, { password });
  if (upd.error) return NextResponse.json({ error: upd.error.message }, { status: 500 });
  return NextResponse.json({ ok: true, created: false });
}
