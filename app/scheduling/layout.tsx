"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isStaff, type Me } from "@/lib/scheduling";
import { MeContext } from "./MeContext";

export default function SchedulingLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "denied">("loading");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase.auth.getUser();
      const email = data.user?.email;
      if (!email) {
        router.replace("/login");
        return;
      }
      const { data: row } = await supabase
        .from("app_users")
        .select("email, full_name, roles, centre_ids, active")
        .eq("email", email.toLowerCase())
        .maybeSingle();
      if (cancelled) return;
      if (!row || !row.active || !row.roles?.length) {
        setState("denied");
        return;
      }
      setMe(row as Me);
      setState("ok");
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  if (state === "loading") return <p className="p-8 text-sm text-gray-500">Loading…</p>;
  if (state === "denied" || !me)
    return (
      <main className="mx-auto max-w-md p-8">
        <h1 className="mb-2 text-xl font-semibold text-[#1F2A63]">No access yet</h1>
        <p className="text-sm text-gray-600">
          Your login is not set up for program scheduling. Ask the scheduling team to add your email.
        </p>
      </main>
    );

  const tab = (href: string, label: string) => (
    <Link
      href={href}
      className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
        pathname === href ? "bg-[#1F2A63] text-white" : "text-[#1F2A63] hover:bg-[#1F2A63]/10"
      }`}
    >
      {label}
    </Link>
  );

  return (
    <MeContext.Provider value={me}>
      <div className="min-h-[calc(100vh-4rem)] bg-[#F7F4EE]">
        <div className="border-b border-[#E2DED3] bg-white">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2 px-4 py-3">
            <span className="mr-3 text-sm font-semibold text-[#1F2A63]">Program scheduling</span>
            {tab("/scheduling", isStaff(me) ? "All requests" : "My requests")}
            {tab("/scheduling/new", "New request")}
            {isStaff(me) && tab("/scheduling/share", "Shared list")}
            <span className="ml-auto text-xs text-gray-500">{me.full_name ?? me.email}</span>
            <button
              className="text-xs text-[#1F2A63] underline"
              onClick={async () => {
                await supabase.auth.signOut();
                router.push("/login");
              }}
            >
              Sign out
            </button>
          </div>
        </div>
        <div className="mx-auto max-w-5xl px-4 py-6">{children}</div>
      </div>
    </MeContext.Provider>
  );
}
