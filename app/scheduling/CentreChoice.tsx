"use client";

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { cached } from "@/lib/refcache";
import { Ic } from "./Icons";
import { centreInitial, pickCentre, type MyCentre } from "@/lib/scheduling";

type Ctx = {
  mine: MyCentre[];          // the person's own centres, by name
  sel: string;               // the one centre every page of this role shows; there is no all-centres choice
  setSel: (id: string) => void;
  ready: boolean;            // the person's centres and the choice are known; lists wait for it so they read once
};
const CentreCtx = createContext<Ctx>({ mine: [], sel: "", setSel: () => {}, ready: false });
export const useCentreChoice = () => useContext(CentreCtx);

const STORE = "sch.centre";
const readStored = () => { try { return localStorage.getItem(STORE) ?? ""; } catch { return ""; } };
const writeStored = (v: string) => { try { if (v) localStorage.setItem(STORE, v); else localStorage.removeItem(STORE); } catch { /* the address still carries it */ } };
/** Puts ?centre=<id> in the address without a reload or a new history entry; the other parameters stay. */
function writeUrl(id: string) {
  try {
    const u = new URL(window.location.href);
    if (id) u.searchParams.set("centre", id); else u.searchParams.delete("centre");
    if (u.href !== window.location.href) window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
  } catch { /* the stored choice is enough */ }
}

/** Holds a centre coordinator's one centre. The address (?centre=<id>) wins, then what this browser chose last; a value that is not
 *  one of the person's centres falls back to their first centre by name. Changing it writes the address and this browser only
 *  (nothing on the server); each page reads its own list again for the new centre. */
export function CentreChoiceProvider({ ids, pathname, children }: { ids: string[]; pathname: string; children: React.ReactNode }) {
  const key = ids.join(",");
  const [mine, setMine] = useState<MyCentre[]>([]);
  const [sel, setSelState] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let on = true;
    const list = key ? key.split(",") : [];
    if (!list.length) { setReady(true); return; }
    const use = (m: MyCentre[]) => {
      if (!on) return;
      const s = pickCentre([new URLSearchParams(window.location.search).get("centre"), readStored()], m);
      setMine(m); setSelState(s); writeStored(s); writeUrl(s); setReady(true);
    };
    cached(`my-centres-${key}`, async () => {
      const r = await supabase.from("cities").select("id, name, slug").in("id", list).order("name");
      if (r.error) throw new Error(r.error.message);
      return (r.data ?? []) as MyCentre[];
    }).then(use, () => use(list.map((id) => ({ id, name: "Your centre" }))));
    return () => { on = false; };
  }, [key]);

  const setSel = useCallback((id: string) => {
    if (!mine.some((m) => m.id === id)) return;
    writeUrl(id); writeStored(id); setSelState(id);
  }, [mine]);

  // On every page change the address shows the choice; a page opened with another of the person's centres in it switches to that one.
  useEffect(() => {
    if (!ready || !sel) return;
    const p = new URLSearchParams(window.location.search).get("centre");
    const c = p ? pickCentre([p], mine) : "";
    if (c && c !== sel && mine.some((m) => m.id === p || (m.slug ?? "") === p)) { writeStored(c); setSelState(c); writeUrl(c); return; }
    writeUrl(sel);
  }, [ready, sel, mine, pathname]);

  const value = useMemo(() => ({ mine, sel, setSel, ready }), [mine, sel, setSel, ready]);
  return <CentreCtx.Provider value={value}>{children}</CentreCtx.Provider>;
}

/** The centre picker at the end of the main menu (in the brand row on a phone): a pill with the centre's initial, its name and a
 *  chevron, opening a list of the person's centres. With one centre it is a plain label. There is no "All". */
export function CentrePicker({ className = "" }: { className?: string }) {
  const { mine, sel, setSel, ready } = useCentreChoice();
  const [open, setOpen] = useState(false);
  const [act, setAct] = useState(0);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLUListElement>(null);
  const uid = `ccp${useId().replace(/[^\w-]/g, "")}`;
  const cur = mine.find((m) => m.id === sel);

  const show = useCallback(() => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ top: r.bottom + 6, right: Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - 228)) });   // the list (220px wide at least) stays on screen
    setAct(Math.max(0, mine.findIndex((m) => m.id === sel)));
    setOpen(true);
  }, [mine, sel]);
  const close = useCallback(() => { setOpen(false); btn.current?.focus(); }, []);
  const choose = (id: string) => { setSel(id); close(); };

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { const t = e.target as Node; if (!pop.current?.contains(t) && !btn.current?.contains(t)) setOpen(false); };
    const away = () => setOpen(false);
    document.addEventListener("mousedown", down);
    window.addEventListener("resize", away);
    window.addEventListener("scroll", away, true);
    return () => { document.removeEventListener("mousedown", down); window.removeEventListener("resize", away); window.removeEventListener("scroll", away, true); };
  }, [open]);
  useEffect(() => { if (open) document.getElementById(`${uid}-o${act}`)?.scrollIntoView({ block: "nearest" }); }, [open, act, uid]);

  if (!ready || !cur) return null;
  const badge = <span className="ccpb" aria-hidden="true">{centreInitial(cur.name)}</span>;
  if (mine.length < 2) return <span className={`ccp one ${className}`} aria-label={`Centre: ${cur.name}`}>{badge}<span className="ccpn">{cur.name}</span></span>;

  const key = (e: React.KeyboardEvent) => {
    const n = mine.length;
    if (!open) {
      if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); show(); }
      return;
    }
    if (e.key === "ArrowDown") { e.preventDefault(); setAct((a) => (a + 1) % n); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setAct((a) => (a - 1 + n) % n); }
    else if (e.key === "Home") { e.preventDefault(); setAct(0); }
    else if (e.key === "End") { e.preventDefault(); setAct(n - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(mine[act].id); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Tab") setOpen(false);
  };
  return (
    <>
      <button ref={btn} type="button" className={`ccp ${className}`} role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={`${uid}-l`}
        aria-label={`Centre: ${cur.name}`} aria-activedescendant={open ? `${uid}-o${act}` : undefined}
        onClick={() => (open ? close() : show())} onKeyDown={key}>
        {badge}<span className="ccpn">{cur.name}</span><Ic n="down" />
      </button>
      {open && pos && (
        <ul ref={pop} id={`${uid}-l`} className="ccpl" role="listbox" aria-label="Centre" style={{ top: pos.top, right: pos.right }}>
          {mine.map((m, i) => (
            <li key={m.id} id={`${uid}-o${i}`} role="option" aria-selected={m.id === sel} className={`${m.id === sel ? "on" : ""}${i === act ? " act" : ""}`}
              onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setAct(i)} onClick={() => choose(m.id)}>
              <span className="ccpb" aria-hidden="true">{centreInitial(m.name)}</span><span className="ccpn">{m.name}</span>
              {m.id === sel ? <span className="ccpt" aria-hidden="true"><Ic n="check" /></span> : null}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** The New request button for a centre coordinator: it carries the chosen centre, so the form is for that centre. */
export function CentreNewRequest({ on, go }: { on: boolean; go: (href: string) => void }) {
  const { sel } = useCentreChoice();
  return <button className={`tcta${on ? " on" : ""}`} onClick={() => go(`/scheduling/new${sel ? `?centre=${encodeURIComponent(sel)}` : ""}`)}><Ic n="plus" />New request</button>;
}

/** What a centre coordinator sees for a link to a request or venue that is not one of their centres' (or no longer exists). */
export function NotAvailable({ what, back, go }: { what: string; back: string; go: () => void }) {
  return (
    <div className="card ccna" role="alert">
      <h2>Not available</h2>
      <div className="sub">This {what} is not one of your centres&apos;, or it no longer exists. Ask for the centre to be added to your login if you need it.</div>
      <div className="acts"><button type="button" className="o" onClick={go}>{back}</button></div>
    </div>
  );
}
