"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { REQUEST_COLS, centreIds, groupedByCentre, progTitle } from "@/lib/scheduling";
import { useMe } from "./MeContext";
import RequestPanel from "./RequestPanel";
import RowCard, { type Row } from "./RowCard";
import { useDetailScreen } from "./useDetailScreen";
import { useCentreChoice } from "./CentreChoice";
import { CentreHead } from "./CentreHead";

/** How many requests one read brings, per centre. "Show more" reads the next ones. */
export const CENTRE_PAGE = 30;

type Page = { rows: Row[]; more: boolean };
// Each centre's pages stay in memory for the visit, so going back to a centre (or to all of them) reads nothing again.
const pages = new Map<string, Page>();
const customs = new Map<string, Row[]>();

/** One read: a page of one centre's requests, newest request first (the order their lists had), Cancelled and Web updated included.
 *  The creative counts come with it (creative_state and creative_links are in REQUEST_COLS). The database also limits a centre
 *  coordinator to their own centres, so a forged centre id reads nothing. */
const readPage = (cid: string, from: number, to: number) => supabase.from("requests").select(REQUEST_COLS)
  .eq("city_id", cid)
  .not("status", "in", "(Archived,Central)")
  .order("created_at", { ascending: false }).order("id", { ascending: false })
  .range(from, to);

/** The centre coordinator's Requests: one list (no Overview, stage tabs or counters) of the chosen centre, or of all their centres
 *  under a heading each. The card and the detail are the same ones everyone else sees. */
export default function CentreRequests() {
  const me = useMe();
  const sp = useSearchParams();
  const { mine, sel, ready, counts } = useCentreChoice();
  const who = me?.email ?? "";
  const ids = mine.length ? centreIds(sel, mine) : (me?.centre_ids ?? []);
  const idKey = ids.join(",");
  const grouped = groupedByCentre(sel, mine);
  const [, setTick] = useState(0);
  const redraw = () => setTick((t) => t + 1);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sel1, setSel1] = useState("");
  const [wide, setWide] = useState(false);
  const closeSel = useDetailScreen(wide ? "" : sel1, setSel1);
  const k = (cid: string) => `${who}|${cid}`;

  const fetchFirst = useCallback(async (cid: string, n = CENTRE_PAGE) => {
    const { data, error } = await readPage(cid, 0, n - 1);
    if (error) { setError(error.message); return; }
    pages.set(`${who}|${cid}`, { rows: (data ?? []) as unknown as Row[], more: (data ?? []).length >= n });
  }, [who]);

  // Only the centres not read yet in this visit are read, all at once.
  useEffect(() => {
    if (!ready) return;
    const list = idKey ? idKey.split(",") : [];
    const todo = list.filter((c) => !pages.has(`${who}|${c}`));
    const ck = `${who}|${idKey}`;
    const jobs: Promise<unknown>[] = todo.map((c) => fetchFirst(c));
    if (list.length && !customs.has(ck)) {
      jobs.push(Promise.resolve(supabase.from("requests").select("id, program_name, status, start_date, created_at, creative_state, details, cities(name)")
        .in("city_id", list).eq("details->>kind", "custom").neq("status", "Archived").order("created_at", { ascending: false }).limit(20))
        .then(({ data }) => { customs.set(ck, ((data ?? []) as unknown) as Row[]); }));
    }
    if (jobs.length) void Promise.all(jobs).then(redraw);
  }, [ready, idKey, who, fetchFirst]);

  const showMore = async (cid: string) => {
    const pg = pages.get(k(cid)); if (!pg) return;
    setBusy(cid);
    const { data, error } = await readPage(cid, pg.rows.length, pg.rows.length + CENTRE_PAGE - 1);
    setBusy("");
    if (error) return setError(error.message);
    const got = (data ?? []) as unknown as Row[];
    pages.set(k(cid), { rows: [...pg.rows, ...got.filter((g) => !pg.rows.some((y) => y.id === g.id))], more: got.length >= CENTRE_PAGE });
    redraw();
  };
  // After a change in the detail, that centre's requests already shown are read again in one go.
  const reloadFor = (cid: string) => { void fetchFirst(cid, Math.max(CENTRE_PAGE, pages.get(k(cid))?.rows.length ?? 0)).then(redraw); };

  // A link to one request (/scheduling?open=<id>, after saving a new request) opens it, even when it is not among the first ones.
  const openId = sp.get("open");
  const done = useRef("");
  useEffect(() => {
    if (!ready || !openId || done.current === openId || !/^[\w-]+$/.test(openId)) return;
    done.current = openId;
    if (ids.some((c) => pages.get(k(c))?.rows.some((x) => x.id === openId))) { setSel1(openId); return; }
    void supabase.from("requests").select(REQUEST_COLS).eq("id", openId).maybeSingle().then(({ data }) => {
      const r = data as unknown as Row | null;
      if (!r) return;
      const pg = pages.get(k(r.city_id)) ?? { rows: [], more: false };
      pages.set(k(r.city_id), { ...pg, rows: [r, ...pg.rows.filter((x) => x.id !== r.id)] });
      setSel1(r.id); redraw();
    });
  }, [ready, openId, idKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const f = () => setWide(window.innerWidth >= 1280);
    f(); window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  const all = ids.flatMap((c) => pages.get(k(c))?.rows ?? []);
  const loaded = ids.every((c) => pages.has(k(c)));
  // The wide layout (list on the left, the open request on the right) is switched on the page root, as on the other lists.
  useEffect(() => {
    const el = document.querySelector(".sch");
    el?.classList.toggle("mdp", wide && all.length > 0);
    return () => el?.classList.remove("mdp");
  }, [wide, all.length]);

  const pick = (id: string) => { if (sel1 === id) { if (wide) setSel1(""); else closeSel(); } else setSel1(id); };
  const selRow = all.find((x) => x.id === sel1) ?? null;
  const custom = customs.get(`${who}|${idKey}`) ?? [];
  const ccState = (r: Row) => {
    const d = (r.details ?? {}) as { creativeName?: string };
    if (r.status === "Cancelled") return "Cancelled";
    if (r.creative_state === "Shared") return d.creativeName ? `Delivered to ${d.creativeName}` : "Delivered";
    return r.creative_state ? "With the creative team" : "Requested";
  };
  const many = (me?.centre_ids ?? []).length > 1;

  return (
    <>
      <div className="pghd"><h1>Requests</h1>
        <div className="sub">Every request from your {many ? "centres" : "centre"}, newest first. Scheduling assigns and confirms them.</div></div>
      {error && <div className="card"><div className="why"><div>{error}</div></div></div>}
      {custom.length > 0 && (
        <div className="card ccl">
          <div className="cardh"><h2>Custom creatives</h2></div>
          {custom.map((r) => {
            const d = (r.details ?? {}) as { items?: string[]; item?: string };
            return <div key={r.id} className="ccli"><b>{Array.isArray(d.items) ? d.items.join(", ") : d.item ?? "Custom creative"}</b><span className="sub">{progTitle(r.program_name, r as never)} · {grouped ? `${r.cities?.name ?? ""} · ` : ""}{ccState(r)}</span></div>;
          })}
        </div>
      )}
      <div className="card rql ccv">
        <div className="rqlist nst">
          {ids.map((cid) => {
            const pg = pages.get(k(cid));
            const c = mine.find((m) => m.id === cid);
            return (
              <Fragment key={cid}>
                {grouped && c ? <CentreHead name={c.name} n={counts.requests?.[cid]} unit="request" /> : null}
                {(pg?.rows ?? []).map((r) => (
                  <RowCard key={r.id} r={r} staff={false} noCentre={grouped} sel={sel1 === r.id} open={sel1 === r.id} onPick={() => pick(r.id)}>
                    {!wide && sel1 === r.id && <RequestPanel r={r} onChanged={() => reloadFor(r.city_id)} />}
                  </RowCard>
                ))}
                {grouped && pg && !pg.rows.length ? <div className="sub ccempty">No requests yet.</div> : null}
                {pg?.more ? <div className="ccmore"><button type="button" className="o" disabled={busy === cid} onClick={() => showMore(cid)}>{busy === cid ? "Loading…" : grouped ? `Show more from ${c?.name ?? "this centre"}` : "Show more"}</button></div> : null}
              </Fragment>
            );
          })}
          {!all.length && (!grouped || !loaded) && <div className="card"><div className="sub">{!loaded || !ready ? "Loading…" : "No requests yet. Use “New request” to raise one."}</div></div>}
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
