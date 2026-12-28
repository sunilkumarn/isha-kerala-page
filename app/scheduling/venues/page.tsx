"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { isUuid, ownsCentre, venueAddr } from "@/lib/scheduling";
import { useMe } from "../MeContext";
import { Ic } from "../Icons";
import { useDistricts } from "../CityOptions";
import { NotAvailable, useCentreChoice } from "../CentreChoice";
import VenueForm, { emptyVenue, type VenueDraft } from "../VenueForm";

type V = { id: string; city_id: string; name: string; address: string | null; pincode: string | null; name_ml: string | null; address_ml: string | null; google_maps_url: string | null };
const VENUE_COLS = "id, city_id, name, address, pincode, name_ml, address_ml, google_maps_url";
// Each centre's list stays in memory for the visit, so switching back to it reads nothing again.
const lists = new Map<string, V[]>();

/** A centre coordinator's venues: the venues of the centre chosen in the menu bar (asked for by that centre in the query; the database
 *  allows them no other venue to change), with Add venue and Edit. No delete. The form and its rules are the ones Settings, Venues uses.
 *  A link to one venue (?open=<id>) opens it, switching to its centre when it is another of theirs. */
export default function CentreVenuesPage() {
  return <Suspense fallback={<p className="sub">Loading…</p>}><Venues /></Suspense>;
}

function Venues() {
  const me = useMe();
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { mine, sel, setSel, ready } = useCentreChoice();
  const districts = useDistricts();
  const key = `${me?.email ?? ""}|${sel}`;
  const [rows, setRows] = useState<V[] | null>(lists.get(key) ?? null);
  const [form, setForm] = useState<VenueDraft | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const cur = useRef(key);   // a read for a centre no longer chosen is kept, not shown
  cur.current = key;

  const load = useCallback(async (force = false) => {
    if (!force && lists.has(key)) { setRows(lists.get(key)!); return; }
    const cid = key.split("|")[1];
    if (!cid) { setRows([]); return; }
    setRows(null);   // never show the last centre's venues while this one loads
    const v = await supabase.from("venues").select(VENUE_COLS).eq("city_id", cid).or("active.is.null,active.eq.true").order("name").limit(1000);
    if (v.error) { setMsg(v.error.message); return; }
    lists.set(key, (v.data ?? []) as V[]);
    if (cur.current === key) setRows(lists.get(key)!);
  }, [key]);
  useEffect(() => { if (ready) void load(); }, [ready, load]);
  // Another centre chosen: a form open for the last one closes.
  const lastSel = useRef(sel);
  useEffect(() => { if (lastSel.current !== sel) { lastSel.current = sel; setForm((f) => (f && f.city_id !== sel ? null : f)); setGone(false); } }, [sel]);

  const edit = (v: V) => { setForm({ id: v.id, city_id: v.city_id, name: v.name, addr: v.address ?? "", pin: v.pincode ?? "", map: v.google_maps_url ?? "", nml: v.name_ml ?? "", aml: v.address_ml ?? "" }); window.scrollTo(0, 0); };
  const openId = sp.get("open");
  const done = useRef("");
  useEffect(() => {
    if (!ready || !openId || done.current === openId) return;
    done.current = openId;
    if (!isUuid(openId)) { setGone(true); return; }
    void supabase.from("venues").select(VENUE_COLS).eq("id", openId).maybeSingle().then(({ data }) => {
      const v = data as V | null;
      if (!v || !ownsCentre(v.city_id, mine)) { setGone(true); return; }
      lastSel.current = v.city_id;
      if (v.city_id !== sel) setSel(v.city_id);
      edit(v);
    });
  }, [ready, openId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!(me?.centre_ids ?? []).length) return <div className="card"><div className="sub">Your login has no centre yet. Ask for your centre to be added to your login.</div></div>;
  if (gone) return <NotAvailable what="venue" back="Back to Venues" go={() => { setGone(false); router.replace(`${pathname}${sel ? `?centre=${encodeURIComponent(sel)}` : ""}`); }} />;
  const saved = () => { lists.delete(key); void load(true); };
  // One card per venue: the name and Edit, then the address (and pincode) as plain text.
  const card = (v: V) => {
    const a = venueAddr(v.name, v.address), pin = (v.pincode ?? "").trim();
    const line = [a, a.includes(pin) ? "" : pin].filter(Boolean).join(" · ");   // a pincode already in the address is not repeated
    return (
      <div className="cccard" key={v.id}>
        <div className="cccardh">
          <b>{v.name}</b>
          {/* "sm" keeps the global desktop button size off this text link */}
          <button type="button" className="sm cclink" aria-label={`Edit ${v.name}`} onClick={() => edit(v)}>Edit</button>
        </div>
        <div className="ccmut">{line || "Address not added"}</div>
      </div>
    );
  };

  return (
    <>
      <div className="pghd pgrow cchd"><div className="pgt"><h1>Venues</h1>
        <div className="sub">Where your programs are held. These are the venue choices on the request form.</div></div>
        {!form && sel && <button type="button" className="ccadd" onClick={() => { setForm(emptyVenue(sel)); window.scrollTo(0, 0); }}><Ic n="plus" />Add venue</button>}
      </div>
      {form && <VenueForm key={form.id ?? "new"} init={form} cities={mine} fixedCentre districts={districts} onDone={(ok) => { setForm(null); if (ok) saved(); }} />}
      {msg && <div className="card"><div className="sub" role="alert">{msg}</div></div>}
      <div className="cclist" aria-label="Venues">
        {(rows ?? []).map(card)}
        {!rows?.length && <div className="sub ccempty">{rows ? "No venues yet. Use Add venue to add the first one." : "Loading…"}</div>}
      </div>
    </>
  );
}
