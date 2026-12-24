"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { SetPage } from "../SetPage";
import { useMe } from "../MeContext";

/** Change password for the signed-in person. The current password is checked first by signing in again with it. */
export default function AccountPage() {
  const me = useMe();
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!me) return;
    setErr(null);
    setDone(false);
    if (pw.length < 8) return setErr("The new password needs at least 8 characters.");
    if (pw !== pw2) return setErr("The two new passwords don't match.");
    if (pw === cur) return setErr("Choose a password different from the current one.");
    setBusy(true);
    const { error: e1 } = await supabase.auth.signInWithPassword({ email: me.email, password: cur });
    if (e1) {
      setBusy(false);
      return setErr("The current password is not correct.");
    }
    const { error: e2 } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (e2) return setErr(e2.message);
    setCur("");
    setPw("");
    setPw2("");
    setDone(true);
  }

  if (!me) return null;
  return (
    <SetPage back title="Change password" sub={`Signed in as ${me.full_name ? me.full_name + " · " : ""}${me.email}`}>
      <form className="card" onSubmit={save} style={{ maxWidth: 480 }}>
        <div className="f" style={{ gridTemplateColumns: "1fr" }}>
          <div><label htmlFor="pw_c">Current password</label><input id="pw_c" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} required /></div>
          <div><label htmlFor="pw_n">New password</label><input id="pw_n" type="password" autoComplete="new-password" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} required /></div>
          <div><label htmlFor="pw_2">Confirm new password</label><input id="pw_2" type="password" autoComplete="new-password" minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} required /></div>
        </div>
        {err && <div className="sub" role="alert" style={{ color: "#B3261E", fontWeight: 600 }}>{err}</div>}
        {done && <div className="sub ok" role="status" style={{ padding: "6px 10px", borderRadius: 8, fontWeight: 600 }}>Password changed. Use the new one next time you sign in.</div>}
        <button type="submit" disabled={busy}>{busy ? "Saving…" : "Change password"}</button>
      </form>
    </SetPage>
  );
}
