"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { canTemplates, isCreativeCoordinator, isStaff, isWebsiteAdmin } from "@/lib/scheduling";
import { useMe } from "../MeContext";

export default function SettingsIndex() {
  const me = useMe();
  const router = useRouter();
  useEffect(() => {
    router.replace(isStaff(me) ? "/scheduling/settings/program-setup" : canTemplates(me) ? "/scheduling/settings/templates" : isCreativeCoordinator(me) ? "/scheduling/settings/source-files" : isWebsiteAdmin(me) ? "/scheduling/settings/website-sessions" : me?.roles.includes("requester") && me.centre_ids.length > 0 ? "/scheduling/settings/contacts" : "/scheduling");
  }, [me, router]);
  return <p className="sub">Loading…</p>;
}
