"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { canTemplates, isStaff } from "@/lib/scheduling";
import { useMe } from "../MeContext";

export default function SettingsIndex() {
  const me = useMe();
  const router = useRouter();
  useEffect(() => {
    router.replace(isStaff(me) ? "/scheduling/settings/program-setup" : canTemplates(me) ? "/scheduling/settings/templates" : "/scheduling");
  }, [me, router]);
  return <p className="sub">Loading…</p>;
}
