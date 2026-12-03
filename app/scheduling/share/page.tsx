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

  return (
    <div className="mx-auto max-w-2xl space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--card)] p-6">
      <h1 className="text-xl font-semibold text-[var(--ac)]">Shared upcoming list</h1>
      <p className="text-sm text-gray-600">
        Anyone with this link can see planned and confirmed programs, read-only: centre, program, dates and status.
        No names or phone numbers are shown, and private-institution programs are left out.
      </p>
      {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : token ? (
        <>
          <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="w-full rounded-lg border border-gray-300 bg-[var(--sel)] px-3 py-2 text-sm" />
          <div className="flex flex-wrap gap-2">
            <button onClick={copy} className="rounded-lg bg-[var(--ac)] px-3 py-1.5 text-sm font-medium text-[var(--on)]">{copied ? "Copied" : "Copy link"}</button>
            <a href={url} target="_blank" rel="noreferrer" className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm">Open</a>
            {!confirmRenew ? (
              <button onClick={() => setConfirmRenew(true)} className="rounded-lg border border-rose-300 px-3 py-1.5 text-sm text-rose-700">Make a new link</button>
            ) : (
              <span className="flex items-center gap-2 text-sm">
                The old link will stop working.
                <button onClick={renew} className="rounded-lg bg-rose-600 px-3 py-1.5 text-[var(--on)]">Yes, make a new link</button>
                <button onClick={() => setConfirmRenew(false)} className="underline">Keep the old one</button>
              </span>
            )}
          </div>
          <div className="border-t border-[var(--line)] pt-4">
            <h2 className="mb-1 text-sm font-semibold text-[var(--ac)]">WhatsApp message</h2>
            <p className="mb-2 text-xs text-gray-500">For the scheduling team to paste into groups. It is not shown on the public link.</p>
            <button onClick={copyWhatsapp} className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium">{waCopied ? "Copied" : "Copy as WhatsApp update"}</button>
            {waText && (
              <textarea readOnly value={waText} onFocus={(e) => e.currentTarget.select()} aria-label="WhatsApp update text" className="mt-3 min-h-48 w-full rounded-lg border border-gray-300 bg-[var(--sel)] p-2 font-mono text-xs" />
            )}
          </div>
        </>
      ) : (
        <button onClick={renew} className="rounded-lg bg-[var(--ac)] px-3 py-1.5 text-sm font-medium text-[var(--on)]">Create shared link</button>
      )}
    </div>
  );
}
