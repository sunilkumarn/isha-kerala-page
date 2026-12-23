"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { RECENT_DAYS, REQUEST_COLS, afterFilter, greeting, ownsCentre, progTitle, viewFilter, type ListView } from "@/lib/scheduling";
import { useMe } from "./MeContext";
import RequestPanel from "./RequestPanel";
import RowCard, { type Row } from "./RowCard";
import { useDetailScreen } from "./useDetailScreen";
import { NotAvailable, useCentreChoice } from "./CentreChoice";

/** How many requests one read brings. "Show more" reads the next ones. */
export const CENTRE_PAGE = 30;

type Page = { rows: Row[]; more: boolean };
// Each view's pages of each centre stay in memory for the visit, so going back to a centre or a view reads nothing again.
// The Past view is read only when it is opened.
const pages = new Map<string, Page>();
const customs = new Map<string, Row[]>();
const todayIst = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);

/** One read: up to n of one centre's requests in one view, newest first (start date, undated first, then id), Cancelled included.
 *  The centre and the view's dates are filtered in the query; "after" continues after the last row shown (keyset paging, no offset).
 *  The creative counts come with it (creative_state and creative_links are in REQUEST_COLS). The database also limits a centre
 *  coordinator to their own centres, so a forged centre id reads nothing. */
const readPage = (cid: string, view: ListView, n: number, after?: Row) => supabase.from("requests").select(REQUEST_COLS)
  .eq("city_id", cid)
  .not("status", "in", "(Archived,Central)")
  .or(`and(or(${viewFilter(view, todayIst())})${after ? `,or(${afterFilter(after)})` : ""})`)
  .order("start_date", { ascending: false, nullsFirst: true }).order("id", { ascending: false })
  .limit(n);

/** The centre coordinator's Requests: one list (no Overview, stage tabs or counters) of the centre chosen in the menu bar, read by
 *  that centre in the query. Rows never name the centre. The card and the detail are the same ones everyone else sees. */
export default function CentreRequests() {
  const me = useMe();
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  // The view lives in the address only (?view=past): opening Requests from the menu always starts on "Upcoming and recent".
  const view: ListView = sp.get("view") === "past" ? "past" : "current";
  const past = view === "past";
  const setView = (v: ListView) => {
    const u = new URL(window.location.href);
    if (v === "past") u.searchParams.set("view", "past"); else u.searchParams.delete("view");
    setSel1("");
    router.replace(`${pathname}${u.search}`, { scroll: false });
  };
  const { mine, sel: cid, setSel: setCentre, ready } = useCentreChoice();
  const who = me?.email ?? "";
  const [, setTick] = useState(0);
  const redraw = () => setTick((t) => t + 1);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sel1, setSel1] = useState("");
  const [wide, setWide] = useState(false);
  const closeSel = useDetailScreen(wide ? "" : sel1, setSel1);
  const [gone, setGone] = useState(false);   // a link to a request that is not one of the person's centres'
  const k = (c: string) => `${who}|${view}|${c}`;

  const fetchFirst = useCallback(async (c: string, v: ListView, n = CENTRE_PAGE) => {
    const { data, error } = await readPage(c, v, n);
    if (error) { setError(error.message); return; }
    pages.set(`${who}|${v}|${c}`, { rows: (data ?? []) as unknown as Row[], more: (data ?? []).length >= n });
  }, [who]);

  // The chosen centre's list in this view, and its custom creatives, read once per visit: one query each, by centre in the query.
  useEffect(() => {
    if (!ready || !cid) return;
    const ck = `${who}|${cid}`;
    const jobs: Promise<unknown>[] = pages.has(`${who}|${view}|${cid}`) ? [] : [fetchFirst(cid, view)];
    if (!customs.has(ck)) {
      jobs.push(Promise.resolve(supabase.from("requests").select("id, program_name, status, start_date, created_at, creative_state, details")
        .eq("city_id", cid).eq("details->>kind", "custom").neq("status", "Archived").order("created_at", { ascending: false }).limit(20))
        .then(({ data }) => { customs.set(ck, ((data ?? []) as unknown) as Row[]); }));
    }
    if (jobs.length) void Promise.all(jobs).then(redraw);
  }, [ready, cid, who, view, fetchFirst]);

  // Another centre chosen: the request open from the last one closes.
  const lastCid = useRef(cid);
  useEffect(() => {
    if (lastCid.current === cid) return;
    lastCid.current = cid;
    setGone(false);
    setSel1((s) => (s && !(pages.get(k(cid))?.rows ?? []).some((x) => x.id === s) ? "" : s));
  }, [cid]); // eslint-disable-line react-hooks/exhaustive-deps

  const showMore = async () => {
    const pg = pages.get(k(cid)); if (!pg || !pg.rows.length) return;
    setBusy("more");
    const { data, error } = await readPage(cid, view, CENTRE_PAGE, pg.rows[pg.rows.length - 1]);
    setBusy("");
    if (error) return setError(error.message);
    const got = (data ?? []) as unknown as Row[];
    pages.set(k(cid), { rows: [...pg.rows, ...got.filter((g) => !pg.rows.some((y) => y.id === g.id))], more: got.length >= CENTRE_PAGE });
    redraw();
  };
  // After a change in the detail, the requests already shown are read again in one go.
  const reloadFor = (c: string) => { void fetchFirst(c, view, Math.max(CENTRE_PAGE, pages.get(k(c))?.rows.length ?? 0)).then(redraw); };

  // A link to one request (/scheduling?open=<id>, after saving a new request) opens it, even when it is not among the first ones.
  // A request of another of the person's centres switches the picker to that centre first; one the database does not return to
  // them (another person's centre, or gone) shows "Not available".
  const openId = sp.get("open");
  const done = useRef("");
  useEffect(() => {
    if (!ready || !openId || done.current === openId) return;
    done.current = openId;
    if (!/^[\w-]+$/.test(openId)) { setGone(true); return; }
    if (pages.get(k(cid))?.rows.some((x) => x.id === openId)) { setSel1(openId); return; }
    void supabase.from("requests").select(REQUEST_COLS).eq("id", openId).maybeSingle().then(({ data }) => {
      const r = data as unknown as Row | null;
      if (!r || !ownsCentre(r.city_id, mine)) { setGone(true); return; }
      const pg = pages.get(k(r.city_id));
      if (pg) pages.set(k(r.city_id), { ...pg, rows: [r, ...pg.rows.filter((x) => x.id !== r.id)] });
      else pages.set(`${who}|${view}|${r.city_id}|open`, { rows: [r], more: false });
      lastCid.current = r.city_id;
      if (r.city_id !== cid) setCentre(r.city_id);
      setGone(false); setSel1(r.id); redraw();
    });
  }, [ready, openId, cid]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const f = () => setWide(window.innerWidth >= 1024);
    f(); window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  // The opened request leads the list until the centre's own first page is read (then it is merged in there).
  const pg = cid ? pages.get(k(cid)) : undefined;
  const early = cid ? pages.get(`${k(cid)}|open`) : undefined;
  if (pg && early) { pages.set(k(cid), { ...pg, rows: [...early.rows.filter((r) => !pg.rows.some((x) => x.id === r.id)), ...pg.rows] }); pages.delete(`${k(cid)}|open`); }
  const all = (cid ? pages.get(k(cid))?.rows : undefined) ?? early?.rows ?? [];
  const loaded = !!cid && pages.has(k(cid));
  // The wide layout (list on the left, the open request on the right) is switched on the page root, as on the other lists.
  useEffect(() => {
    const el = document.querySelector(".sch");
    el?.classList.toggle("mdp", wide && all.length > 0);
    return () => el?.classList.remove("mdp");
  }, [wide, all.length]);

  const pick = (id: string) => { if (sel1 === id) { if (wide) setSel1(""); else closeSel(); } else setSel1(id); };
  const selRow = all.find((x) => x.id === sel1) ?? null;
  const custom = customs.get(`${who}|${cid}`) ?? [];
  const ccState = (r: Row) => {
    const d = (r.details ?? {}) as { creativeName?: string };
    if (r.status === "Cancelled") return "Cancelled";
    if (r.creative_state === "Shared") return d.creativeName ? `Delivered to ${d.creativeName}` : "Delivered";
    return r.creative_state ? "In progress" : "Requested";
  };

  if (gone) return <NotAvailable what="request" back="Back to Home" go={() => { setGone(false); router.replace(`${pathname}${cid ? `?centre=${encodeURIComponent(cid)}` : ""}`); }} />;
  return (
    <>
      {/* Home: greeting with the subtitle under it on the left, the view toggle on the right of the same line (it wraps under the subtitle on a narrow phone). */}
      <div className="pghd ccrh">
        <div className="ccrt">
          <h1>{greeting(me?.full_name)}</h1>
          <div className="sub">{past ? `Programs that ended more than ${RECENT_DAYS} days ago` : "Every request from your centre, newest first."}</div>
        </div>
        <div className="ccvt" role="group" aria-label="Which requests">
          <button type="button" className={past ? "" : "on"} aria-pressed={!past} onClick={() => setView("current")}>Upcoming and recent</button>
          <button type="button" className={past ? "on" : ""} aria-pressed={past} onClick={() => setView("past")}>Past</button>
        </div>
      </div>
      {error && <div className="card"><div className="why"><div>{error}</div></div></div>}
      {custom.length > 0 && (
        <div className="card ccl">
          <div className="cardh"><h2>Custom creatives</h2></div>
          {custom.map((r) => {
            const d = (r.details ?? {}) as { items?: string[]; item?: string };
            return <div key={r.id} className="ccli"><b>{Array.isArray(d.items) ? d.items.join(", ") : d.item ?? "Custom creative"}</b><span className="sub">{progTitle(r.program_name, r as never)} · {ccState(r)}</span></div>;
          })}
        </div>
      )}
      <div className="card rql ccv">
        <div className="rqlist nst">
          {all.map((r) => (
            <RowCard key={r.id} r={r} staff={false} sel={sel1 === r.id} open={sel1 === r.id} onPick={() => pick(r.id)}>
              {!wide && sel1 === r.id && <RequestPanel r={r} onChanged={() => reloadFor(r.city_id)} />}
            </RowCard>
          ))}
          {pg?.more ? <div className="ccmore"><button type="button" className="o" disabled={busy === "more"} onClick={showMore}>{busy === "more" ? "Loading…" : "Show more"}</button></div> : null}
          {!all.length && <div className="card"><div className="sub">{!loaded || !ready ? "Loading…" : past ? "No past requests." : "No upcoming requests. Use “New request” to raise one."}</div></div>}
        </div>
        {wide && all.length > 0 && (
          <div id="dtl" className={selRow ? "" : "empty"}>
            {selRow ? <RequestPanel r={selRow} onChanged={() => reloadFor(selRow.city_id)} /> : <div className="ph">Select a request to see its details here.</div>}
          </div>
        )}
      </div>
    </>
  );
}
