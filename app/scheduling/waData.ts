import { supabase } from "@/lib/supabase";
import { mandalaStart, withSavedCoordinators, type CentrePerson, type Coordinator, type MandalaProgram, type WaGroup } from "@/lib/waGroups";

const COLS = "id, name, group_type, kind, district, centre, language, members, link, contact_email, request_id, started_on, state, merge_into, merged_on, counted_at, city_id, welcome_sent_at";

/** Every group this login may see (the database decides), read in pages of 1000. */
export async function loadGroups(): Promise<WaGroup[]> {
  const out: WaGroup[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("wa_groups").select(COLS).order("name").order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as unknown as WaGroup[]));
    if ((data ?? []).length < 1000) return out;
  }
}
/** The people of every centre (Settings > Centres; Mandala Scheduling reads them with sql/200), and its coordinators: the logins in Team,
 *  else the coordinator saved there. For Mandala Scheduling and admin. */
export async function loadContacts(): Promise<{ people: CentrePerson[]; coordinators: Coordinator[] }> {
  const [team, saved] = await Promise.all([supabase.rpc("group_contacts"), supabase.from("centre_people").select("city_id, kind, name, phone").order("id")]);
  const error = team.error ?? saved.error;
  if (error) throw new Error(error.message);
  const people = (saved.data ?? []) as CentrePerson[];
  return { people, coordinators: withSavedCoordinators((team.data ?? []) as Coordinator[], people).sort((a, b) => (a.full_name ?? "").localeCompare(b.full_name ?? "")) };
}
/** The database answers "fine" to a change its rules did not allow: no row comes back. */
export const refused = (rows: unknown[] | null) => (rows && rows.length ? null : "Nothing was saved: your login may not change this.");
export const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");
/** Makes a program's mandala group, or changes the one it has (it may have been made in another window). Returns what went wrong, or null. */
export async function saveMandalaGroup(p: MandalaProgram, v: { name: string; cityId: string | null; district: string | null }): Promise<string | null> {
  const had = await supabase.from("wa_groups").select("id").eq("request_id", p.id).limit(1);
  if (had.error) return had.error.message;
  const id = (had.data?.[0] as { id: string } | undefined)?.id;
  const row = { name: v.name.trim(), city_id: v.cityId, group_type: "Mandala", request_id: p.id, started_on: mandalaStart(p), updated_at: new Date().toISOString() };
  const r = id ? await supabase.from("wa_groups").update(row).eq("id", id).select("id")
    : await supabase.from("wa_groups").insert({ ...row, centre: p.centre, district: v.district, state: "active" }).select("id");
  return r.error?.message ?? refused(r.data);
}
