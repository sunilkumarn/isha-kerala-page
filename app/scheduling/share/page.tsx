"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isStaff } from "@/lib/scheduling";
import { formatUpcomingWhatsapp } from "@/lib/upcoming-whatsapp";
import { useMe } from "../MeContext";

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

  if (!isStaff(me)) return <p className="text-sm text-gray-600">Only the scheduling team can manage the shared link.</p>;

  const url = token ? `${window.location.origin}/upcoming/${token}` : "";

  // WhatsApp message for the scheduling team only: built from the same list the public link shows.
  const copyWhatsapp = async () => {
    if (!token) return;
    const { data, error } = await supabase.rpc("upcoming_for_token", { p_token: token });
    if (error) return setError(error.message);
    const rows = (data ?? []) as { centre: string; program: string; start_date: string; end_date: string | null; state: string }[];
    const text = formatUpcomingWhatsapp(
      rows
        .map((r) => ({ location_name: r.centre, program_name: r.program, start_date: r.start_date, end_date: r.end_date, status: r.state }))
        .sort((a, b) => Number(a.status === "cancelled") - Number(b.status === "cancelled") || a.start_date.localeCompare(b.start_date))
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

  return (
    <div className="spg">
      <div className="pghd"><h1>Upcoming list</h1></div>
      <div className="card">
        <h2>Read-only link</h2>
        <div className="sub">
          The list of planned and confirmed programs, with one status for each: Confirmed, Ishanga yet to be assigned, Centre yet to confirm, Hall yet to be finalised, Planned, Cancelled.
          Anyone with this link can see it without signing in. They cannot change anything, and no person&apos;s name or phone number is shown. Search engines are told not to list it.
        </div>
        {error && <div className="err" role="alert">{error}</div>}
        {loading ? <div className="sub">Loading…</div> : token ? (
          <>
            <input id="uu" readOnly value={url} onClick={(e) => e.currentTarget.select()} aria-label="Read-only link" />
            <div className="acts">
              <button onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
              <button className="o" onClick={() => window.open(url, "_blank")}>Open the list</button>
              {!confirmRenew ? <button className="o" onClick={() => setConfirmRenew(true)}>Make a new link</button> : (
                <>
                  <span className="sub">The old link stops working at once, so send the new one to everyone who needs it.</span>
                  <button onClick={renew}>Yes, make a new link</button>
                  <button className="o" onClick={() => setConfirmRenew(false)}>Keep the old one</button>
                </>
              )}
              <button className="o" onClick={copyWhatsapp}>{waCopied ? "Copied" : "Copy as WhatsApp update"}</button>
            </div>
            <div className="sub" style={{ marginTop: 10 }}>
              {counts.total ? `Right now the list has ${counts.total} ${counts.total === 1 ? "program" : "programs"}: ${parts.join(", ")}.` : "Right now the list is empty. It shows programs that have not ended yet: requests that are not archived, and Ishanga plans a centre asks for that have no request."}
            </div>
            {waText && <textarea readOnly value={waText} onFocus={(e) => e.currentTarget.select()} aria-label="WhatsApp update text" style={{ minHeight: 190, fontSize: 13 }} />}
          </>
        ) : <div className="acts"><button onClick={renew}>Create shared link</button></div>}
      </div>
      {token && (
        <div className="card" style={{ marginTop: 12, padding: 0, overflow: "hidden" }}>
          <iframe title="Upcoming programs" src={`${url}?embed=1`} style={{ width: "100%", height: "calc(100vh - 260px)", minHeight: 520, border: 0, display: "block" }} />
        </div>
      )}
    </div>
  );
}
