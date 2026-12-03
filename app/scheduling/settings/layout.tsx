"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { canSettings, canTemplates, isAdmin, isStaff } from "@/lib/scheduling";
import { useMe } from "../MeContext";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const me = useMe();
  const pathname = usePathname();
  if (!canSettings(me)) return <div className="card"><h2>Not available</h2><p className="sub">Settings are for the scheduling volunteers.</p></div>;
  const tab = (href: string, label: string) => <Link href={href} className={pathname.startsWith(href) ? "on" : ""}>{label}</Link>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <h1>Settings</h1>
      <div className="tabs">
        {isStaff(me) && tab("/scheduling/settings/program-setup", "Program setup")}
        {isStaff(me) && tab("/scheduling/settings/plan-labels", "Plan labels")}
        {canTemplates(me) && tab("/scheduling/settings/templates", "Templates")}
        {isAdmin(me) && tab("/scheduling/settings/venues", "Venues")}
        {isStaff(me) && tab("/scheduling/settings/centres", "Centres")}
        {isStaff(me) && tab("/scheduling/settings/fees", "Fees")}
      </div>
      {children}
    </div>
  );
}
