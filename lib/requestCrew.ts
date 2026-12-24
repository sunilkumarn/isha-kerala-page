// Several Ishangas on one request: who is already taken on other requests, and saving a request's Ishangas as one action that is undone
// when any part of it fails. No imports, so node tests run it directly.

/** The other active requests on these dates as one row per Ishanga: the main one (teacher_id) and every extra one (request_ishangas rows,
 *  never the main one again). A request with no Ishanga gives nothing. rows: null when request_ishangas could not be read (main ones only). */
export function busyOnRequests<R extends { id: string; teacher_id: string | null }>(reqs: R[], rows: { request_id: string; teacher_id: string }[] | null | undefined): (R & { teacher_id: string })[] {
  const out: (R & { teacher_id: string })[] = [];
  const seen = new Set<string>();
  const put = (r: R, t: string) => { const k = `${r.id}|${t}`; if (!seen.has(k)) { seen.add(k); out.push({ ...r, teacher_id: t }); } };
  const byId = new Map(reqs.map((r) => [r.id, r]));
  for (const r of reqs) if (r.teacher_id) put(r, r.teacher_id);
  for (const x of rows ?? []) { const r = byId.get(x.request_id); if (r && x.teacher_id) put(r, x.teacher_id); }
  return out;
}

/** The extra rows to delete and to insert so a request's extra Ishangas become exactly want. */
export function extrasDiff(want: string[], had: string[]): { gone: string[]; add: string[] } {
  return { gone: had.filter((t) => !want.includes(t)), add: want.filter((t) => !had.includes(t)) };
}

/** What saveCrew writes with. Each returns "" when it worked, else the error message (code kept for the duplicate check). */
export type CrewDb = {
  saveRequest: () => Promise<CrewErr>;
  revertRequest: () => Promise<CrewErr>;
  removeExtras: (ids: string[]) => Promise<CrewErr>;
  addExtras: (ids: string[]) => Promise<CrewErr>;
};
export type CrewErr = { message: string; code?: string | null } | null;

/** Saves the request and its extra Ishangas together (in parallel, as few round trips as before). When any part fails, only what this call
 *  did is undone: the request is put back if it was saved, deleted rows are inserted again, inserted rows are deleted. Never deletes a row it
 *  did not insert, so a row another scheduler added at the same moment stays. Returns the first error, or null. */
export async function saveCrew(db: CrewDb, want: string[], had: string[], multi: boolean): Promise<CrewErr> {
  const { gone, add } = multi ? extrasDiff(want, had) : { gone: [], add: [] };
  const [rq, rm, ad] = await Promise.all([
    db.saveRequest(),
    gone.length ? db.removeExtras(gone) : Promise.resolve(null),
    add.length ? db.addExtras(add) : Promise.resolve(null),
  ]);
  if (!rq && !rm && !ad) return null;
  await Promise.all([
    !rq ? db.revertRequest() : Promise.resolve(null),
    !rm && gone.length ? db.addExtras(gone) : Promise.resolve(null),
    !ad && add.length ? db.removeExtras(add) : Promise.resolve(null),
  ]);
  return rq ?? rm ?? ad;
}

/** The words for a failed save: an Ishanga added to this request by someone else at the same moment (the primary key) is said plainly. */
export function crewErrorText(e: CrewErr): string {
  if (!e) return "";
  if (e.code === "23505" || /duplicate key|request_ishangas_pkey/i.test(e.message)) return "Someone else changed the Ishangas on this request just now. Nothing was saved. Close and open the request again, then try again.";
  return `Nothing was saved: ${e.message}`;
}
