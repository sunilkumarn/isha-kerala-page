"use client";

import { contactOf, coordinatorsOf, showPhone, type Coordinator } from "@/lib/waGroups";

/** A group's point of contact: one of its centre's coordinators (Team), by name. chosen: the login picked, or the centre's first coordinator. */
export default function PointOfContact({ id, cityId, chosen, coordinators, onChange }: { id: string; cityId: string | null; chosen: string | null; coordinators: Coordinator[]; onChange: (login: string) => void }) {
  const list = coordinatorsOf(coordinators, cityId), now = contactOf(coordinators, cityId, chosen);
  if (!now) return <div><b>Point of contact</b><div className="sub">This centre has no coordinator in Team yet.</div></div>;
  return (
    <div><label htmlFor={id}>Point of contact</label>
      <select id={id} value={now.email} onChange={(e) => onChange(e.target.value)}>{list.map((c) => <option key={c.email} value={c.email}>{c.full_name?.trim() || "Name not in Team"}</option>)}</select>
      <div className="sub">{showPhone(now.phone) || "No phone in Team"}</div>
    </div>
  );
}
