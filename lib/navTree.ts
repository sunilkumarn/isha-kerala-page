/**
 * The /scheduling menu, two levels: the top bar's areas and one sub-bar of the open area's items.
 * Pure: the role checks come in as `h` (from lib/scheduling), so the tests can print every role's menu.
 * Who sees an item is exactly as before the flattening; only the grouping changed.
 */
import type { Me } from "./scheduling";

export type Helpers = {
  isStaff: (m: Me | null) => boolean; isAdmin: (m: Me | null) => boolean; isCreative: (m: Me | null) => boolean;
  isCreativeCoordinator: (m: Me | null) => boolean; canTemplates: (m: Me | null) => boolean; isCentreOnly: (m: Me | null) => boolean;
};
export type NavItem = { icon: string; label: string; href: string; on: boolean; pages?: NavItem[] };
/** slot: the area's own page draws its tabs at the start of the sub-bar (Creatives, Communication). */
export type Area = { key: string; icon: string; label: string; items: NavItem[]; slot?: boolean; right?: boolean };

const starts = (p: string, h: string) => p === h || p.startsWith(`${h}/`) || p.startsWith(`${h}?`);

export function navTree(me: Me, pathname: string, h: Helpers): Area[] {
  const it = (icon: string, label: string, href: string, pages?: NavItem[]): NavItem =>
    ({ icon, label, href: pages?.[0]?.href ?? href, on: pages ? pages.some((x) => x.on) : starts(pathname, href), pages });
  const r = (x: string) => me.roles.includes(x as Me["roles"][number]);
  const areas: Area[] = [];
  const centreOnly = h.isCentreOnly(me);
  const teamOnly = !h.isStaff(me) && (h.isCreative(me) || r("communication"));

  if (centreOnly) {
    return [
      { key: "home", icon: "inbox", label: "Home", items: [{ icon: "inbox", label: "Home", href: "/scheduling", on: pathname === "/scheduling" }] },
      { key: "venues", icon: "pin", label: "Venues", items: [it("pin", "Venues", "/scheduling/venues")] },
      { key: "contacts", icon: "phone", label: "Contacts", items: [it("phone", "Contacts", "/scheduling/contacts")] },
    ];
  }
  if (!teamOnly) areas.push({ key: "home", icon: "home", label: h.isStaff(me) ? "Home" : "My requests", items: [{ icon: "home", label: h.isStaff(me) ? "Home" : "My requests", href: "/scheduling", on: pathname === "/scheduling" }] });

  const cal: NavItem[] = [];
  if (h.isStaff(me)) {
    cal.push(it("calendar", "Ishanga Calendar", "/scheduling/ishangas"), it("users", "Satsang Ishanga Calendar", "/scheduling/satsang"),
      it("calendar", "Ishanga calendar sync", "/scheduling/settings/ishanga-sync"), it("share", "Share upcoming programs", "/scheduling/share"));
  }
  if (cal.length) areas.push({ key: "cal", icon: "calendar", label: "Calendars", items: cal });

  const cr: NavItem[] = [];
  if (h.isCreative(me) || r("communication")) cr.push(it("image", "Creatives", "/scheduling/creatives"));
  if (h.isCreativeCoordinator(me)) cr.push(it("image", "Custom creatives", "/scheduling/settings/custom-creatives"));
  if (cr.length) areas.push({ key: "cr", icon: "image", label: "Creatives", items: cr, slot: cr[0].href === "/scheduling/creatives" });

  const cm: NavItem[] = [];
  if (r("communication") || h.isAdmin(me)) cm.push(it("chat", "Communication", "/scheduling/communication"));
  if (h.canTemplates(me)) cm.push(it("mail", "Messages", "/scheduling/settings/templates"));
  if (cm.length) areas.push({ key: "cm", icon: "chat", label: "Communication", items: cm, slot: cm[0].href === "/scheduling/communication" });

  if (teamOnly && r("requester")) areas.push({ key: "mine", icon: "home", label: "My requests", items: [{ icon: "home", label: "My requests", href: "/scheduling", on: pathname === "/scheduling" }] });

  const st: NavItem[] = [];
  if (h.isAdmin(me) || r("communication")) st.push(it("users", "Team", "/scheduling/people"));
  if (h.isStaff(me) || h.isCreativeCoordinator(me)) st.push(it("sliders", "Program setup", "/scheduling/settings/program-setup"));
  if (h.isAdmin(me)) st.push(it("tag", "Plan labels", "/scheduling/settings/plan-labels"), it("rupee", "Fees", "/scheduling/settings/fees"));
  const places: NavItem[] = [];
  if (h.isAdmin(me)) places.push(it("map", "Centres", "/scheduling/settings/centres"), it("pin", "Venues", "/scheduling/settings/venues"), it("pin", "Temples", "/scheduling/settings/temples"));
  if (me.roles.some((x) => x === "admin" || x === "scheduling" || x === "hatha_scheduling")) places.push(it("building", "Private institutions", "/scheduling/settings/institutions"));
  if (places.length) st.push(it("map", "Places", "", places));
  const web: NavItem[] = [];
  if (h.isStaff(me)) web.push(it("ext", "Short links", "/scheduling/settings/short-links"));
  if (h.isStaff(me) || (!centreOnly && r("requester") && me.centre_ids.length > 0)) web.push(it("phone", "Contacts", "/scheduling/settings/contacts"));
  if (h.isCreativeCoordinator(me)) web.push(it("folder", "Source files", "/scheduling/settings/source-files"));
  if (web.length) st.push(it("ext", "Website", "", web));
  if (st.length) areas.push({ key: "set", icon: "gear", label: "Settings", items: st, right: true });
  return areas;
}

/** Every page a person can reach from the menu (an item's own pages included), for the before/after check. */
export const reachable = (areas: Area[]) => areas.flatMap((a) => a.items.flatMap((i) => (i.pages ? i.pages.map((p) => p.href) : [i.href]))).filter((x, i, all) => all.indexOf(x) === i).sort();
