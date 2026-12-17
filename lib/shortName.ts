/**
 * Short names for narrow spaces (phone column heads, chips).
 * The first real word of the name is used ("Ebin Baby" shows "Ebin"). Leading initials are skipped ("K S Nikhil" shows "Nikhil").
 * When two people would show the same short name, both get the other words as initials ("Nikhil K.", "Nikhil P."),
 * and if that is still the same, the full name. The check runs over everyone, so a person's short name is the same on every screen.
 */
type P = { id: string; name: string };

const words = (n: string) => n.trim().split(/\s+/).filter(Boolean);
const bare = (w: string) => w.replace(/\./g, "");

export function shortNames(people: P[]): Map<string, string> {
  const info = people.map((p) => {
    const w = words(p.name);
    let at = w.findIndex((x) => bare(x).length > 2);
    if (at < 0) at = 0;
    const primary = w[at] ?? p.name;
    const rest = w.filter((_, i) => i !== at).map((x) => bare(x).charAt(0).toUpperCase()).filter(Boolean);
    return { id: p.id, full: p.name, primary, withInit: rest.length ? `${primary} ${rest.join(".")}.` : primary };
  });
  const count = (f: (x: (typeof info)[number]) => string) => {
    const m = new Map<string, number>();
    info.forEach((x) => m.set(f(x).toLowerCase(), (m.get(f(x).toLowerCase()) ?? 0) + 1));
    return m;
  };
  const byPrimary = count((x) => x.primary);
  const byInit = count((x) => x.withInit);
  const out = new Map<string, string>();
  info.forEach((x) => {
    if ((byPrimary.get(x.primary.toLowerCase()) ?? 0) <= 1) out.set(x.id, x.primary);
    else if ((byInit.get(x.withInit.toLowerCase()) ?? 0) <= 1) out.set(x.id, x.withInit);
    else out.set(x.id, x.full);
  });
  return out;
}
