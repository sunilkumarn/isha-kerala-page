/** One boarding point in a centre's list (Settings > Boarding points, sql/205). */
export type BoardingPoint = { id: string; city_id: string; name: string; address: string | null; name_ml: string | null; map_url: string | null; last_used: string | null };
export const BOARDING_COLS = "id, city_id, name, address, name_ml, map_url, last_used";

const key = (n?: string | null) => (n ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** A centre's boarding points, the most recently used first. */
export const boardingFor = (list: BoardingPoint[], city: string) =>
  list.filter((b) => b.city_id === city).sort((a, b) => (b.last_used ?? "").localeCompare(a.last_used ?? "") || a.name.localeCompare(b.name));

/** The point with this name, however its spaces and capitals are typed. */
export const findBoarding = (list: BoardingPoint[], name?: string | null) => (key(name) ? list.find((b) => key(b.name) === key(name)) : undefined);

/** The name, with the address only when it says something more. */
export const boardingLabel = (b: Pick<BoardingPoint, "name" | "address">) => (key(b.address) && key(b.address) !== key(b.name) ? `${b.name}, ${b.address!.trim()}` : b.name);

/** The map link of a trip request: the one saved with the boarding point, or for older requests the one typed on the form. Only a web address counts. */
export function boardingMapOf(details: unknown): string {
  const d = (details ?? {}) as { boardingMap?: unknown; form?: { visit?: { vm?: unknown } } };
  const m = String(d.boardingMap ?? d.form?.visit?.vm ?? "").trim();
  return /^https?:\/\//i.test(m) ? m : "";
}

/** What an edited request saves when its boarding point became another place: that place's own Malayalam and map link, never the old place's. */
export function boardingEdit(details: Record<string, unknown>, name: string, list: BoardingPoint[]): Record<string, unknown> {
  const nb = name.trim();
  if (key(String(details.boarding ?? "")) === key(nb)) return { boarding: nb };
  const b = findBoarding(list, nb), ml = b?.name_ml ?? "", map = b?.map_url ?? "";
  const form = details.form as { visit?: Record<string, unknown> } | undefined;
  return { boarding: nb, boardingMl: ml, boardingMap: map, ...(form ? { form: { ...form, visit: { ...form.visit, vb: nb, vbm: ml, vm: map } } } : {}) };
}
