"use client";

import { Suspense, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Button from "@/components/admin/Button";
import Pagination from "@/components/admin/Pagination";
import VenueModal from "@/components/admin/VenueModal";
import ConfirmDialog from "@/components/admin/ConfirmDialog";

type City = {
  id: string | number;
  name: string;
};

type Venue = {
  id: string | number;
  name: string;
  city_id: string | number | null;
  address: string | null;
  name_ml?: string | null;
  address_ml?: string | null;
  google_maps_url: string | null;
  cities?: { name: string } | null;
};

const PAGE_SIZE = 20;

function VenuesPageInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const pageParam = searchParams.get("page");
  const queryParam = searchParams.get("q") ?? "";
  const page = Math.max(1, Math.floor(Number(pageParam ?? "1") || 1));

  const [venues, setVenues] = useState<Venue[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingVenue, setEditingVenue] = useState<Venue | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Venue | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [searchText, setSearchText] = useState(queryParam);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const setPage = (nextPage: number) => {
    const safeNextPage = Math.max(1, Math.floor(nextPage));
    const params = new URLSearchParams(searchParams.toString());
    if (safeNextPage <= 1) {
      params.delete("page");
    } else {
      params.set("page", String(safeNextPage));
    }
    const queryString = params.toString();
    router.push(queryString ? `${pathname}?${queryString}` : pathname);
  };

  const setQuery = (nextQuery: string) => {
    const params = new URLSearchParams(searchParams.toString());
    const trimmed = nextQuery.trim();
    if (!trimmed) {
      params.delete("q");
    } else {
      params.set("q", trimmed);
    }
    params.delete("page");
    const queryString = params.toString();
    router.push(queryString ? `${pathname}?${queryString}` : pathname);
  };

  const fetchVenues = async () => {
    setIsLoading(true);
    const from = (page - 1) * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    const query = queryParam.trim();
    const escapeOrValue = (value: string) =>
      value
        .replaceAll("\\", "\\\\")
        .replaceAll("%", "\\%")
        .replaceAll("_", "\\_")
        .replaceAll(",", "\\,")
        .replaceAll("(", "\\(")
        .replaceAll(")", "\\)");

    let venuesQuery = supabase
      .from("venues")
      .select("*, cities(name)", { count: "exact" })
      .order("name");

    if (query) {
      const escaped = escapeOrValue(query);
      const orParts = [
        `name.ilike.%${escaped}%`,
        `address.ilike.%${escaped}%`,
      ];

      const { data: matchedCities, error: matchedCitiesError } = await supabase
        .from("cities")
        .select("id")
        .ilike("name", `%${query}%`);

      if (!matchedCitiesError && matchedCities && matchedCities.length > 0) {
        const inList = matchedCities
          .map((city) => JSON.stringify(String(city.id)))
          .join(",");
        orParts.push(`city_id.in.(${inList})`);
      }

      venuesQuery = venuesQuery.or(orParts.join(","));
    }

    const { data, error, count } = await venuesQuery.range(from, to);

    if (error) {
      setErrorMessage(error.message);
      setVenues([]);
      setTotalCount(0);
    } else {
      setErrorMessage(null);
      setVenues(data ?? []);
      setTotalCount(count ?? 0);

      const nextTotalPages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
      if (page > nextTotalPages) {
        setPage(nextTotalPages);
      }
    }

    setIsLoading(false);
  };

  const fetchCities = async () => {
    const { data, error } = await supabase
      .from("cities")
      .select("*")
      .order("name");

    if (error) {
      setErrorMessage(error.message);
      setCities([]);
    } else {
      setCities(data ?? []);
    }
  };

  useEffect(() => {
    fetchVenues();
  }, [page, queryParam]);

  useEffect(() => {
    fetchCities();
  }, []);

  useEffect(() => {
    setSearchText(queryParam);
  }, [queryParam]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      const trimmed = searchText.trim();
      const trimmedParam = queryParam.trim();
      if (trimmed !== trimmedParam) {
        setQuery(searchText);
      }
    }, 300);

    return () => window.clearTimeout(handle);
  }, [searchText, queryParam]);

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingVenue(null);
    setErrorMessage(null);
  };

  const handleSaveVenue = async (payload: {
    name: string;
    cityId: string | number | null;
    address: string;
    nameMl: string;
    addressMl: string;
    googleMapsUrl: string;
  }) => {
    if (!payload.name || !payload.cityId) {
      setErrorMessage("Please enter a venue name and select a city.");
      return;
    }

    setIsSaving(true);

    const selectedCity = cities.find(
      (city) => String(city.id) === String(payload.cityId)
    );

    if (!selectedCity) {
      setErrorMessage("Please select a valid city.");
      setIsSaving(false);
      return;
    }

    const venuePayload = {
      name: payload.name,
      city_id: payload.cityId,
      address: payload.address || null,
      google_maps_url: payload.googleMapsUrl || null,
      name_ml: payload.nameMl || null,
      address_ml: payload.addressMl || null,
      ml_source: payload.nameMl || payload.addressMl ? "manual" : null,
    };

    const { error } = editingVenue
      ? await supabase
          .from("venues")
          .update(venuePayload)
          .eq("id", editingVenue.id)
      : await supabase.from("venues").insert(venuePayload);

    if (error) {
      setErrorMessage(error.message);
      setIsSaving(false);
      return;
    }

    setIsSaving(false);
    setIsModalOpen(false);
    setEditingVenue(null);
    await fetchVenues();
  };

  const handleEditVenue = (venue: Venue) => {
    setEditingVenue(venue);
    setIsModalOpen(true);
  };

  const handleRequestDelete = (venue: Venue) => {
    setPendingDelete(venue);
    setConfirmOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    const { error } = await supabase
      .from("venues")
      .delete()
      .eq("id", pendingDelete.id);

    if (error) {
      setErrorMessage(error.message);
      return;
    }

    setConfirmOpen(false);
    setPendingDelete(null);
    await fetchVenues();
  };

  const handleCancelDelete = () => {
    setConfirmOpen(false);
    setPendingDelete(null);
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[color:var(--ink)]">Venues</h1>
          <p className="mt-1 text-sm text-[color:var(--mut)]">
            Store venue details, locations, and city references.
          </p>
        </div>
        <Button
          type="button"
          onClick={() => {
            setEditingVenue(null);
            setIsModalOpen(true);
          }}
        >
          + Add Venue
        </Button>
      </header>

      <section className="rounded-[14px] border border-[color:var(--line)] bg-[color:var(--card)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--line)] px-6 py-4">
          <div className="text-sm font-medium text-[color:var(--mut)]">Venue List</div>
          <input
            type="search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder="Search by name or address"
            aria-label="Search venues by name or address"
            className="w-full max-w-md rounded-[10px] border border-[color:var(--line)] bg-[color:var(--bg)] px-3 py-2 text-sm text-[color:var(--ink)] outline-none focus:border-[color:var(--mut)]"
          />
        </div>
        <div className="px-6 py-5">
          {isLoading ? (
            <p className="text-sm text-[color:var(--mut)]">Loading venues...</p>
          ) : venues.length === 0 ? (
            <p className="text-sm text-[color:var(--mut)]">
              {queryParam.trim()
                ? `No venues found for "${queryParam.trim()}".`
                : "No venues yet. Add the first one."}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-[color:var(--line)] text-left text-xs font-semibold text-[color:var(--mut)]">
                  <tr>
                    <th className="pb-3 pr-4 font-medium">Venue Name</th>
                    <th className="pb-3 pr-4 font-medium">City</th>
                    <th className="pb-3 pr-4 font-medium">Address</th>
                    <th className="pb-3 pr-4 text-right font-medium">Map</th>
                    <th className="pb-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--line)]">
                  {venues.map((venue) => (
                    <tr key={venue.id} className="text-[color:var(--ink)]">
                      <td className="py-2.5 pr-4 font-medium">{venue.name}</td>
                      <td className="py-2.5 pr-4 text-[color:var(--mut)]">
                        {venue.cities?.name ?? "—"}
                      </td>
                      <td className="py-2.5 pr-4 text-[color:var(--mut)]">
                        {venue.address || "—"}
                      </td>
                      <td className="py-2.5 pr-4 text-right">
                        {venue.google_maps_url ? (
                          <a
                            href={venue.google_maps_url}
                            target="_blank"
                            rel="noreferrer noopener"
                            aria-label={`Open ${venue.name} in Google Maps`}
                            className="inline-flex items-center justify-end rounded-[10px] border border-[color:var(--line)] px-2 py-1 text-xs font-medium text-[color:var(--ok)] hover:bg-[color:var(--bg)]"
                          >
                            <svg
                              viewBox="0 0 24 24"
                              aria-hidden="true"
                              className="h-4 w-4"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.6"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M12 21s7-4.5 7-10a7 7 0 1 0-14 0c0 5.5 7 10 7 10Z" />
                              <path d="M12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />
                            </svg>
                          </a>
                        ) : (
                          <span className="text-xs text-[color:var(--mut)]">—</span>
                        )}
                      </td>
                      <td className="py-4 text-right">
                        <div className="flex items-center justify-end gap-3 text-xs">
                          <button
                            type="button"
                            onClick={() => handleEditVenue(venue)}
                            className="text-[color:var(--ac)] hover:text-[color:var(--ink)]"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRequestDelete(venue)}
                            className="text-[color:var(--mut)] hover:text-[color:var(--ink)]"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {totalPages > 1 ? (
          <div className="border-t border-[color:var(--line)] px-6 py-4">
            <Pagination
              page={page}
              totalPages={totalPages}
              totalItems={totalCount}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
            />
          </div>
        ) : null}
      </section>

      <VenueModal
        open={isModalOpen}
        cities={cities}
        isSaving={isSaving}
        errorMessage={errorMessage}
        initialVenue={editingVenue}
        onClose={handleCloseModal}
        onSave={handleSaveVenue}
      />

      <ConfirmDialog
        open={confirmOpen}
        title="Delete Venue"
        message={
          pendingDelete
            ? `Delete "${pendingDelete.name}"? This action cannot be undone.`
            : "Delete this venue? This action cannot be undone."
        }
        confirmLabel="Delete"
        onConfirm={handleConfirmDelete}
        onCancel={handleCancelDelete}
      />
    </div>
  );
}

export default function VenuesPage() {
  return (
    <Suspense
      fallback={<p className="text-sm text-[color:var(--mut)]">Loading venues...</p>}
    >
      <VenuesPageInner />
    </Suspense>
  );
}

