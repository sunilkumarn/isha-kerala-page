import { supabase } from "@/lib/supabase";
import { contactColumns, contactProblem, mandalaStart, type GroupContact, type MandalaProgram, type PointOfContact, type WaGroup } from "@/lib/waGroups";

const COLS = "id, name, group_type, kind, district, centre, language, members, link, contact_email, request_id, started_on, state, merge_into, merged_on, counted_at, welcome_sent_at";
const CONTACT_COLS = ", contact_name, contact_phone";   // sql/195

/** Every group this login may see (the database decides), read in pages of 1000. */
export async function loadGroups(): Promise<WaGroup[]> {
  const out: WaGroup[] = [];
  let cols = COLS + CONTACT_COLS;
  for (let from = 0; ; from += 1000) {
    const read = () => supabase.from("wa_groups").select(cols).order("name").order("id").range(from, from + 999);
    let { data, error } = await read();
    if (error?.code === "42703" && cols !== COLS) { cols = COLS; ({ data, error } = await read()); }   // before sql/195: the list still opens
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as unknown as WaGroup[]).map((g) => ({ ...g, contact_name: g.contact_name ?? null, contact_phone: g.contact_phone ?? null })));
    if ((data ?? []).length < 1000) return out;
  }
}
/** The people whose login may update a group's count (Team: Group contact). Mandala Scheduling and admin only. */
export async function loadContacts(): Promise<GroupContact[]> {
  const { data, error } = await supabase.rpc("group_contacts");
  if (error) throw new Error(error.message);
  return ((data ?? []) as GroupContact[]).slice().sort((a, b) => (a.full_name ?? "").localeCompare(b.full_name ?? ""));
}
/** The point of contact's name (a login's own name when none is typed), never an email. */
export const contactLabel = (g: WaGroup, logins: GroupContact[]) =>
  g.contact_name?.trim() || (g.contact_email ? logins.find((c) => c.email.toLowerCase() === g.contact_email!.toLowerCase())?.full_name?.trim() || "Name not in Team" : "");
/** The database answers "fine" to a change its rules did not allow: no row comes back. */
export const refused = (rows: unknown[] | null) => (rows && rows.length ? null : "Nothing was saved: your login may not change this.");
export const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");
/** Makes a program's mandala group, or changes the one it has (it may have been made in another window). Returns what went wrong, or null. */
export async function saveMandalaGroup(p: MandalaProgram, v: { name: string; contact: PointOfContact; district: string | null }): Promise<string | null> {
  const wrong = contactProblem(v.contact);
  if (wrong) return wrong;
  const had = await supabase.from("wa_groups").select("id").eq("request_id", p.id).limit(1);
  if (had.error) return had.error.message;
  const id = (had.data?.[0] as { id: string } | undefined)?.id;
  const row = { name: v.name.trim(), ...contactColumns(v.contact), group_type: "Mandala", request_id: p.id, started_on: mandalaStart(p), updated_at: new Date().toISOString() };
  const r = id ? await supabase.from("wa_groups").update(row).eq("id", id).select("id")
    : await supabase.from("wa_groups").insert({ ...row, centre: p.centre, district: v.district, state: "active" }).select("id");
  return r.error?.message ?? refused(r.data);
}
