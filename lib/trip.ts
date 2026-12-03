/** Trips (Ashram visit, temple visit, travel bookings) have a boarding point, not a venue. */
export function isTripProgram(name?: string | null): boolean {
  return /\bvisit\b|travel|shivaratri at isha/i.test(name ?? "");
}
