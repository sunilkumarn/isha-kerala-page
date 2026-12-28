"use client";

import type { GroupContact, PointOfContact } from "@/lib/waGroups";

/** A group's point of contact: a name and a phone, typed. No login is needed; one can be chosen for a person who updates the count. */
export default function WaContactFields({ id, value: v, logins, onChange }: { id: string; value: PointOfContact; logins: GroupContact[]; onChange: (v: PointOfContact) => void }) {
  // Choosing a login fills the name and phone that are still empty.
  const pick = (email: string) => {
    const p = logins.find((c) => c.email === email);
    onChange({ name: v.name.trim() ? v.name : p?.full_name?.trim() ?? "", phone: v.phone.trim() ? v.phone : p?.phone ?? "", email });
  };
  return (
    <>
      <div><label htmlFor={`${id}_cn`}>Contact name</label><input id={`${id}_cn`} maxLength={80} autoComplete="off" value={v.name} onChange={(e) => onChange({ ...v, name: e.target.value })} /></div>
      <div><label htmlFor={`${id}_cp`}>Contact phone</label><input id={`${id}_cp`} type="tel" inputMode="tel" maxLength={20} autoComplete="off" value={v.phone} onChange={(e) => onChange({ ...v, phone: e.target.value })} /></div>
      {(logins.length > 0 || !!v.email) && (
        <div><label htmlFor={`${id}_ce`}>Can update the count (login)</label>
          <select id={`${id}_ce`} value={v.email} onChange={(e) => pick(e.target.value)}>
            <option value="">No one</option>
            {!!v.email && !logins.some((c) => c.email === v.email) && <option value={v.email}>Name not in Team</option>}
            {logins.map((c) => <option key={c.email} value={c.email}>{c.full_name?.trim() || "Name not in Team"}</option>)}
          </select>
        </div>
      )}
    </>
  );
}
