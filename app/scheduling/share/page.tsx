"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isStaff } from "@/lib/scheduling";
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
    <div className="mx-auto max-w-2xl space-y-4 rounded-2xl border border-[#E2DED3] bg-white p-6">
      <h1 className="text-xl font-semibold text-[#1F2A63]">Shared upcoming list</h1>
      <p className="text-sm text-gray-600">
        Anyone with this link can see planned and confirmed programs, read-only: centre, program, dates and status.
        No names or phone numbers are shown, and private-institution programs are left out.
      </p>
      {error && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {loading ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : token ? (
        <>
          <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="w-full rounded-lg border border-gray-300 bg-[#FAF8F3] px-3 py-2 text-sm" />
          <div className="flex flex-wrap gap-2">
            <button onClick={copy} className="rounded-lg bg-[#1F2A63] px-3 py-1.5 text-sm font-medium text-white">{copied ? "Copied" : "Copy link"}</button>
            <a href={url} target="_blank" rel="noreferrer" className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm">Open</a>
            {!confirmRenew ? (
              <button onClick={() => setConfirmRenew(true)} className="rounded-lg border border-rose-300 px-3 py-1.5 text-sm text-rose-700">Make a new link</button>
            ) : (
              <span className="flex items-center gap-2 text-sm">
                The old link will stop working.
                <button onClick={renew} className="rounded-lg bg-rose-600 px-3 py-1.5 text-white">Yes, make a new link</button>
                <button onClick={() => setConfirmRenew(false)} className="underline">Keep the old one</button>
              </span>
            )}
          </div>
        </>
      ) : (
        <button onClick={renew} className="rounded-lg bg-[#1F2A63] px-3 py-1.5 text-sm font-medium text-white">Create shared link</button>
      )}
    </div>
  );
}
