import { SupabaseClient } from "@supabase/supabase-js";
import { readOnline } from "@/lib/onlinePrograms";
import { siteOnline } from "@/lib/website";

export async function getProgramsCityWise(supabase: SupabaseClient) {
  const today = new Date().toISOString().split("T")[0]; // YYYY-MM-DD

  const { data, error } = await supabase
    .from("cities")
    .select(`
      id,
      name,
      slug,
      image_url,
      venues!inner (
        id,
        name,
        address,
        google_maps_url,
        sessions!inner (
          id,
          start_date,
          end_date,
          start_time,
          end_time,
          language,
          registrations_allowed,
          registration_link,
          boarding,
          place,
          open_without_registration,
          is_published,
          programs (
            id,
            parent_id,
            name,
            slug,
            sub_text,
            details_external,
            external_link
          )
        )
      )
    `)
    .eq("venues.sessions.is_published", true)
    .gt("venues.sessions.start_date", today)
    .order("name", { ascending: true }) // Sort cities alphabetically
    .order("name", { referencedTable: "venues", ascending: true }) // Sort venues alphabetically within each city
    .order("start_date", { referencedTable: "venues.sessions", ascending: true }); // Sort sessions chronologically

  if (error) {
    throw new Error(error.message);
  }

  // Sessions with no venue (trips) belong to a centre directly. They are shown under a venue-less group for that centre.
  const { data: tripRows, error: tripError } = await supabase
    .from("sessions")
    .select(`
      id, start_date, end_date, start_time, end_time, language, registrations_allowed,
      registration_link, boarding, place, open_without_registration, is_published,
      cities ( id, name, slug, image_url ),
      programs ( id, parent_id, name, slug, sub_text, details_external, external_link )
    `)
    .eq("is_published", true)
    .is("venue_id", null)
    .not("city_id", "is", null)
    .gt("start_date", today)
    .order("start_date", { ascending: true });

  if (tripError) {
    throw new Error(tripError.message);
  }

  type Row = Record<string, unknown> & { cities?: unknown };
  const cities = [...(data ?? [])] as unknown as Array<Record<string, unknown> & { id: string; name: string; venues: Array<Record<string, unknown>> }>;
  for (const row of (tripRows ?? []) as unknown as Row[]) {
    const raw = row.cities as { id: string; name: string; slug: string; image_url: string | null } | Array<{ id: string; name: string; slug: string; image_url: string | null }> | null;
    const c = Array.isArray(raw) ? raw[0] : raw;
    if (!c) continue;
    const { cities: _omit, ...session } = row;
    void _omit;
    let city = cities.find((x) => String(x.id) === String(c.id));
    if (!city) {
      city = { id: c.id, name: c.name, slug: c.slug, image_url: c.image_url, venues: [] };
      cities.push(city);
    }
    let group = city.venues.find((v) => v.id === `trips-${c.id}`) as { sessions: unknown[] } | undefined;
    if (!group) {
      const created = { id: `trips-${c.id}`, name: "", address: null, google_maps_url: null, sessions: [] as unknown[] };
      city.venues.push(created);
      group = created;
    }
    group.sessions.push(session);
  }
  // An online program has no venue: its sessions read "Online".
  const setups = await readOnline(supabase);
  for (const v of cities.flatMap((c) => c.venues)) {
    for (const s of v.sessions as { online?: boolean; programs: { id: string; parent_id: string | null } | null }[]) s.online = siteOnline(setups, s.programs, !!v.name);
  }
  cities.sort((a, b) => String(a.name).localeCompare(String(b.name)));

  return cities;
}