"use client";

import "./scheduling.css";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Hanken_Grotesk } from "next/font/google";
import { supabase } from "@/lib/supabase";
import { canSettings, isAdmin, isStaff, type Me } from "@/lib/scheduling";
import { MeContext } from "./MeContext";

const hanken = Hanken_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-hanken", display: "swap" });

function Logo() {
  return (
    <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
      <defs>
        <linearGradient id="schlg" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FFF3C9" /><stop offset=".55" stopColor="#FFB247" /><stop offset="1" stopColor="#F07F1E" stopOpacity=".35" /></linearGradient>
        <clipPath id="schlc"><circle cx="24" cy="24" r="22" /></clipPath>
      </defs>
      <circle cx="24" cy="24" r="22" fill="#12326B" />
      <g clipPath="url(#schlc)"><path d="M37 8 L2 28 L12 48 L26 48 Z" fill="url(#schlg)" /></g>
      <circle cx="24" cy="24" r="22" fill="none" stroke="#F07F1E" strokeWidth="1.8" />
      <circle cx="37" cy="10" r="3.8" fill="#FFF8DC" />
    </svg>
  );
}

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

  if (state === "loading") return <div className={`sch ${hanken.variable}`}><p className="sch-main sub">Loading…</p></div>;
  if (state === "denied" || !me)
    return (
      <div className={`sch ${hanken.variable}`}>
        <main className="sch-main">
          <div className="card">
            <h2>No access yet</h2>
            <p className="sub">Your login is not set up for program scheduling. Ask the scheduling team to add your email.</p>
          </div>
        </main>
      </div>
    );

  const tab = (href: string, label: string) => (
    <Link href={href} className={pathname === href ? "on" : ""}>{label}</Link>
  );

  return (
    <MeContext.Provider value={me}>
      <div className={`sch ${hanken.variable}`}>
        <header className="sch-bar">
          <div>
            <span className="sch-brand"><Logo />Kerala Program Scheduling</span>
            <nav className="sch-nav">
              {tab("/scheduling", isStaff(me) ? "Home" : "My requests")}
              {tab("/scheduling/new", "New request")}
              {isStaff(me) && tab("/scheduling/ishangas", "Ishanga scheduling")}
              {isStaff(me) && tab("/scheduling/share", "Upcoming list")}
              {isAdmin(me) && tab("/scheduling/people", "People")}
              {canSettings(me) && <Link href="/scheduling/settings" className={pathname.startsWith("/scheduling/settings") ? "on" : ""}>Settings</Link>}
            </nav>
            <span style={{ marginLeft: "auto", fontSize: 13, opacity: 0.85 }}>{me.full_name ?? me.email}</span>
            <button
              style={{ background: "none", border: 0, color: "inherit", textDecoration: "underline", fontSize: 13, cursor: "pointer" }}
              onClick={async () => {
                await supabase.auth.signOut();
                router.push("/login");
              }}
            >
              Sign out
            </button>
          </div>
        </header>
        <main className="sch-main">{children}</main>
      </div>
    </MeContext.Provider>
  );
}
