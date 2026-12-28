"use client";

import { contactOf, coordinatorsOf, showPhone, type Coordinator } from "@/lib/waGroups";

/** A group's point of contact: one of its centre's coordinators (Team), by name. chosen: the login picked, or the centre's first coordinator.
 *  A centre with no coordinator in Team: the name and phone of Settings > Centres, nothing to pick. */
export default function PointOfContact({ id, cityId, chosen, coordinators, onChange }: { id: string; cityId: string | null; chosen: string | null; coordinators: Coordinator[]; onChange: (login: string) => void }) {
  const list = coordinatorsOf(coordinators, cityId), now = contactOf(coordinators, cityId, chosen);
  if (!now) return <div><b>Point of contact</b><div className="sub">This centre has no coordinator yet, in Team or in Settings, Centres.</div></div>;
  if (!now.email) return <div><b>Point of contact</b><div>{now.full_name}</div><div className="sub">{showPhone(now.phone) || "No phone in Settings, Centres"}</div></div>;
  return (
    <div><label htmlFor={id}>Point of contact</label>
      <select id={id} value={now.email} onChange={(e) => onChange(e.target.value)}>{list.map((c) => <option key={c.email} value={c.email ?? ""}>{c.full_name?.trim() || "Name not in Team"}</option>)}</select>
      <div className="sub">{showPhone(now.phone) || "No phone in Team"}</div>
    </div>
  );
}
