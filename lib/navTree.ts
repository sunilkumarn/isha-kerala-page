/**
 * The /scheduling menu, two levels: the top bar's areas and one sub-bar of the open area's items.
 * Pure: the role checks come in as `h` (from lib/scheduling), so the tests can print every role's menu.
 * Who sees an item is exactly as before the flattening; only the grouping changed.
 */
import type { Me } from "./scheduling";

export type Helpers = {
  isStaff: (m: Me | null) => boolean; isAdmin: (m: Me | null) => boolean; isCreative: (m: Me | null) => boolean;
  isCreativeCoordinator: (m: Me | null) => boolean; canTemplates: (m: Me | null) => boolean; isCentreOnly: (m: Me | null) => boolean;
  isHathaOnly: (m: Me | null) => boolean;
};
export type NavItem = { icon: string; label: string; href: string; on: boolean; pages?: NavItem[] };
export type Area = { key: string; icon: string; label: string; items: NavItem[]; right?: boolean };
/** The creative stages, the Creatives page's tabs (?t=<key>). */
export const CREATIVE_STAGES: [string, string][] = [["make", "To make"], ["assigned", "Assigned"], ["review", "Under review"], ["ready", "Approved"], ["cx", "Cancelled"]];

/** Roles with no requests of their own: no Home, no New request. */
const NO_REQUEST_ROLES = ["website_admin", "mandala_scheduling"];
const GROUP_ROLES = ["mandala_scheduling"];
const only = (me: Me | null, list: string[]) => !!me && me.roles.length > 0 && me.roles.every((x) => list.includes(x));
export const noRequests = (me: Me | null) => only(me, NO_REQUEST_ROLES);
/** Mandala Scheduling and nothing else: the groups pages are all they have. */
export const groupsOnly = (me: Me | null) => only(me, GROUP_ROLES);
/** Where a person without requests starts instead of /scheduling; null: they start on Home. */
export function landing(me: Me | null): string | null {
  if (!me || !noRequests(me)) return null;
  return me.roles.includes("mandala_scheduling") ? "/scheduling/mandala" : "/scheduling/settings/website-sessions";
}
const inPage = (p: string, h: string) => p === h || p.startsWith(`${h}/`);
/** A page typed or linked that a groups-only person does not have. */
export const outsideGroups = (me: Me | null, path: string) =>
  groupsOnly(me) && !["/scheduling", "/scheduling/groups", "/scheduling/account", "/scheduling/mandala", "/scheduling/settings/mandala"].some((h) => (h === "/scheduling" ? path === h : inPage(path, h)));

const starts = (p: string, h: string) => p === h || p.startsWith(`${h}/`) || p.startsWith(`${h}?`);

/** The one place that says which area and item a page belongs to. A query in an item's href (?t=make) must match the address too;
 *  "param=" with no value means the address must NOT have it (the area's first tab). */
export function navTree(me: Me, pathname: string, h: Helpers, search = ""): Area[] {
  const qs = new URLSearchParams(search);
  const matches = (href: string) => {
    const [path, q] = href.split("?");
    if (!starts(pathname, path)) return false;
    if (!q) return true;
    if (pathname !== path) return false;
    return [...new URLSearchParams(q)].every(([k, v]) => (v ? qs.get(k) === v : !qs.get(k)));
  };
  const it = (icon: string, label: string, href: string, pages?: NavItem[]): NavItem =>
    ({ icon, label, href: (pages?.[0]?.href ?? href).replace(/[?&][a-z]+=(?=&|$)/g, ""), on: pages ? pages.some((x) => x.on) : matches(href), pages });
  const r = (x: string) => me.roles.includes(x as Me["roles"][number]);
  const areas: Area[] = [];
  const centreOnly = h.isCentreOnly(me);
  const hathaOnly = h.isHathaOnly(me);   // Hatha programs only: no Calendars area, and no Short links (no Hatha program has one)
  const teamOnly = !h.isStaff(me) && (h.isCreative(me) || r("communication"));

  // WhatsApp groups: Mandala Scheduling and admin have both pages, communication reads the list and keeps the counts, a centre coordinator has their own centres' groups.
  const manages = r("mandala_scheduling") || h.isAdmin(me), gr: NavItem[] = [];
  if (manages) gr.push(it("lotus", "Mandala Home", "/scheduling/mandala"));
  if (manages || r("communication")) gr.push(it("users", "Groups", "/scheduling/groups"));
  else if (r("requester") && me.centre_ids.length > 0) gr.push(it("users", "My groups", "/scheduling/groups"));
  const groups: Area[] = gr.length ? [{ key: "gr", icon: "users", label: gr[gr.length - 1].label, items: gr }] : [];
  const mandalaSet: NavItem[] = manages ? [it("lotus", "Mandala", "/scheduling/settings/mandala")] : [];

  if (centreOnly) {
    return [
      { key: "home", icon: "inbox", label: "Home", items: [{ icon: "inbox", label: "Home", href: "/scheduling", on: pathname === "/scheduling" }] },
      { key: "venues", icon: "pin", label: "Venues", items: [it("pin", "Venues", "/scheduling/venues")] },
      { key: "contacts", icon: "phone", label: "Contacts", items: [it("phone", "Contacts", "/scheduling/contacts")] },
      ...groups,
      ...(mandalaSet.length ? [{ key: "set", icon: "gear", label: "Settings", items: mandalaSet, right: true }] : []),
    ];
  }
  if (!teamOnly && !noRequests(me)) areas.push({ key: "home", icon: "home", label: h.isStaff(me) ? "Home" : "My requests", items: [{ icon: "home", label: h.isStaff(me) ? "Home" : "My requests", href: "/scheduling", on: pathname === "/scheduling" }] });

  const cal: NavItem[] = [];
  if (h.isStaff(me) && !hathaOnly) {
    cal.push(it("calendar", "Ishanga Calendar", "/scheduling/ishangas"));
    if (r("scheduling") || h.isAdmin(me)) cal.push(it("list", "Program Calendar", "/scheduling/program-calendar"));
    cal.push(it("users", "Satsang Ishanga Calendar", "/scheduling/satsang"),
      it("calendar", "Ishanga calendar sync", "/scheduling/settings/ishanga-sync"), it("share", "Share upcoming programs", "/scheduling/share"));
  }
  if (cal.length) areas.push({ key: "cal", icon: "calendar", label: "Calendars", items: cal });

  // Creatives: the creative coordinator (and admin) works the page by stage, so each stage is a tab; others have the one page.
  const cr: NavItem[] = [];
  if (h.isCreativeCoordinator(me)) {
    cr.push(it("chart", "Dashboard", "/scheduling/creatives?t="));
    for (const [k, l] of CREATIVE_STAGES) cr.push(it("", l, `/scheduling/creatives?t=${k}`));
    cr.push(it("image", "Custom creatives", "/scheduling/settings/custom-creatives"));
  } else if (h.isCreative(me) || r("communication")) cr.push(it("image", "Creatives", "/scheduling/creatives"));
  if (cr.length) areas.push({ key: "cr", icon: "image", label: "Creatives", items: cr });

  const cm: NavItem[] = [];
  if (r("communication") || h.isAdmin(me)) cm.push(it("chart", "Dashboard", "/scheduling/communication?tab="), it("image", "Central creatives", "/scheduling/communication?tab=central"));
  if (h.canTemplates(me)) cm.push(it("mail", "Messages", "/scheduling/settings/templates"));
  if (cm.length) areas.push({ key: "cm", icon: "chat", label: "Communication", items: cm });

  areas.push(...groups);

  if (teamOnly && r("requester")) areas.push({ key: "mine", icon: "home", label: "My requests", items: [{ icon: "home", label: "My requests", href: "/scheduling", on: pathname === "/scheduling" }] });

  const st: NavItem[] = [];
  if (h.isAdmin(me) || r("communication")) st.push(it("users", "Team", "/scheduling/people"));
  else if (r("scheduling")) st.push(it("users", "Volunteers", "/scheduling/people?w=vol"));   // the scheduling team keeps the volunteers; the rest of People is the admin's
  if (h.isStaff(me) || h.isCreativeCoordinator(me)) st.push(it("sliders", "Program setup", "/scheduling/settings/program-setup"));
  if (h.isAdmin(me)) st.push(it("tag", "Plan labels", "/scheduling/settings/plan-labels"), it("rupee", "Fees", "/scheduling/settings/fees"));
  st.push(...mandalaSet);
  const places: NavItem[] = [];
  if (h.isAdmin(me)) places.push(it("map", "Centres", "/scheduling/settings/centres"), it("pin", "Venues", "/scheduling/settings/venues"), it("pin", "Boarding points", "/scheduling/settings/boarding-points"), it("pin", "Temples", "/scheduling/settings/temples"));
  if (me.roles.some((x) => x === "admin" || x === "scheduling" || x === "hatha_scheduling")) places.push(it("building", "Private institutions", "/scheduling/settings/institutions"));
  if (places.length) st.push(it("map", "Places", "", places));
  const web: NavItem[] = [];
  if (h.isStaff(me) && (!hathaOnly || r("web_update"))) web.push(it("ext", "Short links", "/scheduling/settings/short-links"));
  if (h.isStaff(me) || (!centreOnly && r("requester") && me.centre_ids.length > 0)) web.push(it("phone", "Contacts", "/scheduling/settings/contacts"));
  if (h.isCreativeCoordinator(me)) web.push(it("folder", "Source files", "/scheduling/settings/source-files"));
  if (h.isAdmin(me) || r("website_admin")) web.push(it("calendar", "Website sessions", "/scheduling/settings/website-sessions"), it("sliders", "Website programs", "/scheduling/settings/website-programs"),
    it("image", "Centre images", "/scheduling/settings/centre-images"), it("users", "Volunteering interest", "/scheduling/settings/volunteering"));
  if (web.length) st.push(it("ext", "Website", "", web));
  if (st.length) areas.push({ key: "set", icon: "gear", label: "Settings", items: st, right: true });
  return areas;
}

/** Every page a person can reach from the menu (an item's own pages included), for the before/after check. */
export const reachable = (areas: Area[]) => areas.flatMap((a) => a.items.flatMap((i) => (i.pages ? i.pages.map((p) => p.href) : [i.href]))).map((x) => x.split("?")[0]).filter((x, i, all) => all.indexOf(x) === i).sort();
