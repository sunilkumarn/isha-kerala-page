"use client";

import "./sheets.css";
import "./scheduling.css";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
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
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase.auth.getUser();
      const email = data.user?.email;
      if (!email) {
        router.replace("/login");
        return;
      }
      // plans_for arrives with SQL 95. Until it exists, sign in without it rather than refusing everyone.
      let { data: row, error: rowErr } = await supabase
        .from("app_users")
        .select("email, full_name, phone, roles, centre_ids, active, plans_for")
        .eq("email", email.toLowerCase())
        .maybeSingle();
      if (rowErr) {
        const r2 = await supabase.from("app_users").select("email, full_name, phone, roles, centre_ids, active").eq("email", email.toLowerCase()).maybeSingle();
        row = r2.data as typeof row;
      }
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

  // The account menu closes on a click elsewhere or Escape.
  useEffect(() => {
    if (!menu) return;
    const down = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [menu]);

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
  if (isStaff(me)) items.push(["calendar", "Ishanga Calendar", "/scheduling/ishangas", pathname.startsWith("/scheduling/ishangas")]);
  if (isStaff(me)) items.push(["users", "Satsang Ishanga Calendar", "/scheduling/satsang", pathname.startsWith("/scheduling/satsang")]);
  if (isStaff(me)) items.push(["share", "Share upcoming programs", "/scheduling/share", pathname.startsWith("/scheduling/share")]);
  // Work flows from the creative team to the communication team, so they sit in that order.
  if (isCreative(me) || me.roles.includes("communication")) items.push(["image", "Creatives", "/scheduling/creatives", pathname.startsWith("/scheduling/creatives")]);
  if (me.roles.includes("communication") || isAdmin(me)) items.push(["chat", "Communication", "/scheduling/communication", pathname.startsWith("/scheduling/communication")]);
  // Settings tabs, grouped: Team, Programs, Places, Web.
  const sets: [string, string, string, string][] = [];
  if (isAdmin(me)) sets.push(["users", "People", "/scheduling/people", "Team"]);
  if (isStaff(me)) sets.push(["sliders", "Program setup", "/scheduling/settings/program-setup", "Programs"]);
  if (isAdmin(me)) sets.push(["tag", "Plan labels", "/scheduling/settings/plan-labels", "Programs"]);
  if (isAdmin(me)) sets.push(["rupee", "Fees", "/scheduling/settings/fees", "Programs"]);
  if (canTemplates(me)) sets.push(["mail", "Templates", "/scheduling/settings/templates", "Programs"]);
  if (isAdmin(me)) sets.push(["map", "Centres", "/scheduling/settings/centres", "Places"]);
  if (isAdmin(me)) sets.push(["pin", "Venues", "/scheduling/settings/venues", "Places"]);
  if (me.roles.some((x) => x === "admin" || x === "scheduling" || x === "hatha_scheduling")) sets.push(["building", "Private institutions", "/scheduling/settings/institutions", "Places"]);
  if (isStaff(me)) sets.push(["ext", "Short links", "/scheduling/settings/short-links", "Web"]);
  if (isCreativeCoordinator(me)) sets.push(["folder", "Source files", "/scheduling/settings/source-files", "Web"]);
  const inSettings = pathname.startsWith("/scheduling/settings") || pathname.startsWith("/scheduling/people");
  if (sets.length) items.push(["gear", "Settings", sets[0][2], inSettings]);

  return (
    <MeContext.Provider value={me}>
      <div className={`sch ${hanken.variable}`}>
        <header className="bar">
          <div className="inr">
            <div className="brand"><Logo /><span>Kerala Programs</span></div>
            <div className="acct" ref={menuRef}>
              <button id="who" type="button" aria-haspopup="menu" aria-expanded={menu} aria-label="Account menu" title={me.full_name ?? me.email} onClick={() => setMenu(!menu)}>{(me.full_name ?? me.email).slice(0, 1).toUpperCase()}</button>
              {menu && (
                <div className="acm" role="menu">
                  <div className="acn"><b>{me.full_name ?? me.email}</b><span>{me.email}</span></div>
                  <button role="menuitem" onClick={() => { setMenu(false); router.push("/scheduling/account"); }}><Ic n="key" />Change password</button>
                  <button role="menuitem" onClick={async () => { setMenu(false); await supabase.auth.signOut(); router.push("/login"); }}><Ic n="logout" />Sign out</button>
                </div>
              )}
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
              {sets.map(([icon, label, href, grp], i) => (
                <span key={label} className="tbw">
                  {i === 0 || sets[i - 1][3] !== grp ? <span className="tbg">{grp}</span> : null}
                  <button className={`tb ${pathname.startsWith(href) ? "on" : ""}`} role="tab" aria-selected={pathname.startsWith(href)} onClick={() => router.push(href)}><Ic n={icon} />{label}</button>
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="w">{children}</div>
      </div>
    </MeContext.Provider>
  );
}
