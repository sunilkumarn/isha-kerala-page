"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { combineUpcoming, isStaff } from "@/lib/scheduling";
import { formatUpcomingWhatsapp } from "@/lib/upcoming-whatsapp";
import { useMe } from "../MeContext";
import { Ic } from "../Icons";

function newToken() {
  const a = new Uint8Array(18);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 24);
}

export default function SharePage() {
  const me = useMe();
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmRenew, setConfirmRenew] = useState(false);
  const [waCopied, setWaCopied] = useState(false);
  const [waText, setWaText] = useState("");
  const [counts, setCounts] = useState<{ total: number; by: Record<string, number> }>({ total: 0, by: {} });

  const load = async () => {
    const { data, error } = await supabase
      .from("share_links")
      .select("token")
      .eq("kind", "upcoming")
      .eq("revoked", false)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) setError(error.message);
    setToken(data?.token ?? null);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!token) return;
    supabase.rpc("upcoming_for_token", { p_token: token }).then(({ data }) => {
      const rows = (data ?? []) as { state: string }[];
      const by: Record<string, number> = {};
      rows.forEach((r) => { by[r.state] = (by[r.state] ?? 0) + 1; });
      setCounts({ total: rows.length, by });
    });
  }, [token]);

  if (!isStaff(me)) return <p className="sub">Only the scheduling team can manage the shared link.</p>;

  const url = token ? `${window.location.origin}/upcoming/${token}` : "";

  // WhatsApp message for the scheduling team only: built from the same list the public link shows.
  const copyWhatsapp = async () => {
    if (!token) return;
    const { data, error } = await supabase.rpc("upcoming_for_token", { p_token: token });
    if (error) return setError(error.message);
    const rows = (data ?? []) as { centre: string; program: string; start_date: string; end_date: string | null; state: string }[];
    const text = formatUpcomingWhatsapp(
      combineUpcoming(rows
        .map((r) => ({ location_name: r.centre, program_name: r.program, start_date: r.start_date, end_date: r.end_date, status: r.state }))
        .sort((a, b) => Number(a.status === "cancelled") - Number(b.status === "cancelled") || a.start_date.localeCompare(b.start_date)))
    );
    setWaText(text);
    try {
      await navigator.clipboard.writeText(text);
      setWaCopied(true);
      setTimeout(() => setWaCopied(false), 1600);
    } catch {
      /* the text stays visible below to copy by hand */
    }
  };

  const renew = async () => {
    setError(null);
    const t = newToken();
    const { error: e1 } = await supabase.from("share_links").update({ revoked: true }).eq("kind", "upcoming").eq("revoked", false);
    if (e1) return setError(e1.message);
    const { error: e2 } = await supabase.from("share_links").insert({ token: t, kind: "upcoming", created_by: me?.email });
    if (e2) return setError(e2.message);
    setConfirmRenew(false);
    await load();
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      window.prompt("Copy this link", url);
    }
  };

  const L: Record<string, string> = { confirmed: "confirmed", center_unconfirmed: "centre yet to confirm", hall_unfinalized: "hall yet to be finalised", ishanga_pending: "Ishanga yet to be assigned", planned: "planned", cancelled: "cancelled or postponed" };
  const parts = Object.keys(L).filter((k) => counts.by[k]).map((k) => `${counts.by[k]} ${L[k]}`);

  const ib = { width: 40, minWidth: 40, padding: 0, display: "inline-grid", placeItems: "center" } as const;
  const icon = (n: string) => <Ic n={n} />;

  return (
    <div className="spg">
      <div className="pghd"><h1>Share upcoming programs</h1></div>
      <div className="card">
        {error && <div className="err" role="alert">{error}</div>}
        {loading ? <div className="sub">Loading…</div> : token ? (
          <>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input id="uu" readOnly value={url} onClick={(e) => e.currentTarget.select()} aria-label="Read-only link" style={{ flex: "1 1 260px", minWidth: 0 }} />
              <button className="o" style={ib} onClick={copy} title={copied ? "Copied" : "Copy link"} aria-label="Copy link">{icon(copied ? "check" : "copy")}</button>
              <button className="o" style={ib} onClick={() => window.open(url, "_blank")} title="Open the list" aria-label="Open the list">{icon("ext")}</button>
              <button className="o" style={ib} onClick={() => setConfirmRenew(true)} title="Make a new link" aria-label="Make a new link">{icon("refresh")}</button>
              <button className="o" style={ib} onClick={copyWhatsapp} title={waCopied ? "Copied" : "Copy as WhatsApp update"} aria-label="Copy as WhatsApp update">{icon(waCopied ? "check" : "chat")}</button>
            </div>
            {confirmRenew && (
              <div className="acts">
                <span className="sub">The old link stops working at once.</span>
                <button onClick={renew}>Make new link</button>
                <button className="o" onClick={() => setConfirmRenew(false)}>Keep the old one</button>
              </div>
            )}
            <div className="sub" title={parts.join(", ")}>{counts.total ? `${counts.total} ${counts.total === 1 ? "program" : "programs"} on the list${parts.length ? ` · ${parts.join(" · ")}` : ""}` : "The list is empty right now."}</div>
            {waText && <textarea readOnly value={waText} onFocus={(e) => e.currentTarget.select()} aria-label="WhatsApp update text" style={{ minHeight: 190, fontSize: 13 }} />}
          </>
        ) : <div className="acts"><button onClick={renew}>Create shared link</button></div>}
      </div>
      {token && (
        <div className="card" style={{ marginTop: 12, padding: 0, overflow: "hidden" }}>
          <iframe title="Upcoming programs" src={`${url}?embed=1`} style={{ width: "100%", height: "calc(100vh - 220px)", minHeight: 520, border: 0, display: "block" }} />
        </div>
      )}
    </div>
  );
}
