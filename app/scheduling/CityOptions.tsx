"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

// Districts from south to north. A centre dropdown always lists its centres under these headings.
export const DORDER = ["Thiruvananthapuram", "Kollam", "Pathanamthitta", "Alappuzha", "Kottayam", "Idukki", "Ernakulam", "Thrissur", "Palakkad", "Malappuram", "Kozhikode", "Wayanad", "Kannur", "Kasaragod"];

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
  cities.forEach((c) => { const d = districts[c.id] || "Other"; groups.set(d, [...(groups.get(d) ?? []), c]); });
  const order = [...DORDER, ...Array.from(groups.keys()).filter((d) => !DORDER.includes(d) && d !== "Other"), "Other"];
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
