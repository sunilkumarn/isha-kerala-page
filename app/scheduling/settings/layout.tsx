"use client";

import { usePathname } from "next/navigation";
import { canSettings, isCreativeCoordinator } from "@/lib/scheduling";
import { useMe } from "../MeContext";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const me = useMe();
  const path = usePathname();
  // Source files belong to the creative coordinator; every other Settings page keeps its own rule.
  const ok = path.startsWith("/scheduling/settings/source-files") || path.startsWith("/scheduling/settings/custom-creatives") ? isCreativeCoordinator(me)
    : path.startsWith("/scheduling/settings/program-setup") ? canSettings(me) || isCreativeCoordinator(me)
    : path.startsWith("/scheduling/settings/contacts") ? canSettings(me) || (!!me?.roles.includes("requester") && me.centre_ids.length > 0)
    : canSettings(me);
  if (!ok) return <div className="card"><h2>Not available</h2><p className="sub">This page is not available for your login.</p></div>;
  return <>{children}</>;
}
