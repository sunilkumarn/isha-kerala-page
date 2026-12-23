"use client";

import "./sheets.css";
import "./scheduling.css";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Hanken_Grotesk } from "next/font/google";
import { supabase } from "@/lib/supabase";
import { canTemplates, isAdmin, isCentreOnly, isCreative, isCreativeCoordinator, isStaff, type Me } from "@/lib/scheduling";
import { MeContext } from "./MeContext";
import { Ic } from "./Icons";
import { Logo } from "./Logo";
import Bell from "./Bell";
import { CentreChoiceProvider, CentreNewRequest, CentrePicker } from "./CentreChoice";

const hanken = Hanken_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-hanken", display: "swap" });


function PassThrough({ children }: { ids: string[]; pathname: string; children: React.ReactNode }) {
  return <>{children}</>;
}

export default function SchedulingLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "denied">("loading");
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [tm, setTm] = useState<{ k: string; x: number; y: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase.auth.getUser();
      const email = data.user?.email;
      if (!email) {
        router.replace("/login");
        return;
      }
      // plans_for arrives with SQL 95 and bell_seen_at with SQL 105. Until they exist, sign in without them rather than refusing everyone.
      const who = email.toLowerCase();
      let { data: row, error: rowErr } = await supabase
        .from("app_users")
        .select("email, full_name, phone, roles, centre_ids, active, plans_for, bell_seen_at")
        .eq("email", who)
        .maybeSingle();
      if (rowErr) {
        const r1 = await supabase.from("app_users").select("email, full_name, phone, roles, centre_ids, active, plans_for").eq("email", who).maybeSingle();
        row = r1.data as typeof row;
        if (r1.error) {
          const r2 = await supabase.from("app_users").select("email, full_name, phone, roles, centre_ids, active").eq("email", who).maybeSingle();
          row = r2.data as typeof row;
        }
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

  // The Calendars and More menus close on a click elsewhere, Escape or a page change.
  useEffect(() => { setTm(null); }, [pathname]);
  useEffect(() => {
    if (!tm) return;
    const down = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest(".tmenu,.tmbtn")) setTm(null); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setTm(null); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [tm]);

  // Someone on the creative or communication team (and not scheduling staff) starts on their own page, even if they also raise requests for a centre.
  useEffect(() => {
    if (state === "ok" && me && !isStaff(me) && pathname === "/scheduling" && (isCreative(me) || me.roles.includes("communication"))) {
      // Only when the session starts, so "My requests" stays reachable for someone who also raises requests.
      let landed = false;
      try { landed = sessionStorage.getItem("sch.landed") === "1"; sessionStorage.setItem("sch.landed", "1"); } catch { /* start page only */ }
      if (landed && me.roles.includes("requester")) return;
      if (me.roles.includes("communication")) router.replace("/scheduling/communication");
      else router.replace("/scheduling/creatives");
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
  // On the creative or communication team without scheduling: no request pipeline. Someone who also raises requests for a centre keeps a "My requests" link.
  const teamOnly = !isStaff(me) && (isCreative(me) || me.roles.includes("communication"));
  // A centre coordinator (and nothing else) has three places: Home (their requests list, same route), their venues and their contact numbers.
  const centreOnly = isCentreOnly(me);
  const items: [string, string, string, boolean][] = teamOnly ? [] : centreOnly ? [
    ["inbox", "Home", "/scheduling", pathname === "/scheduling"],
    ["pin", "Venues", "/scheduling/venues", pathname.startsWith("/scheduling/venues")],
    ["phone", "Contacts", "/scheduling/contacts", pathname.startsWith("/scheduling/contacts")],
  ] : [
    ["home", isStaff(me) ? "Home" : "My requests", "/scheduling", pathname === "/scheduling"],
  ];
  const newReq: [string, string, string, boolean] | null = creativeOnly ? null : ["plus", "New request", "/scheduling/new", pathname === "/scheduling/new"];
  const cal: [string, string, string, boolean][] = isStaff(me) ? [
    // The Ishanga Calendar's own filters (IE & Full time by default, 90 day, Guru Pooja, All) are chosen on the page.
    ["calendar", "Ishanga Calendar", "/scheduling/ishangas", pathname.startsWith("/scheduling/ishangas")],
    ["users", "Satsang Ishanga Calendar", "/scheduling/satsang", pathname.startsWith("/scheduling/satsang")],
  ] : [];
  const more: [string, string, string, boolean][] = isStaff(me) ? [["share", "Share upcoming programs", "/scheduling/share", pathname.startsWith("/scheduling/share")]] : [];
  // Work flows from the creative team to the communication team, so they sit in that order.
  if (isCreative(me) || me.roles.includes("communication")) items.push(["image", "Creatives", "/scheduling/creatives", pathname.startsWith("/scheduling/creatives")]);
  if (me.roles.includes("communication") || isAdmin(me)) items.push(["chat", "Communication", "/scheduling/communication", pathname.startsWith("/scheduling/communication")]);
  if (teamOnly && me.roles.includes("requester")) items.push(["home", "My requests", "/scheduling", pathname === "/scheduling"]);
  // Settings tabs, grouped: Team, Programs, Places, Web.
  const sets: [string, string, string, string][] = [];
  if (isAdmin(me)) sets.push(["users", "People", "/scheduling/people", "Team"]);
  else if (me.roles.includes("communication")) sets.push(["users", "Centre communication", "/scheduling/people", "Team"]);
  if (isStaff(me) || isCreativeCoordinator(me)) sets.push(["sliders", "Program setup", "/scheduling/settings/program-setup", "Programs"]);
  if (isCreativeCoordinator(me)) sets.push(["image", "Custom creatives", "/scheduling/settings/custom-creatives", "Programs"]);
  if (isAdmin(me)) sets.push(["tag", "Plan labels", "/scheduling/settings/plan-labels", "Programs"]);
  if (isAdmin(me)) sets.push(["rupee", "Fees", "/scheduling/settings/fees", "Programs"]);
  if (isStaff(me)) sets.push(["calendar", "Ishanga calendar sync", "/scheduling/settings/ishanga-sync", "Programs"]);
  if (canTemplates(me)) sets.push(["mail", "Templates", "/scheduling/settings/templates", "Programs"]);
  if (isAdmin(me)) sets.push(["map", "Centres", "/scheduling/settings/centres", "Places"]);
  if (isAdmin(me)) sets.push(["pin", "Venues", "/scheduling/settings/venues", "Places"]);
  if (isAdmin(me)) sets.push(["pin", "Temples", "/scheduling/settings/temples", "Places"]);
  if (me.roles.some((x) => x === "admin" || x === "scheduling" || x === "hatha_scheduling")) sets.push(["building", "Private institutions", "/scheduling/settings/institutions", "Places"]);
  if (isStaff(me)) sets.push(["ext", "Short links", "/scheduling/settings/short-links", "Website"]);
  if (isStaff(me) || (!centreOnly && me.roles.includes("requester") && me.centre_ids.length > 0)) sets.push(["phone", "Contacts", "/scheduling/settings/contacts", "Website"]);
  if (isCreativeCoordinator(me)) sets.push(["folder", "Source files", "/scheduling/settings/source-files", "Website"]);
  const inSettings = pathname.startsWith("/scheduling/settings") || pathname.startsWith("/scheduling/people");
  const groups = Array.from(new Set(sets.map((x) => x[3])));
  const activeGrp = sets.find((x) => pathname.startsWith(x[2]))?.[3] ?? groups[0];
  const gear: [string, string, string, boolean] | null = sets.length ? ["gear", "Settings", sets[0][2], inSettings] : null;

  const menuBtn = (k: string, icon: string, label: string, list: [string, string, string, boolean][]) => {
    const act = list.some((x) => x[3]);
    return (
      <button key={k} type="button" className={`tmbtn${act ? " on" : ""}`} aria-haspopup="menu" aria-expanded={tm?.k === k} aria-current={act ? "page" : undefined}
        onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setTm(tm?.k === k ? null : { k, x: r.left, y: r.bottom }); }}>
        {icon ? <Ic n={icon} /> : null}{label}<Ic n="down" />
      </button>
    );
  };
  const tmList = tm ? (tm.k === "cal" ? cal : more) : [];

  // A centre coordinator's pages share one centre choice (the picker in the menu bar), so it wraps the whole page.
  const Wrap = centreOnly ? CentreChoiceProvider : PassThrough;
  return (
    <MeContext.Provider value={me}>
      <Wrap ids={me.centre_ids ?? []} pathname={pathname}>
      <div className={`sch ${hanken.variable}${centreOnly ? " cco" : ""}`}>
        <header className="bar">
          <div className="inr">
            <div className="brand"><Logo /><span>Kerala Programs</span></div>
            <div className="rtc">
            {centreOnly && <CentrePicker className="ccp-m" />}
            {(isStaff(me) || me.roles.includes("communication") || isCreativeCoordinator(me)) && <Bell email={me.email} seenAt={me.bell_seen_at} startedOnly={!isStaff(me) && !me.roles.includes("communication")} teams={me.roles.some((x) => x === "admin" || x === "scheduling" || x === "hatha_scheduling") ? "all" : [...(me.roles.includes("web_update") ? ["web"] : []), ...(me.roles.includes("creative_coordinator") ? ["creative"] : []), ...(me.roles.includes("communication") ? ["comm"] : [])]} to={isStaff(me) ? "/scheduling?open=" : me.roles.includes("communication") ? "/scheduling/communication" : "/scheduling/creatives"} />}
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
          </div>
          <div className="tools">
            {items.slice(0, 1).map(([icon, label, href, on]) => (
              <button key={label} className={on ? "on" : ""} aria-current={on ? "page" : undefined} onClick={() => {
                // From another page, Home returns to the tab, filters and page you left. Tapped while on Home, it goes to the dashboard.
                if (href !== "/scheduling") { router.push(href); return; }
                if (pathname === "/scheduling") { window.dispatchEvent(new Event("sch:dash")); return; }
                let back = "";
                try { back = sessionStorage.getItem("sch.home") ?? ""; } catch { /* start from the dashboard */ }
                router.push(back ? `${href}?${back}` : href);
              }}><Ic n={icon} />{label}</button>
            ))}
            {cal.length > 0 && menuBtn("cal", "calendar", "Calendars", cal)}
            {items.slice(1).map(([icon, label, href, on]) => (
              <button key={label} className={on ? "on" : ""} aria-current={on ? "page" : undefined} onClick={() => router.push(href)}><Ic n={icon} />{label}</button>
            ))}
            {more.length > 0 && menuBtn("more", "", "More", more)}
            <span className="tsp" aria-hidden="true" />
            {gear && <button className={gear[3] ? "on" : ""} aria-current={gear[3] ? "page" : undefined} onClick={() => router.push(gear[2])}><Ic n={gear[0]} />{gear[1]}</button>}
            {centreOnly && <CentrePicker className="ccp-d" />}
            {newReq && (centreOnly
              ? <CentreNewRequest on={newReq[3]} go={(h) => router.push(h)} />
              : <button className={`tcta${newReq[3] ? " on" : ""}`} onClick={() => router.push(newReq[2])}><Ic n={newReq[0]} />{newReq[1]}</button>)}
          </div>
        </header>
        {tm && tmList.length > 0 && (
          <div className="tmenu" role="menu" style={{ left: Math.max(8, Math.min(tm.x, (typeof window !== "undefined" ? window.innerWidth : 1200) - 250)), top: tm.y + 4 }}>
            {tmList.map(([icon, label, href, on]) => (
              <button key={label} role="menuitem" className={`${on ? "on" : ""}${icon === "sub" ? " sub" : ""}`} onClick={() => {
                setTm(null);
                // Already on the Ishanga Calendar: it goes back to its default filter without reloading.
                if (href.startsWith("/scheduling/ishangas") && pathname.startsWith("/scheduling/ishangas")) window.dispatchEvent(new CustomEvent("sch:ctype", { detail: "" }));
                router.push(href);
              }}>{icon === "sub" ? null : <Ic n={icon} />}{label}</button>
            ))}
          </div>
        )}
        <div id="sch-tbar" className={`tbar${pathname === "/scheduling" ? " home" : ""}`}>
          {inSettings && (
            <>
              <div className="inr" role="tablist" aria-label="Settings groups">
                {groups.map((g) => (
                  <button key={g} className={`tb ${g === activeGrp ? "on" : ""}`} role="tab" aria-selected={g === activeGrp} onClick={() => router.push(sets.find((x) => x[3] === g)![2])}>{g}</button>
                ))}
              </div>
              {sets.filter((x) => x[3] === activeGrp).length > 1 && (
                <div className="inr" role="tablist" aria-label={activeGrp}>
                  {sets.filter((x) => x[3] === activeGrp).map(([icon, label, href]) => (
                    <button key={label} className={`tb ${pathname.startsWith(href) ? "on" : ""}`} role="tab" aria-selected={pathname.startsWith(href)} onClick={() => router.push(href)}><Ic n={icon} />{label}</button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        <div className="w">{children}</div>
      </div>
      </Wrap>
    </MeContext.Provider>
  );
}
