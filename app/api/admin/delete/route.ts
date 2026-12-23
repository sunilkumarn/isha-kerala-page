import { NextResponse } from "next/server";

import { createSupabaseServerClient } from "@/lib/supabase-server";

const ALLOWED_TABLES = new Set([
  "cities",
  "venues",
  "contacts",
  "programs",
  "sessions",
] as const);

type AllowedTable = (typeof ALLOWED_TABLES extends Set<infer T> ? T : never) &
  string;

type DeleteRequestBody = {
  table?: string;
  id?: string | number;
};

/** The roles that may delete through this route. has_role counts an admin as every role. */
const DELETE_ROLES = ["scheduling", "hatha_scheduling", "web_update"] as const;
async function mayDelete(db: Awaited<ReturnType<typeof createSupabaseServerClient>>): Promise<boolean> {
  const checks = await Promise.all(DELETE_ROLES.map((r) => db.rpc("has_role", { r })));
  return checks.some((c) => c.data === true);
}

function isAllowedTable(value: string): value is AllowedTable {
  return ALLOWED_TABLES.has(value as AllowedTable);
}

export async function POST(request: Request) {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  
    // Signed in is not enough: only the scheduling team (has_role is also true for an admin) may delete centres, venues, contacts,
    // programs or sessions. A centre coordinator or the creative team never can, whatever a page offers.
    if (!(await mayDelete(supabase))) {
      return NextResponse.json({ error: "You are not allowed to delete this" }, { status: 403 });
    }

    const body = await request.json();
  
    if (!body?.table || !ALLOWED_TABLES.has(body.table)) {
      return NextResponse.json({ error: "Invalid table" }, { status: 400 });
    }
  
    if (!body.id) {
      return NextResponse.json({ error: "Missing id" }, { status: 400 });
    }
  
    const { data, error } = await supabase
      .from(body.table)
      .delete()
      .eq("id", body.id)
      .select("id");
  
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    // If RLS blocks the delete (or the ID doesn't exist), PostgREST often returns
    // success with 0 rows affected. Make that failure explicit.
    if (!data || data.length === 0) {
      return NextResponse.json(
        {
          error:
            "Nothing was deleted. The row may not exist, or RLS prevented the delete for this user.",
        },
        { status: 404 }
      );
    }
  
    return NextResponse.json({ ok: true });
  }
  


