"use client";

import { CityOptions, useDistricts } from "./CityOptions";
import { googleTranslateUrl } from "@/lib/venueMl";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { cached } from "@/lib/refcache";
import { supabase } from "@/lib/supabase";
import { baseName, CONTACT_COLS, contactGroupForProgram, contactRowOf, isCentreOnly, isHathaOnly, isHathaProgram, type ContactGroupSource, type ContactRow, isStaff, PROGRAM_OFFERINGS, splitPhones, venueAddr, venueProblem, isOnline, type ProgramSetup, type RequestRow } from "@/lib/scheduling";
import { loadOnline } from "@/lib/onlinePrograms";
import { loadContactSetups } from "./contactGroups";
import { useMe } from "./MeContext";
import { useCentreChoice } from "./CentreChoice";
import BoardingPick, { useBoardingPoints } from "./BoardingPick";

type City = { id: string; name: string };
type InstRow = { id: string; city_id: string; name: string; address: string | null; pincode: string | null; map_url: string | null; name_ml: string | null; address_ml: string | null; contact_name: string | null; contact_phone: string | null };
type Venue = { id: string; name: string; address?: string | null; city_id: string; google_maps_url: string | null; pincode: string | null };

const OTHER = "__other";
const YN = ["Yes", "No"];
const TOP = ["Inner Engineering", "Monthly Satsang", "Guru Pooja", "Hatha Yoga", "Temple offerings"];
const GROUPS: Record<string, string[]> = {
  "Annual offerings": ["Bhairavi Sadhana", "Shivanga Sadhana"],
  "Live streaming": ["Guru Purnima", "Enlightenment Day", "Sadhguru Satsang"],
  "Free offerings": ["Free Yoga", "Free Inner Engineering Intro", "Ananda Alai Meet", "Isha Sangamam", "Samyama Satsang", "Practice Correction Session"],
  Meetings: ["Volunteers Meet"],
};
const VISITS = ["Ashram Visit", "Temple visit", "Maha Shivaratri at Isha"];
const VPROG: Record<string, string> = {
  "One day Ashram Visit": "Ashram Visit",
  "Ashram Visit with Stay": "Ashram Visit",
  "Temple visit": "Temple visit",
  "Maha Shivaratri at Isha": "Maha Shivaratri at Isha",
};
const NOLANG = ["Ashram Visit", "Temple visit", "Maha Shivaratri at Isha", "Temple offerings", "Ananda Alai Meet", "Volunteers Meet", "Practice Correction Session"];
const LANG_REQ = ["Inner Engineering", "Monthly Satsang", "Isha Sangamam", "Samyama Satsang", "Bhairavi Sadhana", "Shivanga Sadhana", "Free Inner Engineering Intro"];
const HATHA: [string, string][] = [
  ["Angamardana", "5 days · 2 hr 15 min each"], ["Bhastrika Kriya", ""], ["Bhuta Shuddhi", "1 day · 1.5 hours"], ["Jalaneti", "1 day · 1.5 hours"],
  ["Shanmukhi Mudra", "1 day · 2 hours"], ["Sunayana Eye care", "2 days · 1.5 hours each"], ["Surya Kriya", "4 days · 2 hours each"],
  ["Surya Shakti", ""], ["Yogasanas", "5 days · 2 hr 15 min each"],
];
const FACILITIES = ["Chairs", "Screen", "Audio video setup", "Generator", "Power"];

type Practice = { on: boolean; start: string; end: string; from: string; to: string };
type S = {
  cityId: string; place: string; sender: string; sphone: string;
  pg: string; sp: string; vt: string; aud: string; language: string; days: string;
  start: string; end: string; timeFrom: string; timeTo: string; batches: string[]; closingMorning: boolean; youth: string;
  practices: Record<string, Practice>;
  visit: Record<string, string>; inst: Record<string, string>;
  temple: Record<string, string>; tof: string[]; tfa: string[];
  hall: string; rent: string; reg: string; venueId: string; venueText: string; vaddr: string; venueMl: string; vaddrMl: string; pin: string; map: string; rl: string; regBy: string; volAssigned: string; otherName: string;
  c1: string; c2: string; games: string; mats: string; cn: string; cp: string; csame: boolean; note: string;
};
const EMPTY: S = {
  cityId: "", place: "", sender: "", sphone: "", pg: "", sp: "", vt: "One day Ashram Visit", aud: "Public", language: "", days: "7",
  start: "", end: "", timeFrom: "", timeTo: "", batches: [], closingMorning: false, youth: "No", practices: {},
  visit: {}, inst: {}, temple: {}, tof: [], tfa: [],
  hall: "", rent: "", reg: "", venueId: "", venueText: "", vaddr: "", venueMl: "", vaddrMl: "", pin: "", map: "", rl: "", regBy: "", volAssigned: "", otherName: "",
  c1: "", c2: "", games: "", mats: "", cn: "", cp: "", csame: false, note: "",
};

// Two or three short options read as one joined switch; the long lists of programs stay as tiles.
function Seg({ name, list, value, onChange, tiles }: { name: string; list: string[]; value: string; onChange: (v: string) => void; tiles?: boolean }) {
  const joined = !tiles && list.length >= 2 && list.length <= 3;
  return (
    <div className={`sg ${tiles ? "tiles" : joined ? "joined" : ""}`} role="radiogroup" style={joined && list.every((o) => o.length <= 4) ? { maxWidth: 220 } : undefined}>
      {list.map((o) => (
        <label key={o}>
          <input type="radio" name={name} value={o} checked={value === o} onChange={() => onChange(o)} />
          <span>{o}</span>
        </label>
      ))}
    </div>
  );
}
function Multi({ list, value, onChange }: { list: string[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="sg">
      {list.map((o) => (
        <label key={o}>
          <input type="checkbox" checked={value.includes(o)} onChange={(e) => onChange(e.target.checked ? [...value, o] : value.filter((x) => x !== o))} />
          <span>{o}</span>
        </label>
      ))}
    </div>
  );
}
function Field({ label, req, hint, children, hide }: { label: string; req?: boolean; hint?: string; children: React.ReactNode; hide?: boolean }) {
  if (hide) return null;
  return (
    <div>
      <label className="lb">{label}{req && <span className="req"> *</span>}</label>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

const FORM_CSS = `
.sch-form .sg.joined{display:flex;flex-wrap:nowrap;gap:0;border:1.5px solid var(--line);border-radius:10px;overflow:hidden;background:var(--card);width:100%;max-width:440px}
.sch-form .sg.joined label{flex:1 1 0;min-width:0}
.sch-form .sg.joined span{width:100%;border:0;border-left:1px solid var(--line);border-radius:0;min-height:40px;padding:0 10px;font-weight:500;text-align:center}
.sch-form .sg.joined label:first-child span{border-left:0}
.sch-form .sg.joined input:checked+span{background:#E3EDFC;color:#12356F;font-weight:700;border-color:var(--line)}
.sch-form .csub{margin:-4px 0 12px;font-size:13px;color:var(--mut)}
.sch-form .subbar{position:sticky;bottom:0;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 14px;margin-top:12px}
.sch-form .subbar .btn{width:auto;min-width:170px;margin:0}
`;
const MAP_HELP = "Open the place in the Google Maps app, tap Share, then Copy link, and paste it here. A good link starts with https://maps.app.goo.gl or https://www.google.com/maps. Links that start with share.google will not work.";
const mapBad = (u?: string) => { const x = (u ?? "").trim(); return !!x && !/^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|(www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)/i.test(x); };

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};


// One cached list read: keeps the same { data, error } shape the form already uses. An error is never cached.
async function cachedList(key: string, read: () => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<{ data: unknown; error: { message: string } | null }> {
  try {
    const data = await cached(key, async () => {
      const r = await read();
      if (r.error) throw new Error(r.error.message);
      return r.data;
    });
    return { data, error: null };
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Could not load" } };
  }
}

export default function RequestForm({ initial, open = false }: { initial?: RequestRow; open?: boolean }) {
  // open = the public link: no login, the person types their own name and number, the data comes through open_form_data.
  const me = useMe();
  const cco = isCentreOnly(me);   // a centre coordinator: hints say what happens, not which team does it
  // A centre coordinator's request is for the centre chosen in the menu bar: no Centre choice on the form.
  const { sel: pickedCentre } = useCentreChoice();
  const fixedCentre = cco && !open;
  const router = useRouter();
  const staff = isStaff(me);
  const hathaOnly = !open && isHathaOnly(me);   // Hatha Scheduling alone: another program is raised as anyone can on the public link
  const who = staff || open;   // name and contact are typed, not taken from a profile
  const [done, setDone] = useState<string | null>(null);
  const [cities, setCities] = useState<City[]>([]);
  const [programs, setPrograms] = useState<ProgramSetup[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [insts, setInsts] = useState<InstRow[]>([]);
  const [s, setS] = useState<S>(() => {
    const saved = (initial?.details as { form?: Partial<S> } | null)?.form;
    if (saved) return { ...EMPTY, ...saved };
    if (initial) return { ...EMPTY, cityId: initial.city_id, start: initial.start_date ?? "", end: initial.end_date ?? "", language: initial.language ?? "", venueId: initial.venue_id ?? "", place: typeof initial.details?.place === "string" ? initial.details.place : "" };
    return EMPTY;
  });
  const [error, setError] = useState<string | null>(null);
  const [trap, setTrap] = useState("");   // hidden trap field
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof S>(k: K, v: S[K]) => setS((p) => ({ ...p, [k]: v }));
  const setIn = (g: "visit" | "inst" | "temple", k: string, v: string) => setS((p) => ({ ...p, [g]: { ...p[g], [k]: v } }));
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    (async () => {
      if (open) {
        const [{ data, error }, on] = await Promise.all([supabase.rpc("open_form_data"), loadOnline()]);
        if (error || !data) return setError("The form could not load. Please try again in a little while.");
        const o = data as { cities: City[]; programs: ProgramSetup[]; venues: Venue[] };
        setCities(o.cities ?? []); setPrograms((o.programs ?? []).map((p) => (on.some((x) => x.name === p.name && isOnline(x)) ? { ...p, online: true } : p))); setVenues(o.venues ?? []);
        return;
      }
      const [c, p, v, ins] = await Promise.all([
        // Centres, program setup and institutions rarely change, so they come from the cache (the settings pages clear it when they save).
        cachedList("cities", () => supabase.from("cities").select("id, name").order("name")),
        cachedList("ps-form", () => supabase.from("program_setup").select("*").eq("active", true)),
        supabase.from("venues").select("id, name, address, city_id, google_maps_url, pincode").or(initial?.venue_id ? `active.is.null,active.eq.true,id.eq.${initial.venue_id}` : "active.is.null,active.eq.true").order("name"),   // removed venues (for example the temples moved to the Temples list) are not offered, except the one this request already has
        cachedList("institutions-form", () => supabase.from("institutions").select("id, city_id, name, address, pincode, map_url, name_ml, address_ml, contact_name, contact_phone").eq("active", true).order("name").limit(2000)),
      ]);
      const err = c.error ?? p.error ?? v.error;
      if (err) setError(err.message);
      setCities((c.data ?? []) as City[]);
      setPrograms((p.data ?? []) as ProgramSetup[]);
      setVenues((v.data ?? []) as Venue[]);
      setInsts((ins.data ?? []) as InstRow[]);
    })();
  }, []);

  // Programs this person may raise; everything else is hidden from the tiles.
  const allowed = useMemo(() => new Set(programs.filter((p) => (hathaOnly ? isHathaProgram(p.name, programs) || (!initial && p.centre_requestable) : staff || p.centre_requestable)).map((p) => p.name)), [programs, staff, hathaOnly, initial]);
  const has = (n: string) => allowed.has(n);
  // Tiles and groups come from Program setup. Until the program setup columns exist (older database), the built-in lists are used.
  const driven = programs.some((p) => p.form_group !== undefined);
  const sortKey = (n: string) => programs.find((p) => p.name === n)?.sort_order ?? 200;
  const own = (n: string) => !/\(Private institution\)$/.test(n) && !VISITS.includes(n);
  const dgroups = useMemo(() => {
    const m: Record<string, string[]> = {};
    for (const p of programs) if (own(p.name) && p.form_group && allowed.has(p.name)) (m[p.form_group] ??= []).push(p.name);
    for (const k of Object.keys(m)) m[k].sort((a, b) => sortKey(a) - sortKey(b) || a.localeCompare(b));
    return m;
  }, [programs, allowed]); // eslint-disable-line react-hooks/exhaustive-deps
  const GR: Record<string, string[]> = driven ? dgroups : GROUPS;
  const groupItems = (g: string) => (driven ? GR[g] ?? [] : GROUPS[g].filter(has));
  const tiles = driven
    ? (() => {
        const items: [number, string][] = [];
        for (const p of programs) if (allowed.has(p.name) && own(p.name) && !p.form_group && p.name !== "Other") items.push([p.sort_order ?? 200, p.name]);
        if (VISITS.some(has)) items.push([Math.min(...VISITS.filter(has).map(sortKey)), "Ashram Visit"]);
        for (const g of Object.keys(GR)) items.push([Math.min(...GR[g].map(sortKey)), g]);
        items.sort((a, b) => a[0] - b[0] || a[1].localeCompare(b[1]));
        return [...items.map((x) => x[1]), ...(has("Other") ? ["Other"] : [])];
      })()
    : [
        ...TOP.filter(has),
        ...(VISITS.some(has) ? ["Ashram Visit"] : []),
        ...Object.keys(GROUPS).filter((g) => groupItems(g).length),
        ...(has("Other") ? ["Other"] : []),
      ];
  const inGroup = !!GR[s.pg];
  const base = !s.pg ? "" : inGroup ? s.sp : s.pg === "Ashram Visit" ? VPROG[s.vt] ?? "Ashram Visit" : s.pg;
  const privName = `${base} (Private institution)`;
  const canPrivate = !!base && has(privName);
  const program = base && s.aud === "Private institution" && canPrivate ? privName : base;
  const chosen = programs.find((p) => p.name === program);
  // The inquiry numbers start as the saved number for this centre and program type (for example "Kollam - Satsang"), and can be changed for this request.
  const [ctcs, setCtcs] = useState<ContactRow[]>([]);
  // Each program's contact row, read on its own so the public form (whose program list has fixed columns) has it too.
  const [csetups, setCsetups] = useState<ContactGroupSource[]>([]);
  useEffect(() => { loadContactSetups().then(setCsetups, () => setCsetups([])); }, []);
  const [towns, setTowns] = useState<{ city_id: string; name: string }[]>([]);
  const [uses, setUses] = useState<Record<string, number>>({});
  const pickTemple = (v: string) => {
    const t = temples.find((x) => x.city_id === s.cityId && x.name.toLowerCase() === v.trim().toLowerCase());
    setS((p) => ({ ...p, temple: { ...p.temple, tn: v, ...(t ? { ta: t.address ?? p.temple.ta ?? "", tp: t.pincode ?? p.temple.tp ?? "", tm: t.google_maps_url ?? p.temple.tm ?? "" } : {}) } }));
  };
  const [temples, setTemples] = useState<{ city_id: string; name: string; address: string | null; pincode: string | null; google_maps_url: string | null }[]>([]);
  useEffect(() => {
    supabase.from("contacts").select(CONTACT_COLS).limit(3000).then(({ data }) => setCtcs((data ?? []) as typeof ctcs));
    supabase.from("centre_towns").select("city_id, name").order("sort").limit(5000).then(({ data }) => setTowns((data ?? []) as typeof towns));
    supabase.from("temples").select("city_id, name, address, pincode, google_maps_url").or("active.is.null,active.eq.true").order("name").limit(3000).then(({ data }) => setTemples((data ?? []) as typeof temples));
    supabase.from("sessions").select("contact_id").not("contact_id", "is", null).limit(5000).then(({ data }) => {
      const n: Record<string, number> = {};
      for (const x of (data ?? []) as { contact_id: string }[]) n[x.contact_id] = (n[x.contact_id] ?? 0) + 1;
      setUses(n);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const ctype = contactGroupForProgram(csetups, base);   // the program's contact row (Settings > Program setup); none: no number is filled in
  const dc = useMemo(() => {
    if (!ctype || !s.cityId) return null;
    const pl = s.place.trim().toLowerCase();
    const mine = ctcs.filter((c) => c.city_id === s.cityId && contactRowOf(c) === ctype);
    const here = pl ? mine.filter((c) => (c.place ?? "").toLowerCase() === pl) : [];
    const pool = here.length ? here : mine.filter((c) => !c.place);
    return pool.sort((a, b) => (uses[b.id] ?? 0) - (uses[a.id] ?? 0))[0] ?? null;
  }, [ctcs, uses, s.cityId, s.place, ctype]);
  const cityTowns = towns.filter((t) => t.city_id === s.cityId);
  const [dc1, dc2] = splitPhones(dc?.phone);
  const prePh = useRef({ c1: "", c2: "" });
  useEffect(() => {
    if (initial || !dc) return;
    const a = dc1 ?? "", b = dc2 ?? "";
    setS((p) => ({ ...p, visit: { ...p.visit, vc: (p.visit.vc ?? "") === "" || p.visit.vc === prePh.current.c1 ? a : p.visit.vc }, c1: p.c1 === "" || p.c1 === prePh.current.c1 ? a : p.c1, c2: p.c2 === "" || p.c2 === prePh.current.c2 ? b : p.c2 }));
    prePh.current = { c1: a, c2: b };
  }, [dc?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const langMode = driven && chosen?.ask_language ? chosen.ask_language : LANG_REQ.includes(base) ? "required" : NOLANG.includes(base) ? "none" : "optional";
  const isVisit = VISITS.includes(base);
  const boardPts = useBoardingPoints(s.cityId, isVisit);
  const isTemple = base === "Temple offerings";
  const isHatha = base === "Hatha Yoga";
  // Programs the centre runs publish straight to the website, so the centre gives the registration link here. Ashram programs get it at the web update step.
  // When the program lets the centre choose, the centre picks Centre program or Foundation program; the program's Registration setting is what it sees first.
  const canChoose = !!chosen?.centre_can_choose && !isVisit;
  const defaultReg = chosen?.conducted_by === "Centre" ? "Centre" : "Ashram";
  const regBy = canChoose ? (s.regBy === "Centre" || s.regBy === "Ashram" ? s.regBy : defaultReg) : (chosen?.conducted_by ?? "");
  const canSayVol = !!chosen?.centre_can_say_assigned && chosen.assignment !== "None";
  const volAssigned = s.volAssigned === "Yes" ? "Yes" : "No";
  const prevProgram = useRef(program);
  useEffect(() => {
    if (prevProgram.current === program) return;
    if (prevProgram.current) setS((p) => (p.regBy || p.volAssigned ? { ...p, regBy: "", volAssigned: "" } : p));
    prevProgram.current = program;
  }, [program]);
  // Usual choices, preselected on a new request: Inner Engineering runs morning and evening batches and closes on a morning session, and Monthly Satsang runs 7:30 to 9:30 am. Everything can still be changed.
  useEffect(() => {
    if (initial) return;
    if (base === "Inner Engineering") setS((p) => (p.batches.length ? p : { ...p, batches: ["6:00 am", "6:00 pm"], closingMorning: true }));
    else if (base === "Monthly Satsang") setS((p) => (p.timeFrom || p.timeTo ? p : { ...p, timeFrom: "07:30", timeTo: "09:30" }));
    else setS((p) => (p.timeFrom === "07:30" && p.timeTo === "09:30" ? { ...p, timeFrom: "", timeTo: "" } : p));   // leaving Monthly Satsang: the preselected time goes too
  }, [base]); // eslint-disable-line react-hooks/exhaustive-deps
  const centreRegLink = !!base && !isVisit && !!chosen && regBy !== "Ashram" && chosen.show_reg_link !== false;
  const online = isOnline(chosen);   // no venue and no hall questions
  const meeting = online || !!chosen?.venue_optional;
  const isIE = base === "Inner Engineering";
  const isPrivate = program === privName;
  const instSame = isPrivate && !online && s.inst.same !== "No";   // the program is held at the institution itself
  const usesHall = !isVisit && !isTemple;
  // Anything already typed about a venue goes when an online program is chosen.
  useEffect(() => { if (online) setS((p) => ({ ...p, hall: "", rent: "", reg: "", venueId: "", venueText: "", vaddr: "", venueMl: "", vaddrMl: "", pin: "", map: "", games: "", mats: "" })); }, [online]);
  const districts = useDistricts();
  const regionalOk = staff && (!chosen || !!chosen.regional_ok);   // schedulers choose the centre first: All Kerala is offered until a program that does not allow it is chosen
  const visCities = useMemo(() => cities.filter((c) => c.name !== "All Kerala" || regionalOk), [cities, regionalOk]);
  const myCities = useMemo(() => (staff || open ? visCities : visCities.filter((c) => me?.centre_ids.includes(c.id))), [visCities, staff, open, me]);
  // All Kerala chosen, then a program that does not allow it: the centre is cleared, and comes back with a program that does.
  const kwId = cities.find((c) => c.name === "All Kerala")?.id ?? "";
  const [kwCleared, setKwCleared] = useState(false);
  useEffect(() => {
    if (!staff || !kwId || !chosen || chosen.name === initial?.program_name) return;
    if (!chosen.regional_ok && s.cityId === kwId) { setKwCleared(true); setS((p) => ({ ...p, cityId: "", place: "", venueId: "" })); }
    else if (chosen.regional_ok && kwCleared) { setKwCleared(false); setS((p) => (p.cityId ? p : { ...p, cityId: kwId })); }
  }, [chosen, kwId, s.cityId, kwCleared, staff, initial]);
  const cityVenues = venues.filter((v) => v.city_id === s.cityId);

  // The program's own centre, unless a scheduler chose All Kerala and the program allows it.
  useEffect(() => { if (chosen?.default_city_id && !initial && !(regionalOk && kwId && (s.cityId === kwId || kwCleared))) set("cityId", chosen.default_city_id); }, [chosen?.default_city_id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!s.cityId && myCities.length === 1) set("cityId", myCities[0].id); }, [myCities, s.cityId]);
  // A centre coordinator's new request follows the menu bar's centre (a program with its own centre, such as an Ashram visit, keeps that one).
  // An edit keeps the request's own centre.
  useEffect(() => {
    if (!fixedCentre || initial) return;
    const c = chosen?.default_city_id || pickedCentre;
    if (c) setS((p) => (p.cityId === c ? p : { ...p, cityId: c, place: "", venueId: "" }));
  }, [fixedCentre, pickedCentre, chosen?.default_city_id]); // eslint-disable-line react-hooks/exhaustive-deps
  // A centre coordinator never types their own name and number: both come from the profile, and they are also the creative contact.
  useEffect(() => {
    if (who || !me) return;
    const name = (me.full_name ?? "").trim(), ph = (me.phone ?? "").replace(/\D/g, "").slice(-10);
    setS((p) => ({ ...p, sender: name, sphone: ph, csame: true, cn: name, cp: ph }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [who, me?.full_name, me?.phone]);
  useEffect(() => { if (isIE && s.start) set("end", addDays(s.start, Number(s.days) - 1)); }, [isIE, s.start, s.days]); // eslint-disable-line react-hooks/exhaustive-deps

  const cityInsts = insts.filter((x) => x.city_id === s.cityId);
  const pickInst = (id: string) => {
    const x = cityInsts.find((i) => i.id === id);
    setS((p) => ({ ...p, inst: { ...p.inst, iid: id, ...(x ? { in: x.name, ia: x.address ?? "", ip: x.pincode ?? "", im: x.map_url ?? "", inml: x.name_ml ?? "", iaml: x.address_ml ?? "", ic: x.contact_name ?? "", iph: x.contact_phone ?? "" } : id === "new" ? { in: "", ia: "", ip: "", im: "", inml: "", iaml: "", ic: "", iph: "" } : {}) } }));
  };
  const pickVenue = (id: string) => {
    const v = venues.find((x) => x.id === id);
    // The pincode and map link follow the venue only while the person has not typed their own: a typed value is kept when the venue is picked or changed.
    setS((p) => {
      const old = venues.find((x) => x.id === p.venueId);
      const keepPin = p.pin.trim() !== "" && p.pin.trim() !== (old?.pincode ?? "").trim();
      const keepMap = p.map.trim() !== "" && p.map.trim() !== (old?.google_maps_url ?? "").trim();
      return { ...p, venueId: id, pin: keepPin ? p.pin : (v?.pincode ?? ""), map: keepMap ? p.map : (v?.google_maps_url ?? "") };
    });
  };
  // A Foundation program takes one Hatha Yoga program per request, so each one can have its own registration link.
  const onePractice = isHatha && regBy === "Ashram";
  const toggleHatha = (name: string, on: boolean) =>
    setS((p) => {
      const others = onePractice && on ? Object.fromEntries((Object.entries(p.practices) as [string, Practice][]).map(([n, x]): [string, Practice] => [n, n === name ? x : { ...x, on: false }])) : p.practices;
      return { ...p, practices: { ...others, [name]: { start: "", end: "", from: "", to: "", ...(others[name] as Practice | undefined), on } } };
    });
  // Switching to Foundation with several ticked keeps the first one.
  useEffect(() => {
    if (!onePractice) return;
    setS((p) => {
      const on = HATHA.map(([n]) => n).filter((n) => p.practices[n]?.on);
      if (on.length <= 1) return p;
      return { ...p, practices: Object.fromEntries((Object.entries(p.practices) as [string, Practice][]).map(([n, x]): [string, Practice] => [n, n === on[0] ? x : { ...x, on: false }])) };
    });
  }, [onePractice]);
  const setPractice = (name: string, k: keyof Practice, v: string) =>
    setS((p) => ({ ...p, practices: { ...p.practices, [name]: { ...p.practices[name], [k]: v } } }));

  // Names only the fields that are actually empty, so the person knows exactly what to fix.
  const missing = (pairs: [unknown, string][]) => { const m = pairs.filter(([v]) => !v || (typeof v === "string" && !v.trim())).map(([, n]) => n); return m.length ? `Fill in: ${m.join(", ")}.` : null; };
  const check = (): string | null => {
    if (!s.cityId) return "Choose the centre.";
    if (!program) return "Choose the program.";
    if (inGroup && !s.sp) return "Choose which program inside the group.";
    if (base === "Other" && !s.otherName.trim()) return "Enter the name of the program.";
    if (!who && (!s.sender.trim() || s.sphone.replace(/\D/g, "").length < 10)) return `Your ${!s.sender.trim() ? "name" : "mobile number"} is missing from your profile. Ask the admin to add it under People, then reload this page.`;
    if (!s.sender.trim()) return "Enter the name of the person who asked for this program.";
    if (s.sphone.replace(/\D/g, "").length < 10) return "Enter their 10 digit contact number.";
    if (langMode === "required" && !s.language) return "Choose the language.";
    if (isHatha) {
      const on = Object.entries(s.practices).filter(([, p]) => p.on);
      if (!on.length) return "Pick at least one Hatha Yoga program.";
      for (const [n, p] of on) if (!p.start || !p.end || p.end < p.start) return `Enter valid dates for ${n}.`;
    } else if (isVisit) {
      const v = s.visit;
      const mv = missing([[v.vb, "boarding point"], [v.vdd, "departure date"], [v.vdt, "departure time"], [v.vad, "arrival date"], [v.vat, "arrival time"], [v.vc, "contact"], [v.ve, "expected participants"], [v.vf, "fee"], [v.vm, "map link"]]);
      if (mv) return mv;
      if (v.vad < v.vdd) return "The arrival date is before the departure date.";
      if (!(v.vbm ?? "").trim()) return "Add the boarding point in Malayalam.";
    } else {
      if (!s.start) return "Choose the start date.";
      if (s.end && s.end < s.start) return "The end date is before the start date.";
      if (s.timeFrom && s.timeTo && (!s.end || s.end === s.start) && s.timeTo <= s.timeFrom) return "The end time must be after the start time.";
    }
    if (centreRegLink && s.rl.trim() && !/^https?:\/\/\S+\.\S+$/.test(s.rl.trim())) return "The registration link must start with http:// or https://.";
    if (mapBad(isVisit ? s.visit.vm : isTemple ? s.temple.tm : isPrivate ? s.inst.im : s.map)) return "The map link does not work. " + MAP_HELP;
    if (isPrivate && cityInsts.length > 0 && !s.inst.iid) return "Choose the institution, or pick New institution.";
    if (isPrivate) {
      const L: Record<string, string> = { in: "institution name", ia: "address", inml: "institution name in Malayalam", iaml: "address in Malayalam", ip: "pincode", ic: "contact person", iph: "their phone", iv: "volunteer point of contact", ivp: "volunteer phone" };
      const mi = missing(["in", "ia", ...(instSame ? ["inml", "iaml"] : []), "ip", "ic", "iph", "iv", "ivp"].map((k) => [s.inst[k], L[k]] as [unknown, string]));
      if (mi) return mi;
    }
    if (isTemple) {
      const t = s.temple;
      const mt = missing([[t.toc, "occasion"], [s.tof.length ? "x" : "", "offerings"], [t.tn, "temple name"], [t.ta, "address"], [t.tp, "pincode"], [t.tc, "contact person"], [t.tph, "their phone"]]);
      if (mt) return mt;
    }
    return usesHall ? venueProblem({ online, meeting, atInstitution: instSame, hall: s.hall, reg: s.reg, contact: s.c1, newVenue: s.venueId === OTHER ? [s.venueText, s.vaddr, s.venueMl, s.vaddrMl] : null }) : null;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const problem = check();
    if (problem) return setError(problem);
    setSaving(true);

    const on = Object.entries(s.practices).filter(([, p]) => p.on);
    const practices = Object.fromEntries(on.map(([n, p]) => [n, { start: p.start, end: p.end, from: p.from, to: p.to }]));
    let start = s.start, end = s.end || s.start;
    if (isHatha) { start = on.map(([, p]) => p.start).sort()[0]; end = on.map(([, p]) => p.end).sort().slice(-1)[0]; }
    if (isVisit) { start = s.visit.vdd; end = s.visit.vad; }

    const details: Record<string, unknown> = {
      origin: staff ? "Scheduler" : open ? "Public form" : "Centre",
      place: s.place.trim().replace(/\s+/g, " "),
      sender: s.sender.trim(), senderPhone: s.sphone.trim(),
      hallBooked: usesHall && !meeting ? s.hall : "", hallRent: s.rent, regExpected: isVisit ? s.visit.ve : s.reg,
      venueText: !instSame && s.venueId === OTHER ? s.venueText.trim() : "", venueAddress: !instSame && s.venueId === OTHER ? s.vaddr.trim() : "", venueMl: !instSame && s.venueId === OTHER ? s.venueMl.trim() : "", venueAddressMl: !instSame && s.venueId === OTHER ? s.vaddrMl.trim() : "", pincode: s.pin, map: s.map,
      contact1: isVisit ? s.visit.vc : s.c1, contact2: s.c2, gamesGround: isIE ? s.games : "", classMaterials: isIE ? s.mats : "",
      batches: isIE ? s.batches : [], closingMorning: isIE ? s.closingMorning : false, youth: s.youth,
      ...(!isHatha && !isVisit && !isIE ? { timeFrom: s.timeFrom, timeTo: s.timeTo } : {}),
      creativeName: s.cn, creativePhone: s.cp, note: s.note.trim(),
      ...(isHatha ? { practices } : {}),
      ...(!isVisit && centreRegLink ? { regLink: s.rl.trim() } : {}),
      ...(base === "Other" ? { otherName: s.otherName.trim() } : {}),
      ...(canChoose ? { regBy } : {}),
      ...(canSayVol ? { volAssigned } : {}),
      ...(isVisit ? { visitType: s.vt, boarding: s.visit.vb, boardingMl: (s.visit.vbm ?? "").trim(), boardingMap: (s.visit.vm ?? "").trim(), departDate: s.visit.vdd, departTime: s.visit.vdt, arriveDate: s.visit.vad, arriveTime: s.visit.vat, regLink: s.visit.vr, fee: s.visit.vf } : {}),
      ...(isPrivate ? { institution: { ...s.inst, same: instSame ? "Yes" : "No", ...(instSame ? {} : { inml: "", iaml: "" }) } } : {}),
      ...(isTemple ? { occasion: s.temple.toc === "Other occasion" ? s.temple.ton || "Other occasion" : s.temple.toc, offerings: s.tof, temple: { ...s.temple, facilities: s.tfa } } : {}),
      form: s,   // the whole form, so Edit request can reopen it exactly as it was filled in
    };
    if (isPrivate && !open) {
      // Keep the institution for next time: any private program at this centre can pick it again.
      const sv = await supabase.rpc("save_institution", { p_city: s.cityId, p_name: s.inst.in ?? "", p_address: s.inst.ia ?? "", p_pincode: s.inst.ip ?? "", p_map: s.inst.im ?? "", p_name_ml: instSame ? s.inst.inml ?? "" : "", p_address_ml: instSame ? s.inst.iaml ?? "" : "", p_contact: s.inst.ic ?? "", p_phone: s.inst.iph ?? "" });
      if (sv.error) { setSaving(false); return setError(sv.error.message); }
    }
    const row = {
      city_id: s.cityId, program_name: program, start_date: start, end_date: end,
      language: langMode === "none" ? null : s.language || null,
      venue_id: !instSame && s.venueId && s.venueId !== OTHER ? s.venueId : null, details,
    };

    if (initial) {
      const { error } = await supabase.from("requests").update({ ...row, updated_at: new Date().toISOString() }).eq("id", initial.id);
      if (error) { setSaving(false); return setError(error.message); }
      await supabase.from("request_history").insert({ request_id: initial.id, by_email: me?.email, action: "Edited" });
      // A request that is already on the website is refreshed there too.
      if (initial.status === "Web updated") {
        const r = await supabase.rpc("publish_request", { p_request: initial.id });
        if (r.error) { setSaving(false); return setError(`Saved, but the website could not be updated: ${r.error.message}`); }
      }
      return router.push(`/scheduling/${initial.id}`);
    }
    // Hatha Scheduling alone cannot read another program's request (sql/191), so it goes in by the public form's own function.
    if (open || (hathaOnly && !isHathaProgram(program, programs))) {
      const r = await supabase.rpc("submit_open_request", { p: { row, details, website: trap } });
      setSaving(false);
      const res = r.data as { ok: boolean; ref?: string; error?: string } | null;
      if (r.error || !res) return setError("Could not send the request. Please try again.");
      if (!res.ok) return setError(res.error ?? "Could not send the request.");
      return setDone(res.ref ?? "");
    }
    const { data, error } = await supabase.from("requests").insert({ ...row, status: "Submitted", created_by: me?.email }).select("id").single();
    if (error) {
      setSaving(false);
      return setError(error.message.includes("row-level security") ? "You can't raise this request (check the centre and program)." : error.message);
    }
    await supabase.from("request_history").insert({ request_id: data.id, by_email: me?.email, action: "Created" });
    router.push(`/scheduling/${data.id}`);
  };

  if (done !== null) return (
    <div className="sch-form" style={{ textAlign: "center", padding: "32px 0" }}>
      <h1>Request received</h1>
      <p className="sub" style={{ fontSize: 15 }}>Thank you, {s.sender.trim()}. The scheduling team will check it and call {s.sphone.trim()} if they need anything more. Nothing is announced until they confirm it.</p>
      {done && <p className="sub">Your reference: <b>{done}</b></p>}
      {hathaOnly && <p className="sub">It is with Program Scheduling, so it is not in your own list, which has only Hatha requests.</p>}
      <div><button type="button" className="o" onClick={() => { setDone(null); setS(EMPTY); setTrap(""); }}>Send another request</button></div>
    </div>
  );

  return (
    <form onSubmit={submit} className="sch-form">
      <style>{FORM_CSS}</style>
      <div className="pghd">
        <h1>{initial ? "Edit request" : "Kerala Program Request"}</h1>
        <div className="sub">{cco ? "Fill this in once with everything about the program." : "Fill this in once with everything about the program. The scheduler takes it from here."}</div>
      </div>

      <section className="card">
        <h2>Who asked for this</h2>
        <p className="csub">The centre and the person raising this program.</p>
        <div className="f">
          <div className="f two" style={{ gridColumn: "1 / -1" }}>
            {/* A centre coordinator's request is for the centre in the menu bar, so the form does not name it again. Only a program
                held elsewhere (its own centre in Program setup, such as an Ashram visit) says where. */}
            <Field label="Centre" req hide={fixedCentre && (!s.cityId || s.cityId === pickedCentre)}>
              {fixedCentre ? <div className="ccfix" aria-live="polite">{cities.find((c) => c.id === s.cityId)?.name ?? "Loading…"}</div> : <select value={s.cityId} onChange={(e) => setS((p) => ({ ...p, cityId: e.target.value, place: "" }))}>
                <option value="">Select the centre</option>
                <CityOptions cities={chosen?.default_city_id && !staff ? visCities : myCities} districts={districts} />
              </select>}
              {kwCleared && !s.cityId && chosen ? <div className="sub" role="status">{baseName(chosen.name)} cannot be raised for All Kerala. Choose a centre.</div> : null}
            </Field>
            <Field label="Place (optional)" hint="Fill this only if you want this place to be shown prominently instead of the centre in creatives.">
              <input list="place-list" maxLength={60} disabled={!s.cityId} placeholder={s.cityId ? "Pick or type a place" : "Choose a centre first"} value={s.place} onChange={(e) => set("place", e.target.value)} autoComplete="off" />
              <datalist id="place-list">{cityTowns.map((t) => <option key={t.name} value={t.name} />)}</datalist>
            </Field>
          </div>
          {who ? (
            <div className="f two" style={{ gridColumn: "1 / -1" }}>
              <Field label="Name" req><input maxLength={60} value={s.sender} onChange={(e) => set("sender", e.target.value)} autoComplete="off" /></Field>
              <Field label="Contact number" req hint="The person at the centre who asked for this program.">
                <input inputMode="numeric" maxLength={10} value={s.sphone} onChange={(e) => set("sphone", e.target.value)} autoComplete="off" />
              </Field>
            </div>
          ) : (
            <div className="hint" style={{ gridColumn: "1 / -1" }}>
              {s.sender && s.sphone ? <>Raised by <b>{s.sender}</b> · {s.sphone}. This comes from your profile.</> : cco ? "Your name and mobile number are not in your profile yet. Ask for them to be added to your profile." : "Your name and mobile number are not in your profile yet. Ask the admin to add them under People."}
            </div>
          )}
        </div>
      </section>

      <section className="card">
        <h2>Program</h2>
        <p className="csub">What is being held, and when.</p>
        <div className="stack">
          <Field label="Which program" req>
            <Seg name="pg" tiles list={tiles} value={s.pg} onChange={(v) => setS((p) => ({ ...p, pg: v, sp: GR[v] ? groupItems(v)[0] ?? "" : "", aud: "Public" }))} />
          </Field>
          {inGroup && (
            <Field label="Which one" req>
              <Seg name="sp" tiles list={groupItems(s.pg)} value={s.sp} onChange={(v) => setS((p) => ({ ...p, sp: v, aud: "Public" }))} />
            </Field>
          )}
          {isVisit && (
            <Field label="Type of visit" req>
              <Seg name="vt" list={Object.keys(VPROG).filter((n) => has(VPROG[n]))} value={s.vt} onChange={(v) => set("vt", v)} />
            </Field>
          )}
          {chosen?.note && <div className="hint">{chosen.note}</div>}
          {base === "Other" && (
            <Field label="Program name" req hint="What is this program called? It shows on the request as Other and this name. It is not listed on the public website.">
              <input maxLength={80} value={s.otherName} onChange={(e) => set("otherName", e.target.value)} autoComplete="off" />
            </Field>
          )}
          <Field label="Conducted for" req hide={!canPrivate}>
            <Seg name="aud" list={["Public", "Private institution"]} value={s.aud} onChange={(v) => set("aud", v)} />
          </Field>
          <Field label="Language" req={langMode === "required"} hide={!base || langMode === "none"}>
            <Seg name="language" list={["Malayalam", "English"]} value={s.language} onChange={(v) => set("language", v)} />
          </Field>
          <Field label="Number of days" req hide={!isIE}>
            <Seg name="days" list={["7", "4"]} value={s.days} onChange={(v) => set("days", v)} />
          </Field>
          {base && !isHatha && !isVisit && (
            <div className="f two">
              <Field label="Start date" req><input type="date" min={initial ? undefined : today} value={s.start} onChange={(e) => set("start", e.target.value)} /></Field>
              <Field label="End date" hint={isIE ? "Worked out from the number of days." : "Leave empty for a single day."}>
                <input type="date" min={s.start || today} value={s.end} readOnly={isIE} onChange={(e) => set("end", e.target.value)} />
              </Field>
            </div>
          )}
          {base && !isHatha && !isVisit && !isIE && (
            <div className="f two">
              <Field label="Start time (optional)"><input type="time" value={s.timeFrom} onChange={(e) => set("timeFrom", e.target.value)} /></Field>
              <Field label="End time (optional)"><input type="time" value={s.timeTo} onChange={(e) => set("timeTo", e.target.value)} /></Field>
            </div>
          )}
          <Field label="Batches" req hide={!isIE} hint="Pick every batch you plan to run.">
            <Multi list={["6:00 am", "10:00 am", "6:00 pm"]} value={s.batches} onChange={(v) => set("batches", v)} />
          </Field>
          {isIE && (
            <label className="hrow">
              <input type="checkbox" checked={s.closingMorning} onChange={(e) => set("closingMorning", e.target.checked)} />
              <span>Closing day: morning session only</span>
            </label>
          )}
          <Field label="Youth program" hide={!isIE} hint="Choose Yes for a free, CSR-supported Youth program. The fee is then zero.">
            <Seg name="youth" list={["No", "Yes"]} value={s.youth} onChange={(v) => set("youth", v)} />
          </Field>
        </div>
        {isHatha && (
          <div className="stack">
            <label className="lb">{onePractice ? "Hatha Yoga program (pick one)" : "Hatha Yoga programs (pick one or more)"} <span className="req">*</span></label>
            {onePractice && <div className="sub">Foundation programs take one program per request. Raise another request for each extra program.</div>}
            <div className="hpick">
              {HATHA.map(([name, hint]) => {
                const p = s.practices[name];
                return (
                  <div key={name}>
                    <label className="hrow">
                      <input type={onePractice ? "radio" : "checkbox"} name="hathapick" checked={!!p?.on} onChange={(e) => toggleHatha(name, e.target.checked)} />
                      <span><b>{name}</b>{hint && <span className="sub"> · usually {hint}</span>}</span>
                    </label>
                    {p?.on && (
                      <div className="f two hsub">
                        <Field label="Start date" req><input type="date" min={today} value={p.start} onChange={(e) => setPractice(name, "start", e.target.value)} /></Field>
                        <Field label="End date" req><input type="date" min={p.start || today} value={p.end} onChange={(e) => setPractice(name, "end", e.target.value)} /></Field>
                        <Field label="Daily from (optional)"><input type="time" value={p.from} onChange={(e) => setPractice(name, "from", e.target.value)} /></Field>
                        <Field label="Daily to (optional)"><input type="time" value={p.to} onChange={(e) => setPractice(name, "to", e.target.value)} /></Field>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="sub">{onePractice ? "Durations are only a guide. Dates are required." : "Durations are only a guide. Dates are required for each program you pick."}</div>
          </div>
        )}
      </section>

      {(canChoose || canSayVol) && (
        <section className="card">
          <h2>How this program runs</h2>
          <p className="csub">{cco ? "These may change when the request is confirmed." : "The scheduler can change these when confirming."}</p>
          <div className="stack">
            {canChoose && (
              <Field label="Registration" hint="Centre program: your centre takes the registrations. Foundation program: registration is on the Foundation portal.">
                <Seg name="regBy" list={["Centre program", "Foundation program"]} value={regBy === "Centre" ? "Centre program" : "Foundation program"} onChange={(v) => set("regBy", v === "Centre program" ? "Centre" : "Ashram")} />
              </Field>
            )}
            {canSayVol && (
              <Field label="Is a conducting volunteer already assigned?" hint="Choose Yes if your centre already has the volunteer who will conduct this.">
                <Seg name="volAssigned" list={["No", "Yes"]} value={volAssigned} onChange={(v) => set("volAssigned", v)} />
              </Field>
            )}
          </div>
        </section>
      )}

      {isVisit && (
        <section className="card">
          <h2>{s.vt}</h2>
          <div className="stack">
            {boardPts.length > 0 && (
              <Field label="Earlier boarding points" hint="Pick one to fill in its name, Malayalam and map link. You can still change them.">
                <BoardingPick id="vb_pick" list={boardPts} name={s.visit.vb ?? ""} onPick={(b) => setS((p) => ({ ...p, visit: { ...p.visit, vb: b.name, vbm: b.name_ml ?? "", vm: b.map_url ?? "" } }))} />
              </Field>
            )}
            <Field label="Boarding point" req><input maxLength={200} value={s.visit.vb ?? ""} onChange={(e) => setIn("visit", "vb", e.target.value)} placeholder="Where the group boards, e.g. Mavungal, Kanhangad" /></Field>
            <Field label="Boarding point in Malayalam" req hint="This goes on the poster.">
              <input lang="ml" maxLength={300} value={s.visit.vbm ?? ""} onChange={(e) => setIn("visit", "vbm", e.target.value)} />
              {(s.visit.vb ?? "").trim() ? <a className="lk" href={googleTranslateUrl(s.visit.vb.trim())} target="_blank" rel="noopener noreferrer">Open the English text in Google Translate</a> : null}
            </Field>
            <div className="f two">
              <Field label="Departure date" req><input type="date" min={today} value={s.visit.vdd ?? ""} onChange={(e) => setIn("visit", "vdd", e.target.value)} /></Field>
              <Field label="Departure time" req><input type="time" value={s.visit.vdt ?? ""} onChange={(e) => setIn("visit", "vdt", e.target.value)} /></Field>
              <Field label="Arrival date" req><input type="date" min={s.visit.vdd || today} value={s.visit.vad ?? ""} onChange={(e) => setIn("visit", "vad", e.target.value)} /></Field>
              <Field label="Arrival time" req><input type="time" value={s.visit.vat ?? ""} onChange={(e) => setIn("visit", "vat", e.target.value)} /></Field>
            </div>
            <div className="f two">
              <Field label="Inquiry contact 1 (primary)" req hint="The numbers people call to ask about the visit."><input inputMode="numeric" maxLength={11} value={s.visit.vc ?? ""} onChange={(e) => setIn("visit", "vc", e.target.value)} /></Field>
              <Field label="Inquiry contact 2 (secondary)"><input inputMode="numeric" maxLength={11} value={s.c2} onChange={(e) => set("c2", e.target.value)} /></Field>
            </div>
            <Field label="Registration form link" hint="Only if you have one."><input inputMode="url" placeholder="https://…" value={s.visit.vr ?? ""} onChange={(e) => setIn("visit", "vr", e.target.value)} /></Field>
            <div className="f two">
              <Field label="Expected participants" req><input inputMode="numeric" maxLength={4} value={s.visit.ve ?? ""} onChange={(e) => setIn("visit", "ve", e.target.value)} /></Field>
              <Field label="Visit fee (₹)" req><input inputMode="numeric" maxLength={6} value={s.visit.vf ?? ""} onChange={(e) => setIn("visit", "vf", e.target.value)} /></Field>
            </div>
            <Field label="Google map link of the boarding point" req hint={MAP_HELP}><input inputMode="url" placeholder="https://…" value={s.visit.vm ?? ""} onChange={(e) => setIn("visit", "vm", e.target.value)} /></Field>
          </div>
        </section>
      )}

      {isPrivate && (
        <section className="card">
          <h2>Private institution</h2>
          <div className="stack">
            {cityInsts.length > 0 && (
              <Field label="Institution" req hint="Institutions this centre has used before. Pick one to fill in its details, or add a new one.">
                <select value={s.inst.iid ?? ""} onChange={(e) => pickInst(e.target.value)}>
                  <option value="">Choose an institution…</option>
                  {cityInsts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  <option value="new">New institution…</option>
                </select>
              </Field>
            )}
            {(cityInsts.length === 0 || s.inst.iid) && <>
            <Field label="Institution name" req><input maxLength={120} value={s.inst.in ?? ""} onChange={(e) => setIn("inst", "in", e.target.value)} /></Field>
            <Field label="Institution address" req><input maxLength={250} value={s.inst.ia ?? ""} onChange={(e) => setIn("inst", "ia", e.target.value)} /></Field>
            {!online && <label style={{ display: "flex", flexDirection: "row", alignItems: "flex-start", gap: 10, fontWeight: 500 }}>
              <input type="checkbox" style={{ width: 18, height: 18, minHeight: 0, marginTop: 2, flex: "none" }} checked={instSame} onChange={(e) => setIn("inst", "same", e.target.checked ? "Yes" : "No")} />
              <span>The program is held at this institution<span className="sub" style={{ display: "block", fontWeight: 400 }}>Untick it if the program is at a different place. You will then choose that venue below.</span></span>
            </label>}
            {instSame && <>
            <Field label="Institution name in Malayalam" req hint={cco ? "This goes on the poster." : "The creative team puts this on the poster."}><input lang="ml" maxLength={200} value={s.inst.inml ?? ""} onChange={(e) => setIn("inst", "inml", e.target.value)} />
              {s.inst.in?.trim() ? <a className="lk" href={googleTranslateUrl(s.inst.in.trim())} target="_blank" rel="noopener noreferrer">Open the English name in Google Translate, then copy the Malayalam here</a> : null}</Field>
            <Field label="Institution address in Malayalam" req><input lang="ml" maxLength={400} value={s.inst.iaml ?? ""} onChange={(e) => setIn("inst", "iaml", e.target.value)} />
              {s.inst.ia?.trim() ? <a className="lk" href={googleTranslateUrl(s.inst.ia.trim())} target="_blank" rel="noopener noreferrer">Open the English address in Google Translate, then copy the Malayalam here</a> : null}</Field>
            </>}
            <div className="f two">
              <Field label="Pincode" req><input inputMode="numeric" maxLength={6} value={s.inst.ip ?? ""} onChange={(e) => setIn("inst", "ip", e.target.value)} /></Field>
              <Field label="Map link" hint={MAP_HELP}><input inputMode="url" placeholder="https://…" value={s.inst.im ?? ""} onChange={(e) => setIn("inst", "im", e.target.value)} /></Field>
              <Field label="Institution point of contact" req><input maxLength={60} value={s.inst.ic ?? ""} onChange={(e) => setIn("inst", "ic", e.target.value)} /></Field>
              <Field label="Their phone" req><input inputMode="numeric" maxLength={10} value={s.inst.iph ?? ""} onChange={(e) => setIn("inst", "iph", e.target.value)} /></Field>
              <Field label="Volunteer point of contact" req><input maxLength={60} value={s.inst.iv ?? ""} onChange={(e) => setIn("inst", "iv", e.target.value)} /></Field>
              <Field label="Their phone" req><input inputMode="numeric" maxLength={10} value={s.inst.ivp ?? ""} onChange={(e) => setIn("inst", "ivp", e.target.value)} /></Field>
            </div>
            </>}
          </div>
        </section>
      )}

      {isTemple && (
        <section className="card">
          <h2>Temple offerings</h2>
          <div className="stack">
            <Field label="Occasion" req><Seg name="toc" list={["Maha Shivaratri", "Other occasion"]} value={s.temple.toc ?? ""} onChange={(v) => setIn("temple", "toc", v)} /></Field>
            <Field label="Occasion name" req hide={s.temple.toc !== "Other occasion"}><input maxLength={80} value={s.temple.ton ?? ""} onChange={(e) => setIn("temple", "ton", e.target.value)} /></Field>
            <Field label="Offerings" req hint="Pick every offering you want, for Maha Shivaratri or any other occasion.">
              <Multi list={PROGRAM_OFFERINGS["Temple offerings"]} value={s.tof} onChange={(v) => set("tof", v)} />
            </Field>
            <div className="f two">
              <Field label="Participants expected (Rudraksha Diksha)" hide={!s.tof.includes("Rudraksha Diksha")}><input inputMode="numeric" maxLength={5} value={s.temple.tpe ?? ""} onChange={(e) => setIn("temple", "tpe", e.target.value)} /></Field>
              <Field label="Footfall expected (live streaming)" hide={!s.tof.includes("Live streaming")}><input inputMode="numeric" maxLength={5} value={s.temple.tfo ?? ""} onChange={(e) => setIn("temple", "tfo", e.target.value)} /></Field>
              <Field label="Temple confirmed Rudraksha Diksha" hide={!s.tof.includes("Rudraksha Diksha")}><Seg name="tdc" list={YN} value={s.temple.tdc ?? ""} onChange={(v) => setIn("temple", "tdc", v)} /></Field>
              <Field label="Temple confirmed live streaming" hide={!s.tof.includes("Live streaming")}><Seg name="tlc" list={YN} value={s.temple.tlc ?? ""} onChange={(v) => setIn("temple", "tlc", v)} /></Field>
            </div>
            <Field label="Temple name" req hint="Pick a temple of this centre from the list, or type a new one.">
              <input maxLength={120} list="temple-list" disabled={!s.cityId} placeholder={s.cityId ? "Pick or type a temple" : "Choose a centre first"} value={s.temple.tn ?? ""} onChange={(e) => pickTemple(e.target.value)} />
              <datalist id="temple-list">{temples.filter((t) => t.city_id === s.cityId).map((t) => <option key={t.name} value={t.name} />)}</datalist>
            </Field>
            <Field label="Temple address" req><input maxLength={250} value={s.temple.ta ?? ""} onChange={(e) => setIn("temple", "ta", e.target.value)} /></Field>
            <div className="f two">
              <Field label="Pincode" req><input inputMode="numeric" maxLength={6} value={s.temple.tp ?? ""} onChange={(e) => setIn("temple", "tp", e.target.value)} /></Field>
              <Field label="Map link" hint={MAP_HELP}><input inputMode="url" placeholder="https://…" value={s.temple.tm ?? ""} onChange={(e) => setIn("temple", "tm", e.target.value)} /></Field>
              <Field label="Point of contact" req><input maxLength={60} value={s.temple.tc ?? ""} onChange={(e) => setIn("temple", "tc", e.target.value)} /></Field>
              <Field label="Their phone" req><input inputMode="numeric" maxLength={10} value={s.temple.tph ?? ""} onChange={(e) => setIn("temple", "tph", e.target.value)} /></Field>
            </div>
            <Field label="Facilities at the temple"><Multi list={FACILITIES} value={s.tfa} onChange={(v) => set("tfa", v)} /></Field>
          </div>
        </section>
      )}

      {usesHall && base && (
        <>
        {!online && <section className="card">
          <h2>{meeting ? "Venue (optional)" : "Venue and hall"}</h2>
          <p className="csub">Where it will be held.</p>
          <div className="stack">
            {!meeting && <><Field label="Hall booked" req hint={cco ? "If not booked yet, choose No." : "If not booked yet, choose No. The scheduler will follow up with the centre coordinator."}>
              <Seg name="hall" list={YN} value={s.hall} onChange={(v) => set("hall", v)} />
            </Field>
            <div className="f two">
              <Field label="Total hall rent (₹)" hint="Enter 0 if none."><input inputMode="numeric" value={s.rent} onChange={(e) => set("rent", e.target.value)} /></Field>
              <Field label="Registrations expected" req><input inputMode="numeric" value={s.reg} onChange={(e) => set("reg", e.target.value)} /></Field>
            </div></>}
            <Field label="Venue" hint="Pincode and map link are filled in from the venue list." hide={instSame}>
              <select value={s.venueId} disabled={!s.cityId} onChange={(e) => pickVenue(e.target.value)}>
                <option value="">{s.cityId ? "Not decided yet" : "Choose a centre first"}</option>
                {cityVenues.map((v) => <option key={v.id} value={v.id}>{v.name}{venueAddr(v.name, v.address) ? `, ${venueAddr(v.name, v.address)}` : ""}</option>)}
                {s.cityId && <option value={OTHER}>Other / new venue…</option>}
              </select>
              {s.venueId && s.venueId !== OTHER && (() => { const cv = cityVenues.find((v) => v.id === s.venueId); const a = venueAddr(cv?.name, cv?.address); return a ? <div className="sub">{a}</div> : null; })()}
              {s.venueId === OTHER && (
                <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
                  <input maxLength={200} placeholder="Venue name" aria-label="Venue name" value={s.venueText} onChange={(e) => set("venueText", e.target.value)} />
                  <input maxLength={400} placeholder="Venue address" aria-label="Venue address" value={s.vaddr} onChange={(e) => set("vaddr", e.target.value)} />
                  <input lang="ml" maxLength={200} placeholder="Venue name in Malayalam" aria-label="Venue name in Malayalam" value={s.venueMl} onChange={(e) => set("venueMl", e.target.value)} />
                  <input lang="ml" maxLength={400} placeholder="Venue address in Malayalam" aria-label="Venue address in Malayalam" value={s.vaddrMl} onChange={(e) => set("vaddrMl", e.target.value)} />
                  {s.venueText.trim() || s.vaddr.trim() ? <a className="lk" href={googleTranslateUrl([s.venueText.trim(), s.vaddr.trim()].filter(Boolean).join(", "))} target="_blank" rel="noopener noreferrer">Open the English text in Google Translate, then copy the Malayalam here</a> : null}
                </div>
              )}
            </Field>
            <div className="f two">
              <Field label="Pincode"><input inputMode="numeric" maxLength={6} value={s.pin} onChange={(e) => set("pin", e.target.value)} /></Field>
              <Field label="Map link" hint={MAP_HELP}><input inputMode="url" placeholder="https://…" value={s.map} onChange={(e) => set("map", e.target.value)} /></Field>
              <Field label="Games ground" hide={!isIE}><Seg name="games" list={YN} value={s.games} onChange={(v) => set("games", v)} /></Field>
              <Field label="Class materials" hide={!isIE}><Seg name="mats" list={YN} value={s.mats} onChange={(v) => set("mats", v)} /></Field>
            </div>
          </div>
        </section>}
        <section className="card">
          <h2>Inquiry contacts</h2>
          <p className="csub">The numbers people call to ask about this program.</p>
          <div className="stack">
            <div className="f two">
              <Field label="Inquiry contact 1 (primary)" req><input inputMode="numeric" maxLength={11} value={s.c1} onChange={(e) => set("c1", e.target.value)} /></Field>
              <Field label="Inquiry contact 2 (secondary)"><input inputMode="numeric" maxLength={11} value={s.c2} onChange={(e) => set("c2", e.target.value)} /></Field>
            </div>
            {dc && <div className="hint">Filled from {dc.name}. Change it if this program has a different number. The website shows the number on this request.</div>}
          </div>
        </section>
        </>
      )}

      {centreRegLink && (
        <section className="card">
          <h2>Registration link</h2>
          <p className="csub">Optional.</p>
          <div className="stack">
            <Field label="Link to register" hint="Only if you have one, such as a registration form. It becomes the Register button on the website. Leave it empty if people register another way.">
              <input inputMode="url" placeholder="https://…" value={s.rl} onChange={(e) => set("rl", e.target.value)} />
            </Field>
          </div>
        </section>
      )}

      {base && (
        <section className="card">
          <h2>Creative delivery</h2>
          <div className="stack">
            <div className="hint">{cco ? "The poster and videos for this program are sent to this person." : "The creative team sends the poster and videos for this program to this person."}</div>
            {!who ? <div className="hint">{cco ? "They will be sent to " : "The creative team will send it to "}<b>{s.sender || "you"}</b>{s.sphone ? ` · ${s.sphone}` : ""}, from your profile.</div> : <label className="hrow">
              <input type="checkbox" checked={s.csame} onChange={(e) => setS((p) => ({ ...p, csame: e.target.checked, cn: e.target.checked ? p.sender : "", cp: e.target.checked ? p.sphone : "" }))} />
              <span>Send the creatives to the requester{s.sender.trim() ? <> <b>({s.sender.trim()}{s.sphone.trim() ? `, ${s.sphone.trim()}` : ""})</b></> : " (the name and number entered above)"}</span>
            </label>}
            {who && <div className="f two">
              <Field label="Contact name"><input maxLength={60} readOnly={s.csame} value={s.cn} onChange={(e) => set("cn", e.target.value)} /></Field>
              <Field label="Contact phone"><input inputMode="numeric" maxLength={10} readOnly={s.csame} value={s.cp} onChange={(e) => set("cp", e.target.value)} /></Field>
            </div>}
            <Field label={cco ? "Note (optional)" : "Note for the scheduler (optional)"}><textarea rows={3} value={s.note} onChange={(e) => set("note", e.target.value)} /></Field>
          </div>
        </section>
      )}

      {open && (
        <div aria-hidden="true" style={{ position: "absolute", left: "-9999px", width: 1, height: 1, overflow: "hidden" }}>
          <label>Website<input tabIndex={-1} autoComplete="off" name="website" value={trap} onChange={(e) => setTrap(e.target.value)} /></label>
        </div>
      )}
      {error && <div className="err" role="alert">{error}</div>}
      <div className="subbar">
        <span className="sub">{[base, fixedCentre ? "" : cities.find((c) => c.id === s.cityId)?.name].filter(Boolean).join(" · ") || "Fill in the details above"}</span>
        <button className="btn go" disabled={saving}>{saving ? "Saving…" : initial ? "Save changes" : "Submit request"}</button>
      </div>
    </form>
  );
}
