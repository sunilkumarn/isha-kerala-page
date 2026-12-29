"use client";

import { usePathname } from "next/navigation";
import { canSettings, isCreativeCoordinator, isWebsiteAdmin } from "@/lib/scheduling";
import { useMe } from "../MeContext";

// The old /admin site's pages: the website admin's (and an admin's). The database (sql/186) is the real check.
const WEBSITE = ["website-sessions", "website-programs", "centre-images", "volunteering"].map((x) => `/scheduling/settings/${x}`);

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const me = useMe();
  const path = usePathname();
  // Source files belong to the creative coordinator; every other Settings page keeps its own rule.
  const ok = WEBSITE.some((p) => path.startsWith(p)) ? isWebsiteAdmin(me)
    : path.startsWith("/scheduling/settings/mandala") ? !!me?.roles.some((r) => r === "admin" || r === "mandala_scheduling")
    : path === "/scheduling/settings" ? canSettings(me) || isWebsiteAdmin(me)
    : path.startsWith("/scheduling/settings/source-files") || path.startsWith("/scheduling/settings/custom-creatives") ? isCreativeCoordinator(me)
    : path.startsWith("/scheduling/settings/program-setup") ? canSettings(me) || isCreativeCoordinator(me)
    : path.startsWith("/scheduling/settings/contacts") ? canSettings(me) || (!!me?.roles.includes("requester") && me.centre_ids.length > 0)
    : canSettings(me);
  if (!ok) return <div className="card"><h2>Not available</h2><p className="sub">This page is not available for your login.</p></div>;
  return <>{children}</>;
}
