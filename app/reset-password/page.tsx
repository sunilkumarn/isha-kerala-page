"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { AuthShell } from "../AuthShell";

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

  return (
    <AuthShell title="Set a new password">
      {done ? (
        <div className="card"><div role="status">Password changed. Taking you to sign in…</div></div>
      ) : !ready ? (
        <div className="card"><div role="status">{waited ? "This link has expired or was already used. Go back to sign in and choose Forgot password to get a new one." : "Checking your link…"}</div>
          {waited ? <button type="button" className="o" onClick={() => router.push("/login")}>Go to sign in</button> : null}</div>
      ) : (
        <form className="card" onSubmit={save}>
          <div className="f" style={{ gridTemplateColumns: "1fr" }}>
            <div><label htmlFor="rp_n">New password</label><input id="rp_n" type="password" autoComplete="new-password" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} required /></div>
            <div><label htmlFor="rp_2">Confirm new password</label><input id="rp_2" type="password" autoComplete="new-password" minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} required /></div>
          </div>
          {error ? <div className="sub autherr" role="alert">{error}</div> : null}
          <button type="submit" disabled={busy}>{busy ? "Saving…" : "Change password"}</button>
        </form>
      )}
    </AuthShell>
  );
}
