"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { BOARDING_COLS, boardingFor, boardingLabel, findBoarding, type BoardingPoint } from "@/lib/boarding";

/** The centre's boarding points. Empty while they load, and when the list is not in the database yet: the point is then typed, as before. */
export function useBoardingPoints(city: string, on = true): BoardingPoint[] {
  const [got, setGot] = useState<{ city: string; list: BoardingPoint[] }>({ city: "", list: [] });
  useEffect(() => {
    if (!on || !city) return;
    let live = true;
    supabase.from("boarding_points").select(BOARDING_COLS).eq("city_id", city).eq("active", true).limit(500).then(({ data }) => { if (live) setGot({ city, list: boardingFor((data ?? []) as BoardingPoint[], city) }); });
    return () => { live = false; };
  }, [city, on]);
  return got.city === city ? got.list : [];
}

/** The choice of an earlier boarding point. Picking one hands it over; the text boxes below stay open to changes. */
export default function BoardingPick({ id, list, name, onPick }: { id: string; list: BoardingPoint[]; name: string; onPick: (b: BoardingPoint) => void }) {
  return (
    <select id={id} aria-label="Earlier boarding points" value={findBoarding(list, name)?.id ?? ""} onChange={(e) => { const b = list.find((x) => x.id === e.target.value); if (b) onPick(b); }}>
      <option value="">Choose one, or type a new one below</option>
      {list.map((b) => <option key={b.id} value={b.id}>{boardingLabel(b)}</option>)}
    </select>
  );
}
