"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import PrintRequestForm from "../PrintRequestForm";
import RequestForm from "../RequestForm";

export default function NewRequestPage() {
  const [kind, setKind] = useState<"" | "program" | "print">("");
  const [printOn, setPrintOn] = useState<boolean | null>(null);   // does any program allow print creatives

  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      if (q.get("kind") === "print") setKind("print");
    } catch { /* the choice screen is shown */ }
    // Before the print creatives SQL exists this read fails, and the page shows the program form as it always did.
    supabase.from("program_setup").select("name").eq("print_creatives", true).limit(1).then(({ data, error }) => setPrintOn(!error && (data ?? []).length > 0));
  }, []);

  if (printOn === null) return <p className="sub">Loading.</p>;
  if (kind === "print") return <PrintRequestForm onBack={() => setKind("")} />;
  if (!printOn || kind === "program") return <RequestForm />;
  return (
    <div className="sch-form">
      <h1>New request</h1>
      <div className="sub">What would you like to raise?</div>
      <section className="card">
        <div className="sg tiles" role="radiogroup" style={{ marginTop: 8 }}>
          <label><input type="radio" name="kind" checked={false} onChange={() => setKind("program")} /><span>Program request</span></label>
          <label><input type="radio" name="kind" checked={false} onChange={() => setKind("print")} /><span>Creative request</span></label>
        </div>
        <div className="hint" style={{ marginTop: 8 }}>A program request goes to the scheduler. A creative request (banner, standee, leaflet) goes to the creative team only.</div>
      </section>
    </div>
  );
}
