"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isHathaOnly, isHathaProgram } from "@/lib/scheduling";
import { useMe } from "./MeContext";
import CustomCreativeForm from "./CustomCreativeForm";
import RequestForm from "./RequestForm";

/** The request page: Program request opens first. The Custom creative tab (banner, standee, leaflet and similar) shows only when some program allows it.
 *  open = the public link, no login. Both forms stay mounted so nothing typed is lost when switching tabs. */
export default function RequestTabs({ open = false }: { open?: boolean }) {
  const [tab, setTab] = useState<"program" | "creative">("program");
  const [customOn, setCustomOn] = useState(false);
  const hathaOnly = isHathaOnly(useMe());

  useEffect(() => {
    (async () => {
      // Before the custom creatives SQL exists these reads fail, and the page is just the program request form, as it always was.
      if (open) {
        const { data, error } = await supabase.rpc("open_form_data");
        const o = (data ?? {}) as { custom_programs?: unknown[] };
        setCustomOn(!error && (o.custom_programs ?? []).length > 0);
      } else {
        const { data, error } = await supabase.from("program_setup").select("name, capabilities").eq("custom_creatives", true);
        setCustomOn(!error && (data ?? []).some((x, _, all) => !hathaOnly || isHathaProgram(x.name, all)));
      }
    })();
  }, [open, hathaOnly]);

  return (
    <>
      {customOn && (
        <div className="tabs" role="tablist" style={{ display: "flex", maxWidth: 760, margin: "0 auto 12px" }}>
          <button role="tab" aria-selected={tab === "program"} className={`tb${tab === "program" ? " on" : ""}`} onClick={() => setTab("program")}>Program request</button>
          <button role="tab" aria-selected={tab === "creative"} className={`tb${tab === "creative" ? " on" : ""}`} onClick={() => setTab("creative")}>Custom creative</button>
        </div>
      )}
      <div hidden={tab !== "program"}><RequestForm open={open} /></div>
      {customOn && <div hidden={tab !== "creative"}><CustomCreativeForm open={open} /></div>}
    </>
  );
}
