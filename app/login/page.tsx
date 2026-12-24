"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { AuthShell, usePageReady } from "../AuthShell";

export default function LoginPage() {
  const router = useRouter();
  const ready = usePageReady();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [info, setInfo] = useState<string | null>(null);

  const handleForgot = async () => {
    setError(null);
    setInfo(null);
    if (!email) {
      setError("Type your email above first, then choose Forgot password.");
      return;
    }
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (resetError) setError(resetError.message);
    else setInfo("If that email has a login, a link to set a new password is on its way.");
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setLoading(true);

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError) {
      setError(signInError.message);
      setLoading(false);
      return;
    }

    setLoading(false);

    // One place for everyone: /scheduling opens the page for the person's role, or says they have no access yet.
    router.push("/scheduling");
  };

  return (
    <AuthShell title="Sign in" sub="For the scheduling team, centre coordinators and volunteers.">
      <form className="card" onSubmit={handleSubmit}>
        <div className="f" style={{ gridTemplateColumns: "1fr" }}>
          <div><label htmlFor="li_e">Email</label><input id="li_e" type="email" name="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required /></div>
          <div><label htmlFor="li_p">Password</label><input id="li_p" type="password" name="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></div>
        </div>
        {error ? <div className="sub autherr" role="alert">{error}</div> : null}
        {info ? <div className="sub" role="status">{info}</div> : null}
        <div className="acts">
          <button type="submit" disabled={loading || !ready}>{loading ? "Signing in…" : "Sign in"}</button>
          <button type="button" className="o" onClick={handleForgot}>Forgot password?</button>
        </div>
      </form>
    </AuthShell>
  );
}
