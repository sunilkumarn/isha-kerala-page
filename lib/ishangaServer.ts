import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { canSyncRoles } from "@/lib/ishangaSheet";
import { hathaOnlyRoles } from "@/lib/scheduling";

/**
 * Who is calling an Ishanga calendar route. The database is reached with the person's own sign-in token and the public key,
 * so every read and write goes through the same row-level rules (has_role) as the app. No service role key.
 */
export type Caller = { db: SupabaseClient; email: string; name: string; roles: Set<string> };

const ROLES = ["scheduling", "hatha_scheduling", "web_update", "admin"] as const;

const nameFromEmail = (e: string) => {
  const first = e.split("@")[0].replace(/[._-]+/g, " ").trim();
  return first.replace(/\b\w/g, (c) => c.toUpperCase()) || "Someone";
};

export async function caller(req: Request): Promise<Caller | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? "";
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!url || !anon || !token) return null;
  const db = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const u = await db.auth.getUser(token);
  const email = u.data.user?.email;
  if (!email) return null;
  const [checks, me] = await Promise.all([
    Promise.all(ROLES.map(async (r) => ((await db.rpc("has_role", { r })).data === true ? r : null))),
    db.from("app_users").select("full_name").eq("email", email).maybeSingle(),
  ]);
  const full = String((me.data as { full_name?: string | null } | null)?.full_name ?? "").trim();
  return { db, email, name: full || nameFromEmail(email), roles: new Set(checks.filter((x): x is (typeof ROLES)[number] => !!x)) };
}

// A Hatha-only person has no calendars. hatha_scheduling stays in ROLES so that they are recognised here.
export const canRead = (c: Caller) => c.roles.size > 0 && !hathaOnlyRoles(c.roles);
// The same check the calendar's Sync now button uses (lib/ishangaSheet canSyncRoles).
export const canSync = (c: Caller) => canSyncRoles(c.roles);
export const canMap = (c: Caller) => c.roles.has("admin");

export const todayIst = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);

export const SHEET_ERROR = (email: string | null) => `Could not read the sheet. Check it is shared with ${email ?? "the app's Google account"} and the Google Sheets API is on.`;
