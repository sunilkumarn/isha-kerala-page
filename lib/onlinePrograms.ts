import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { cached } from "@/lib/refcache";
import type { OnlineSetup } from "@/lib/website";

/** Program setup's Online setting, for the server pages. Nothing is online when it cannot be read (the column is not in the database yet). */
export async function readOnline(db: Pick<SupabaseClient, "from">): Promise<OnlineSetup[]> {
  const r = await db.from("program_setup").select("name, online, program_id");
  return r.error ? [] : ((r.data ?? []) as OnlineSetup[]);
}

/** The same for the app's screens, cached with the other program lists (Program setup clears "ps-" when it saves). An error is not cached. */
export const loadOnline = (): Promise<OnlineSetup[]> => cached("ps-online", async () => {
  const r = await supabase.from("program_setup").select("name, online, program_id");
  if (r.error) throw new Error(r.error.message);
  return (r.data ?? []) as OnlineSetup[];
}).catch(() => []);
