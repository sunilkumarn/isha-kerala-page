"use client";

import "./sheets.css";
import "./scheduling.css";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Hanken_Grotesk } from "next/font/google";
import { supabase } from "@/lib/supabase";
import { canTemplates, isAdmin, isCentreOnly, isCreative, isCreativeCoordinator, isStaff, type Me, isHathaOnly, isCalendarPage } from "@/lib/scheduling";
import { NotAvailableCard } from "./NotAvailableCard";
import { MeContext } from "./MeContext";
import { Ic } from "./Icons";
import { Logo } from "./Logo";
import Bell from "./Bell";
import { CentreChoiceProvider, CentreNewRequest, CentrePicker } from "./CentreChoice";
import { landing, navTree, noRequests, outsideGroups, type Area } from "@/lib/navTree";
import { NavBadgeContext, type Badges } from "./NavBadges";

const hanken = Hanken_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-hanken", display: "swap" });


function PassThrough({ children }: { ids: string[]; pathname: string; children: React.ReactNode }) {
  return <>{children}</>;
}

/** Hands the address's query up to the layout (useSearchParams needs a Suspense boundary of its own). */
function SearchWatch({ on }: { on: (q: string) => void }) {
  const sp = useSearchParams();
  const q = sp.toString();
  useEffect(() => { on(q); }, [q, on]);
  return null;
}

export default function SchedulingLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "denied">("loading");
  const [search, setSearch] = useState("");      // the query: some tabs are a query on their page (?t=make, ?tab=central)
  const [badges, setBadges] = useState<Badges>({});   // counts a page gives its tabs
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
      // plans_for arrives with SQL 95 and bell_seen_at with SQL 105. Until they exist, sign in without them rather than refusing everyone.
      const who = email.toLowerCase();
      const first = await supabase
        .from("app_users")
        .select("email, full_name, phone, roles, centre_ids, active, plans_for, bell_seen_at")
        .eq("email", who)
        .maybeSingle();
      let row = first.data;
      const rowErr = first.error;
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

  // The sub-bar keeps the open item in view on a phone, where the row scrolls sideways.
  useEffect(() => {
    // the open area in the top bar, and the open item in the sub-bar (a page's own tabs sit inside that row)
    const into = (el: HTMLElement | null, row: HTMLElement | null) => {
      if (!el || !row || row.scrollWidth <= row.clientWidth) return;
      const e = el.getBoundingClientRect(), r = row.getBoundingClientRect();
      if (e.left < r.left || e.right > r.right) row.scrollLeft += e.left - r.left - (r.width - e.width) / 2;
    };
    const show = () => {
      into(document.querySelector(".sch .bar .tools > button.on"), document.querySelector(".sch .bar .tools"));
      into(document.querySelector("#sch-tbar .tb.on"), document.querySelector("#sch-tbar > .inr"));
      into(document.querySelector(".sch .setsec button.on"), document.querySelector(".sch .setsec"));
    };
    const t = [setTimeout(show, 60), setTimeout(show, 600)];
    return () => t.forEach(clearTimeout);
  }, [pathname, search, state]);   // search: some tabs are a query on their page

  // A row that scrolls sideways fades at the side that has more (phones, scheduling.css), so a cut label reads as "scroll".
  useEffect(() => {
    if (state !== "ok") return;
    const rows = [...document.querySelectorAll<HTMLElement>(".sch .bar .tools, #sch-tbar > .inr")];
    const mark = (row: HTMLElement) => {
      row.classList.toggle("morel", row.scrollLeft > 4);
      row.classList.toggle("morer", row.scrollLeft + row.clientWidth < row.scrollWidth - 4);
    };
    const all = () => rows.forEach(mark);
    const on = (e: Event) => mark(e.currentTarget as HTMLElement);
    rows.forEach((x) => x.addEventListener("scroll", on, { passive: true }));
    window.addEventListener("resize", all);
    const t = setTimeout(all, 60);
    return () => { clearTimeout(t); rows.forEach((x) => x.removeEventListener("scroll", on)); window.removeEventListener("resize", all); };
  }, [pathname, search, state, badges]);

  // Someone without requests (a website admin, Mandala Scheduling, a point of contact) starts on their own page (lib/navTree landing).
  useEffect(() => {
    const start = state === "ok" && pathname === "/scheduling" ? landing(me) : null;
    if (start) router.replace(start);
  }, [state, me, pathname, router]);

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
  // A centre coordinator (and nothing else) has three places: Home (their requests list, same route), their venues and their contact numbers.
  const centreOnly = isCentreOnly(me);
  const newReq: [string, string, string, boolean] | null = creativeOnly || noRequests(me) ? null : ["plus", "New request", "/scheduling/new", pathname === "/scheduling/new"];
  // Two levels only (lib/navTree): the top bar's areas, and one sub-bar with the open area's items. Who sees what is unchanged.
  const areas = navTree(me, pathname, { isStaff, isAdmin, isCreative, isCreativeCoordinator, canTemplates, isCentreOnly, isHathaOnly }, search);
  const openArea = areas.find((a) => a.items.some((x) => x.on)) ?? null;
  const sub = openArea && openArea.items.length > 1 ? openArea : null;
  const subPage = openArea?.items.find((x) => x.on)?.pages ?? null;   // Places or Website: their pages are a filter inside the page
  const goHome = (href: string) => {
    // From another page, Home returns to the tab, filters and page you left. Tapped while on Home, it goes to the dashboard.
    if (pathname === "/scheduling") { window.dispatchEvent(new Event("sch:dash")); return; }
    let back = "";
    try { back = sessionStorage.getItem("sch.home") ?? ""; } catch { /* start from the dashboard */ }
    router.push(back ? `${href}?${back}` : href);
  };
  const go = (href: string) => {
    // Already on the Ishanga Calendar: it goes back to its default filter without reloading.
    if (href.startsWith("/scheduling/ishangas") && pathname.startsWith("/scheduling/ishangas")) window.dispatchEvent(new CustomEvent("sch:ctype", { detail: "" }));
    if (href === "/scheduling") goHome(href); else router.push(href);
  };
  const topBtn = (a: Area) => {
    const on = a === openArea;
    return <button key={a.key} className={on ? "on" : ""} aria-current={on ? "page" : undefined} onClick={() => go(a.items[0].href)}><Ic n={a.icon} />{a.label}</button>;
  };

  // A centre coordinator's pages share one centre choice (the picker in the menu bar), so it wraps the whole page.
  const Wrap = centreOnly ? CentreChoiceProvider : PassThrough;
  return (
    <MeContext.Provider value={me}>
      <NavBadgeContext.Provider value={setBadges}>
      <Suspense fallback={null}><SearchWatch on={setSearch} /></Suspense>
      <Wrap ids={me.centre_ids ?? []} pathname={pathname}>
      <div className={`sch ${hanken.variable}${centreOnly ? " cco" : ""}`}>
        <header className="bar">
          <div className="inr">
            <div className="brand"><Logo /><span>Kerala Programs</span></div>
            <div className="rtc">
            {centreOnly && <CentrePicker className="ccp-m" />}
            {(isStaff(me) || me.roles.includes("communication") || isCreativeCoordinator(me)) && <Bell email={me.email} hathaOnly={isHathaOnly(me)} seenAt={me.bell_seen_at} startedOnly={!isStaff(me) && !me.roles.includes("communication")} teams={me.roles.some((x) => x === "admin" || x === "scheduling" || x === "hatha_scheduling") ? "all" : [...(me.roles.includes("web_update") ? ["web"] : []), ...(me.roles.includes("creative_coordinator") ? ["creative"] : []), ...(me.roles.includes("communication") ? ["comm"] : [])]} to={isStaff(me) ? "/scheduling?open=" : me.roles.includes("communication") ? "/scheduling/communication" : "/scheduling/creatives"} />}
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
            {areas.filter((a) => !a.right).map(topBtn)}
            <span className="tsp" aria-hidden="true" />
            {areas.filter((a) => a.right).map(topBtn)}
            {centreOnly && <CentrePicker className="ccp-d" />}
            {newReq && (centreOnly
              ? <CentreNewRequest on={newReq[3]} go={(h) => router.push(h)} />
              : <button className={`tcta${newReq[3] ? " on" : ""}`} aria-label={newReq[1]} onClick={() => router.push(newReq[2])}><Ic n={newReq[0]} /><span className="tcl">{newReq[1]}</span><span className="tcs">New</span></button>)}
          </div>
        </header>
        <div id="sch-tbar" className={`tbar${pathname === "/scheduling" ? " home" : ""}`}>
          {sub && (
            <div className="inr" role="tablist" aria-label={sub.label}>
              {/* every tab comes from the one menu definition (lib/navTree); pages only add counts (NavBadges) */}
              {sub.items.map((x) => (
                <button key={x.href} className={`tb ${x.on ? "on" : ""}`} role="tab" aria-selected={x.on} onClick={() => go(x.href)}>{x.icon ? <Ic n={x.icon} /> : null}{x.label}{badges[x.href] ? <i>{badges[x.href]}</i> : null}</button>
              ))}
            </div>
          )}
        </div>
        <div className="w">
          {subPage && subPage.length > 1 && (
            <div className="seg setsec" role="group" aria-label={openArea!.items.find((x) => x.on)!.label}>
              {subPage.map((x) => <button key={x.href} type="button" className={x.on ? "on" : ""} aria-pressed={x.on} onClick={() => router.push(x.href)}>{x.label}</button>)}
            </div>
          )}
          {/* a calendar page opened by a link: the page itself never loads for a Hatha-only person */}
          {outsideGroups(me, pathname) ? <NotAvailableCard /> : pathname === "/scheduling" && landing(me) ? null : (<>
          {isHathaOnly(me) && isCalendarPage(pathname) ? <NotAvailableCard /> : children}
          </>)}
        </div>
      </div>
      </Wrap>
      </NavBadgeContext.Provider>
    </MeContext.Provider>
  );
}
