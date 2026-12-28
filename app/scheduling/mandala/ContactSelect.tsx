"use client";

import type { GroupContact } from "@/lib/waGroups";

/** The point of contact of a mandala group, by name. */
export default function ContactSelect({ id, value, contacts, onChange }: { id: string; value: string; contacts: GroupContact[]; onChange: (email: string) => void }) {
  return (
    <div><label htmlFor={id}>Point of contact</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not set</option>
        {!!value && !contacts.some((c) => c.email === value) && <option value={value}>Name not in Team</option>}
        {contacts.map((c) => <option key={c.email} value={c.email}>{c.full_name?.trim() || "Name not in Team"}</option>)}
      </select>
      {contacts.length === 0 && <div className="sub">No one has the Group contact role yet. An admin adds it in Team.</div>}
    </div>
  );
}
