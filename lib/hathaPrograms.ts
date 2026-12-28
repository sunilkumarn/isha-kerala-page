import { supabase } from "@/lib/supabase";
import { cached } from "@/lib/refcache";
import { isHathaProgram } from "@/lib/scheduling";

/** The test "is this program a Hatha one?", from Program setup (cached with the other program lists; Program setup clears "ps-" when it saves).
 *  Throws when Program setup cannot be read, so a Hatha-only screen shows an error and never the other programs. */
export async function loadHathaTest(): Promise<(program: string) => boolean> {
  const setups = await cached("ps-caps", async () => {
    const r = await supabase.from("program_setup").select("name, capabilities");
    if (r.error) throw new Error(r.error.message);
    return (r.data ?? []) as { name: string; capabilities: string[] | null }[];
  });
  return (program) => isHathaProgram(program, setups);
}
