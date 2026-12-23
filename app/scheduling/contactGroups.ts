"use client";

import { useEffect, useState } from "react";
import { cached } from "@/lib/refcache";
import { supabase } from "@/lib/supabase";
import { contactGroups, type ContactGroupSource } from "@/lib/scheduling";

/** Each program's contact row, from Settings > Program setup (cached; Program setup clears "ps-" caches when it saves). */
export function loadContactSetups(): Promise<ContactGroupSource[]> {
  return cached("ps-contact-groups", async () => {
    const r = await supabase.from("program_setup").select("name, contact_group, sort_order");
    if (r.error) throw new Error(r.error.message);
    return (r.data ?? []) as ContactGroupSource[];
  });
}

/** The contact rows in Program setup's order, or null while loading. */
export function useContactGroups(): string[] | null {
  const [g, setG] = useState<string[] | null>(null);
  useEffect(() => {
    let on = true;
    loadContactSetups().then((s) => { if (on) setG(contactGroups(s)); }, () => { if (on) setG([]); });
    return () => { on = false; };
  }, []);
  return g;
}
