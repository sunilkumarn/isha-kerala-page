"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

// Districts from south to north. A centre dropdown always lists its centres under these headings.
export const DORDER = ["Thiruvananthapuram", "Kollam", "Pathanamthitta", "Alappuzha", "Kottayam", "Idukki", "Ernakulam", "Thrissur", "Palakkad", "Malappuram", "Kozhikode", "Wayanad", "Kannur", "Kasaragod"];

// "All Kerala" and Isha Yoga Center are not district centres. They are listed last, in their own group, never among the districts (most requests are for single centres).
export const KW = "Kerala-wide";
export const isKw = (name: string) => /^all kerala$|^isha yoga cent/i.test(name.trim());

export function useDistricts() {
  const [m, setM] = useState<Record<string, string>>({});
  useEffect(() => {
    supabase.rpc("centre_districts").then(({ data }) => {
      const o: Record<string, string> = {};
      ((data ?? []) as { city_id: string; district: string | null }[]).forEach((r) => { if (r.district) o[r.city_id] = r.district; });
      setM(o);
    });
  }, []);
  return m;
}

export function CityOptions({ cities, districts }: { cities: { id: string; name: string }[]; districts: Record<string, string> }) {
  const groups = new Map<string, { id: string; name: string }[]>();
  cities.forEach((c) => { const d = isKw(c.name) ? KW : districts[c.id] || "Other"; groups.set(d, [...(groups.get(d) ?? []), c]); });
  const order = [...DORDER, ...Array.from(groups.keys()).filter((d) => d !== KW && !DORDER.includes(d) && d !== "Other"), "Other", KW];
  return (
    <>
      {order.filter((d) => groups.has(d)).map((d) => (
        <optgroup key={d} label={d}>
          {groups.get(d)!.slice().sort((a, b) => a.name.localeCompare(b.name)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </optgroup>
      ))}
    </>
  );
}
