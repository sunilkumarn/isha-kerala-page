"use client";

import { Ic } from "./Icons";

export function nums(p: string | null | undefined) {
  return String(p ?? "").split(/[/,]/).map((x) => x.trim()).filter(Boolean);
}

/** "Aparna & Manu" with "9526789699 / 9207918703" is two people: each name goes with the number in the same position. */
export function persons(name: string | null | undefined, phone: string | null | undefined) {
  const ns = String(name ?? "").split(/\s*(?:\/|&|,|\band\b)\s*/i).map((x) => x.trim()).filter(Boolean);
  const ps = nums(phone);
  if (ns.length < 2) return [{ name: ns[0] ?? "", phones: ps }];
  if (ps.length === ns.length) return ns.map((n, i) => ({ name: n, phones: [ps[i]] }));
  return [...ns.map((n) => ({ name: n, phones: [] as string[] })), { name: "", phones: ps }];
}

export function namesOf(name: string | null | undefined) {
  return persons(name, "").filter((x) => x.name).map((x) => x.name).join(", ");
}

export function waNum(p: string) {
  const t = String(p).split(/[/,]/)[0].trim();
  const d = t.replace(/\D/g, "");
  return t.startsWith("+") ? d : d.length === 10 ? `91${d}` : d;
}

/** Call and WhatsApp buttons for one number. */
export function CallBtns({ n }: { n: string }) {
  const t = n.trim().startsWith("+") ? n.replace(/[^\d+]/g, "") : `+91${n.replace(/\D/g, "")}`;
  return (
    <span className="cbs">
      <a className="cb" aria-label={`Call ${n}`} href={`tel:${t}`}><Ic n="phone" /><span className="tx">Call</span></a>
      <a className="cb wa" aria-label={`WhatsApp ${n}`} href={`https://wa.me/${waNum(n)}`} target="_blank" rel="noopener noreferrer"><Ic n="chat" /><span className="tx">WhatsApp</span></a>
    </span>
  );
}
