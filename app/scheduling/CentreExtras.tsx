"use client";

import { readyCreatives, type RequestRow } from "@/lib/scheduling";
import { Ic } from "./Icons";

const todayIst = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);

/** The approved creatives of one request, for its centre coordinator. They are the creative team's Google Drive links, so each opens in a new tab,
 *  where Drive offers its own download (also on phones). Drafts and work under review never reach this list. */
export function CreativesReady({ r }: { r: RequestRow }) {
  const links = readyCreatives(r, todayIst());
  if (!links.length) return null;
  return (
    <section className="ccx" aria-label="Creatives ready to download">
      <h3>Creatives ready to download</h3>
      {links.map((l, i) => (
        <div className="ccxr" key={i}>
          <span className="ccxi" aria-hidden="true"><Ic n="image" /></span>
          <span className="ccxn"><b>{l.name || "Creative"}</b><small>Google Drive link</small></span>
          <a className="ccxb" href={l.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${l.name || "creative"} to download`}><Ic n="download" />Open</a>
        </div>
      ))}
    </section>
  );
}

/** The centre coordinator's own sections at the end of the request detail, after the status and creative lines.
 *  New sections for this role go here, in this order (the announcement message card comes next, from its own change). */
export function CentreDetailSections({ r }: { r: RequestRow }) {
  return (
    <>
      <CreativesReady r={r} />
    </>
  );
}
