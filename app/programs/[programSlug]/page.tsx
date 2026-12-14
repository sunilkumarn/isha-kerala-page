import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { createSupabasePublicClient } from "@/lib/supabase-server";
import { slugify } from "@/lib/slugify";
import PublicFooter from "@/components/public/PublicFooter";

export const revalidate = 300;

export async function generateStaticParams() {
  return [];
}

type Program = {
  id: string | number;
  name: string;
  slug: string;
};

type Venue = {
  id: string | number;
  name: string;
  address: string | null;
  google_maps_url: string | null;
  city_id: string | number | null;
  cities?: {
    name: string;
    slug?: string | null;
    image_url?: string | null;
    updated_at?: string | null;
  } | null;
};

function getTodayLocalISODate() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function formatStartDate(dateStr: string | null | undefined) {
  if (!dateStr) return null;
  const parsed = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function looksLikeUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value
  );
}

export default async function ProgramVenuesPage({
  params,
}: {
  params: Promise<{ programSlug: string }>;
}) {
  const supabase = createSupabasePublicClient();
  const { programSlug } = await params;
  const today = getTodayLocalISODate();

  const lookupByIdFirst = looksLikeUuid(programSlug);

  let program: Program | null = null;

  const { data: programBySlugRows, error: programBySlugError } = await supabase
    .from("programs")
    .select("id, name, slug")
    .eq("slug", programSlug)
    .order("id", { ascending: true })
    .limit(1);

  if (programBySlugError) {
    console.error("Failed to load program by slug:", programBySlugError);
    notFound();
  }

  const { data: programByIdRows, error: programByIdError } = lookupByIdFirst
    ? await supabase
        .from("programs")
        .select("id, name, slug")
        .eq("id", programSlug)
        .order("id", { ascending: true })
        .limit(1)
    : { data: null, error: null };

  if (programByIdError) {
    console.error("Failed to load program by id:", programByIdError);
    notFound();
  }

  const programBySlug = (programBySlugRows?.[0] ?? null) as Program | null;
  const programById = (programByIdRows?.[0] ?? null) as Program | null;
  program = (programBySlug ?? programById) as Program | null;
  if (!program) notFound();

  // Backwards compatibility: old URLs used /programs/:programId
  // If we were hit with an ID, redirect to the canonical slug URL.
  if (lookupByIdFirst && program.slug && programSlug !== program.slug) {
    redirect(`/programs/${encodeURIComponent(program.slug)}`);
  }

  let venues: Venue[] = [];
  const venueStartDateMap = new Map<string, string>();

  const programId = (program as Program).id;

  const { data: children, error: childrenError } = await supabase
    .from("programs")
    .select("id")
    .eq("parent_id", programId);

  if (childrenError) {
    console.error("Failed to load child programs:", childrenError);
    throw new Error(childrenError.message);
  }

  const childIds = (children ?? []).map((child) => child.id);
  const programIds = childIds.length > 0 ? childIds : [programId];

  if (programIds.length > 0) {
    const { data: sessionVenueRows, error: sessionsError } = await supabase
      .from("sessions")
      .select("venue_id, city_id, start_date")
      .in("program_id", programIds)
      .eq("is_published", true)
      .gte("start_date", today)
      .order("start_date", { ascending: true });

    if (sessionsError) {
      console.error("Failed to load sessions:", sessionsError);
      throw new Error(sessionsError.message);
    }

    // Sessions with no venue (trips) belong to a centre directly.
    const cityOnlyStartDates = new Map<string, string>();
    for (const row of sessionVenueRows ?? []) {
      if (!row.venue_id && row.city_id && row.start_date) {
        const ck = String(row.city_id);
        const ex = cityOnlyStartDates.get(ck);
        if (!ex || row.start_date < ex) cityOnlyStartDates.set(ck, row.start_date);
      }
    }

    for (const row of sessionVenueRows ?? []) {
      if (!row.venue_id || !row.start_date) continue;
      const key = String(row.venue_id);
      const existing = venueStartDateMap.get(key);
      if (!existing || row.start_date < existing) {
        venueStartDateMap.set(key, row.start_date);
      }
    }

    const venueIds = Array.from(venueStartDateMap.keys());

    if (venueIds.length > 0) {
      const { data: venueRows, error: venuesError } = await supabase
        .from("venues")
        .select("*, cities(name, slug, image_url, updated_at)")
        .in("id", venueIds)
        .order("name");

      if (venuesError) {
        console.error("Failed to load venues:", venuesError);
        throw new Error(venuesError.message);
      }

      venues = (venueRows ?? []) as Venue[];
    }

    if (cityOnlyStartDates.size > 0) {
      const { data: cityRows, error: citiesError } = await supabase
        .from("cities")
        .select("id, name, slug, image_url, updated_at")
        .in("id", Array.from(cityOnlyStartDates.keys()))
        .neq("slug", "all-kerala");

      if (citiesError) {
        console.error("Failed to load centres:", citiesError);
        throw new Error(citiesError.message);
      }

      for (const c of cityRows ?? []) {
        const pseudoId = `city:${String(c.id)}`;
        venueStartDateMap.set(pseudoId, cityOnlyStartDates.get(String(c.id)) ?? "");
        venues.push({
          id: pseudoId,
          name: "",
          address: null,
          google_maps_url: null,
          city_id: c.id,
          cities: { name: c.name, slug: c.slug, image_url: c.image_url, updated_at: c.updated_at },
        });
      }
    }
  }

  const cityCards = (() => {
    type CityCard = {
      cityKey: string;
      cityName: string;
      imageUrl: string | null;
      updatedAt: string | null;
      slug: string;
      slugSource: "db" | "derived";
      earliestStartDate: string | null;
    };

    const map = new Map<string, CityCard>();

    for (const venue of venues) {
      const cityName = venue.cities?.name?.trim() || "Other";
      const imageUrl = venue.cities?.image_url ?? null;
      const updatedAt = venue.cities?.updated_at ?? null;
      const cityKey = venue.city_id
        ? `city:${String(venue.city_id)}`
        : `name:${cityName}`;
      const derivedSlug = slugify(cityName);
      const dbCitySlug = venue.cities?.slug?.trim() || "";
      const citySlug = dbCitySlug || derivedSlug;
      const slugSource: CityCard["slugSource"] = dbCitySlug ? "db" : "derived";
      const venueStartDate = venueStartDateMap.get(String(venue.id)) ?? null;

      const existing = map.get(cityKey);
      if (!existing) {
        map.set(cityKey, {
          cityKey,
          cityName,
          imageUrl,
          updatedAt,
          slug: citySlug,
          slugSource,
          earliestStartDate: venueStartDate,
        });
        continue;
      }

      const nextStartDate =
        existing.earliestStartDate && venueStartDate
          ? existing.earliestStartDate < venueStartDate
            ? existing.earliestStartDate
            : venueStartDate
          : existing.earliestStartDate ?? venueStartDate;

      map.set(cityKey, {
        ...existing,
        slug:
          existing.slugSource === "derived" &&
          slugSource === "db" &&
          existing.slug !== citySlug
            ? citySlug
            : existing.slug,
        slugSource:
          existing.slugSource === "derived" && slugSource === "db"
            ? "db"
            : existing.slugSource,
        imageUrl: existing.imageUrl ?? imageUrl,
        updatedAt: existing.updatedAt ?? updatedAt,
        earliestStartDate: nextStartDate,
      });
    }

    return Array.from(map.values()).sort((a, b) =>
      a.cityName.localeCompare(b.cityName)
    );
  })();

  return (
    <div className="flex min-h-[calc(100vh-4rem)] flex-col bg-[#F7F4EE]">
      <main className="flex-1">
        <header className="bg-indigo-950 text-white">
          <div className="mx-auto max-w-6xl px-6 py-14 text-center">
            <Link
              href="/programs"
              className="mx-auto inline-flex items-center gap-2 text-sm text-white/80 hover:text-white"
            >
              <span aria-hidden="true">←</span>
              Back to All Programs
            </Link>

            <h1 className="mt-6 text-4xl font-medium tracking-normal md:text-5xl">
              {`${(program as Program).name}`}
            </h1>
            <p className="mx-auto mt-4 max-w-2xl text-sm text-white/80 md:text-base">
              Select your city to explore upcoming sessions
            </p>
          </div>
        </header>

        <section className="mx-auto max-w-6xl px-6 py-12">
          {cityCards.length === 0 ? (
            <div className="rounded-2xl border border-black/5 bg-white p-8 text-center shadow-sm">
              <p className="text-sm text-gray-600">
                No upcoming published sessions found for this program yet.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {cityCards.map((city) => {
                const formattedStart = formatStartDate(city.earliestStartDate);

                return (
                  <div
                    key={city.cityKey}
                    className="flex flex-col justify-between overflow-hidden rounded-2xl border border-black/5 bg-white p-8 text-center shadow-sm"
                  >
                    <div>
                      <div className="-mx-8 -mt-8 mb-6">
                        <div
                          className="relative aspect-[4/3] w-full bg-slate-100 bg-cover bg-center bg-no-repeat"
                          style={{
                            backgroundImage: `url("${
                              city.imageUrl
                                ? `${city.imageUrl}${
                                    city.imageUrl.includes("?") ? "&" : "?"
                                  }v=${encodeURIComponent(city.updatedAt ?? "")}`
                                : "/city-image.jpeg"
                            }")`,
                          }}
                        >
                          <div
                            className="absolute inset-0 bg-white/60"
                            aria-hidden="true"
                          />
                          <div className="absolute inset-0 flex items-center justify-center">
                            <div
                              className={`mt-15 font-medium tracking-normal text-slate-700 ${
                                city.cityName.length > 15
                                  ? "text-xl sm:text-2xl"
                                  : "text-3xl"
                              }`}
                            >
                              {city.cityName}
                            </div>
                          </div>
                        </div>
                      </div>

                      {formattedStart && (
                        <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#FAF4E8] px-3.5 py-1 text-xs font-medium tracking-normal text-[#1F2A63]">
                          <span>Starts {formattedStart}</span>
                        </div>
                      )}
                    </div>

                    <div className="mt-5">
                      <Link
                        href={`/programs/${encodeURIComponent(
                          (program as Program).slug
                        )}/centers/${encodeURIComponent(city.slug)}`}
                        className="inline-flex items-center justify-center rounded-full bg-[#F28C18] px-6 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-orange-600"
                      >
                        View details
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}