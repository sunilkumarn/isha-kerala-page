"use client";

import { useEffect, useMemo, useState } from "react";
import Button from "@/components/admin/Button";
import Modal from "@/components/admin/Modal";
import { googleTranslateUrl } from "@/lib/venueMl";

type City = {
  id: string | number;
  name: string;
};

type VenueModalProps = {
  open: boolean;
  cities: City[];
  isSaving: boolean;
  errorMessage: string | null;
  initialVenue?: {
    id: string | number;
    name: string;
    city_id: string | number | null;
    address: string | null;
    google_maps_url: string | null;
    name_ml?: string | null;
    address_ml?: string | null;
  } | null;
  onClose: () => void;
  onSave: (payload: {
    name: string;
    cityId: string | number | null;
    address: string;
    googleMapsUrl: string;
    nameMl: string;
    addressMl: string;
  }) => void;
};

export default function VenueModal({
  open,
  cities,
  isSaving,
  errorMessage,
  initialVenue,
  onClose,
  onSave,
}: VenueModalProps) {
  const [name, setName] = useState("");
  const [cityId, setCityId] = useState<string | number | null>(null);
  const [address, setAddress] = useState("");
  const [googleMapsUrl, setGoogleMapsUrl] = useState("");
  const [nameMl, setNameMl] = useState("");
  const [addressMl, setAddressMl] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  const sortedCities = useMemo(
    () => [...cities].sort((a, b) => a.name.localeCompare(b.name)),
    [cities]
  );

  useEffect(() => {
    if (open) {
      setName(initialVenue?.name ?? "");
      setCityId(initialVenue?.city_id ?? null);
      setAddress(initialVenue?.address ?? "");
      setGoogleMapsUrl(initialVenue?.google_maps_url ?? "");
      setNameMl(initialVenue?.name_ml ?? "");
      setAddressMl(initialVenue?.address_ml ?? "");
      setLocalError(null);
    }
  }, [open, initialVenue]);

  const handleSave = () => {
    if (!initialVenue && (!nameMl.trim() || !addressMl.trim())) {
      setLocalError("Add the venue name and the address in Malayalam as well as English. The creative team puts them on posters.");
      return;
    }
    setLocalError(null);
    onSave({
      name: name.trim(),
      cityId,
      address: address.trim(),
      googleMapsUrl: googleMapsUrl.trim(),
      nameMl: nameMl.trim(),
      addressMl: addressMl.trim(),
    });
  };

  return (
    <Modal
      open={open}
      title={initialVenue ? "Edit Venue" : "Create New Venue"}
      onClose={onClose}
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <label className="text-sm font-medium text-[color:var(--ink)]">
            Venue Name
          </label>
          <input
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g., Isha Yoga Center"
            className="w-full rounded-[10px] border border-[color:var(--line)] bg-[color:var(--bg)] px-3 py-2 text-sm text-[color:var(--ink)] outline-none focus:border-[color:var(--mut)]"
          />
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium text-[color:var(--ink)]">City</label>
          <select
            value={cityId ?? ""}
            onChange={(event) =>
              setCityId(event.target.value ? event.target.value : null)
            }
            className="w-full rounded-[10px] border border-[color:var(--line)] bg-[color:var(--bg)] px-3 py-2 text-sm text-[color:var(--ink)]"
          >
            <option value="">Select City</option>
            {sortedCities.map((city) => (
              <option key={city.id} value={city.id}>
                {city.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium text-[color:var(--ink)]">Address</label>
          <input
            type="text"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="Street, area, and landmark"
            className="w-full rounded-[10px] border border-[color:var(--line)] bg-[color:var(--bg)] px-3 py-2 text-sm text-[color:var(--ink)] outline-none focus:border-[color:var(--mut)]"
          />
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium text-[color:var(--ink)]">
            Venue Name in Malayalam{initialVenue ? "" : " *"}
          </label>
          <input
            type="text"
            lang="ml"
            value={nameMl}
            onChange={(event) => setNameMl(event.target.value)}
            className="w-full rounded-[10px] border border-[color:var(--line)] bg-[color:var(--bg)] px-3 py-2 text-sm text-[color:var(--ink)] outline-none focus:border-[color:var(--mut)]"
          />
          {name.trim() ? (
            <a className="text-xs underline" href={googleTranslateUrl(name.trim())} target="_blank" rel="noopener noreferrer">
              Open the name in Google Translate
            </a>
          ) : null}
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium text-[color:var(--ink)]">
            Address in Malayalam{initialVenue ? "" : " *"}
          </label>
          <input
            type="text"
            lang="ml"
            value={addressMl}
            onChange={(event) => setAddressMl(event.target.value)}
            className="w-full rounded-[10px] border border-[color:var(--line)] bg-[color:var(--bg)] px-3 py-2 text-sm text-[color:var(--ink)] outline-none focus:border-[color:var(--mut)]"
          />
          {address.trim() ? (
            <a className="text-xs underline" href={googleTranslateUrl(address.trim())} target="_blank" rel="noopener noreferrer">
              Open the address in Google Translate
            </a>
          ) : null}
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium text-[color:var(--ink)]">
            Google Maps Link
          </label>
          <input
            type="url"
            value={googleMapsUrl}
            onChange={(event) => setGoogleMapsUrl(event.target.value)}
            placeholder="https://maps.google.com/..."
            className="w-full rounded-[10px] border border-[color:var(--line)] bg-[color:var(--bg)] px-3 py-2 text-sm text-[color:var(--ink)] outline-none focus:border-[color:var(--mut)]"
          />
        </div>

        {localError || errorMessage ? (
          <p className="text-sm text-[color:var(--mut)]">{localError ?? errorMessage}</p>
        ) : null}

        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" onClick={handleSave} disabled={isSaving}>
            {isSaving
              ? "Saving..."
              : initialVenue
                ? "Update Venue"
                : "Save Venue"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

