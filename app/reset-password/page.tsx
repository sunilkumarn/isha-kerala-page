"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

/** Landing page for the "Forgot password" email link: sets a new password for the person who opened it. */
export default function ResetPasswordPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [waited, setWaited] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || (event === "SIGNED_IN" && session)) setReady(true);
    });
    supabase.auth.getSession().then(({ data }) => { if (data.session) setReady(true); });
    const t = setTimeout(() => setWaited(true), 4000);
    return () => { sub.subscription.unsubscribe(); clearTimeout(t); };
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (pw.length < 8) return setError("The new password needs at least 8 characters.");
    if (pw !== pw2) return setError("The two passwords don't match.");
    setBusy(true);
    const { error: err } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (err) return setError(err.message);
    setDone(true);
    await supabase.auth.signOut();
    setTimeout(() => router.push("/login"), 1800);
  }

  const input = "rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-[#1F2A63] focus:outline-none";
  return (
    <main className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-md flex-col justify-center px-6 py-16">
      <h1 className="mb-6 text-2xl font-semibold text-[#1F2A63]">Set a new password</h1>
      {done ? (
        <p className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-700 shadow-sm">Password changed. Taking you to sign in…</p>
      ) : !ready ? (
        <p className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-700 shadow-sm">
          {waited ? "This link has expired or was already used. Go back to sign in and choose Forgot password to get a new one." : "Checking your link…"}
        </p>
      ) : (
        <form onSubmit={save} className="flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
          <label className="flex flex-col gap-2 text-sm font-medium text-gray-700">
            New password
            <input type="password" autoComplete="new-password" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} required className={input} />
          </label>
          <label className="flex flex-col gap-2 text-sm font-medium text-gray-700">
            Confirm new password
            <input type="password" autoComplete="new-password" minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} required className={input} />
          </label>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <button type="submit" disabled={busy} className="rounded-full bg-[#1F2A63] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#161e47] disabled:opacity-60">
            {busy ? "Saving..." : "Change password"}
          </button>
        </form>
      )}
    </main>
  );
}
