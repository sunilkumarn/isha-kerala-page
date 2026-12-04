"use client";

import "./sheets.css";
import "./scheduling.css";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Hanken_Grotesk } from "next/font/google";
import { supabase } from "@/lib/supabase";
import { canTemplates, isAdmin, isCreative, isCreativeCoordinator, isStaff, type Me } from "@/lib/scheduling";
import { MeContext } from "./MeContext";
import { Ic } from "./Icons";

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
        .select("email, full_name, phone, roles, centre_ids, active")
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

  // Someone who is only on the creative or communication team starts on the Creatives page.
  useEffect(() => {
    if (state === "ok" && me && !isStaff(me) && !me.roles.includes("requester") && pathname === "/scheduling") {
      if (me.roles.includes("communication")) router.replace("/scheduling/communication");
      else if (isCreative(me)) router.replace("/scheduling/creatives");
    }
  }, [state, me, pathname, router]);

  if (state === "loading") return <div className={`sch ${hanken.variable}`}><div className="w"><p className="sub">Loading…</p></div></div>;
  if (state === "denied" || !me)
    return (
      <div className={`sch ${hanken.variable}`}>
        <main className="w">
          <div className="card">
            <h2>No access yet</h2>
            <p className="sub">Your login is not set up for program scheduling. Ask the scheduling team to add your email.</p>
          </div>
        </main>
      </div>
    );

  // A volunteer who is only on the creative team sees just the Creatives page.
  const creativeOnly = !isStaff(me) && (isCreative(me) || me.roles.includes("communication")) && !me.roles.includes("requester");
  const items: [string, string, string, boolean][] = creativeOnly ? [] : [
    ["home", isStaff(me) ? "Home" : "My requests", "/scheduling", pathname === "/scheduling"],
    ["plus", "New request", "/scheduling/new", pathname === "/scheduling/new"],
  ];
  if (isStaff(me)) items.push(["calendar", "Ishanga scheduling", "/scheduling/ishangas", pathname.startsWith("/scheduling/ishangas")]);
  if (isStaff(me)) items.push(["calendar", "Upcoming list", "/scheduling/share", pathname.startsWith("/scheduling/share")]);
  if (me.roles.includes("communication") || isAdmin(me)) items.push(["chat", "Communication", "/scheduling/communication", pathname.startsWith("/scheduling/communication")]);
  if (isCreative(me) || me.roles.includes("communication")) items.push(["image", "Creatives", "/scheduling/creatives", pathname.startsWith("/scheduling/creatives")]);
  if (isAdmin(me)) items.push(["users", "People", "/scheduling/people", pathname.startsWith("/scheduling/people")]);
  const sets: [string, string, string][] = [];
  if (isStaff(me)) sets.push(["sliders", "Program setup", "/scheduling/settings/program-setup"]);
  if (isAdmin(me)) sets.push(["tag", "Plan labels", "/scheduling/settings/plan-labels"]);
  if (isStaff(me)) sets.push(["ext", "Short links", "/scheduling/settings/short-links"]);
  if (canTemplates(me)) sets.push(["file", "Templates", "/scheduling/settings/templates"]);
  if (isCreativeCoordinator(me)) sets.push(["file", "Source files", "/scheduling/settings/source-files"]);
  if (me.roles.some((x) => x === "admin" || x === "scheduling" || x === "hatha_scheduling")) sets.push(["building", "Institutions", "/scheduling/settings/institutions"]);
  if (isAdmin(me)) sets.push(["building", "Venues", "/scheduling/settings/venues"]);
  if (isAdmin(me)) sets.push(["pin", "Centres", "/scheduling/settings/centres"], ["rupee", "Fees", "/scheduling/settings/fees"]);
  if (sets.length) items.push(["sliders", "Settings", sets[0][2], pathname.startsWith("/scheduling/settings")]);
  const inSettings = pathname.startsWith("/scheduling/settings");

  return (
    <MeContext.Provider value={me}>
      <div className={`sch ${hanken.variable}`}>
        <header className="bar">
          <div className="inr">
            <div className="brand"><Logo /><span>Kerala Programs</span></div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <button className="o sm" style={{ color: "#fff", borderColor: "#4A6AA3" }} onClick={() => router.push("/scheduling/account")}>Change password</button>
              <button
                className="o sm"
                style={{ color: "#fff", borderColor: "#4A6AA3" }}
                onClick={async () => {
                  await supabase.auth.signOut();
                  router.push("/login");
                }}
              >
                Sign out
              </button>
              <div id="who" title={me.full_name ?? me.email}>{(me.full_name ?? me.email).slice(0, 1).toUpperCase()}</div>
            </div>
          </div>
          <div className="tools">
            {items.map(([icon, label, href, on]) => (
              <button key={label} className={on ? "on" : ""} onClick={() => router.push(href)}><Ic n={icon} />{label}</button>
            ))}
          </div>
        </header>
        <div id="sch-tbar" className={`tbar${pathname === "/scheduling" ? " home" : ""}`}>
          {inSettings && (
            <div className="inr" role="tablist">
              {sets.map(([icon, label, href]) => (
                <button key={label} className={`tb ${pathname.startsWith(href) ? "on" : ""}`} role="tab" aria-selected={pathname.startsWith(href)} onClick={() => router.push(href)}><Ic n={icon} />{label}</button>
              ))}
            </div>
          )}
        </div>
        <div className="w">{children}</div>
      </div>
    </MeContext.Provider>
  );
}
