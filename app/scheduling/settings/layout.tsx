"use client";

import { canSettings } from "@/lib/scheduling";
import { useMe } from "../MeContext";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const me = useMe();
  if (!canSettings(me)) return <div className="card"><h2>Not available</h2><p className="sub">Settings are for the scheduling volunteers.</p></div>;
  return <>{children}</>;
}
