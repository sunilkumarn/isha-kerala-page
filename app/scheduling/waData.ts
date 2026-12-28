import { supabase } from "@/lib/supabase";
import type { GroupContact, WaGroup } from "@/lib/waGroups";

const COLS = "id, name, group_type, kind, district, centre, language, members, link, contact_email, request_id, started_on, state, merge_into, merged_on, counted_at";

/** Every group this login may see (the database decides), read in pages of 1000. */
export async function loadGroups(): Promise<WaGroup[]> {
  const out: WaGroup[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("wa_groups").select(COLS).order("name").order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as WaGroup[]));
    if ((data ?? []).length < 1000) return out;
  }
}
/** The people who can be a group's point of contact (Team: Group contact). Mandala Scheduling and admin only. */
export async function loadContacts(): Promise<GroupContact[]> {
  const { data, error } = await supabase.rpc("group_contacts");
  if (error) throw new Error(error.message);
  return ((data ?? []) as GroupContact[]).slice().sort((a, b) => (a.full_name ?? "").localeCompare(b.full_name ?? ""));
}
/** A person's name, never their email. */
export const personName = (contacts: GroupContact[], email: string | null) =>
  !email ? "" : contacts.find((c) => c.email.toLowerCase() === email.toLowerCase())?.full_name?.trim() || "Name not in Team";
/** The database answers "fine" to a change its rules did not allow: no row comes back. */
export const refused = (rows: unknown[] | null) => (rows && rows.length ? null : "Nothing was saved: your login may not change this.");
export const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Please try again.");
