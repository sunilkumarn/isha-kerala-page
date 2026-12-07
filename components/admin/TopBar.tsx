"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { supabase } from "@/lib/supabase";

// Same bar as the scheduling pages: dark band, gold underline, one row of tabs.
const ITEMS: [string, string][] = [
  ["/admin/sessions", "Sessions"],
  ["/admin/programs", "Programs"],
  ["/admin/cities", "Cities"],
  ["/admin/venues", "Venues"],
  ["/admin/contacts", "Contacts"],
  ["/admin/volunteering", "Volunteering interest"],
];

export default function TopBar() {
  const pathname = usePathname();
  const router = useRouter();
  const [out, setOut] = useState(false);

  const logout = async () => {
    if (out) return;
    setOut(true);
    try {
      await supabase.auth.signOut();
    } catch {
      // Best effort; still leave.
    }
    setOut(false);
    router.push("/login");
  };

  return (
    <header className="sticky top-0 z-10 border-b border-white/10 bg-[color:var(--bar)] text-[color:var(--bar-ink)]">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5">
        <span className="text-base font-bold tracking-wide">Isha Kerala Admin</span>
        <button
          type="button"
          onClick={logout}
          disabled={out}
          className="rounded-[10px] border border-white/30 px-3 py-1.5 text-sm font-semibold hover:bg-white/10 disabled:opacity-60"
        >
          {out ? "Logging out..." : "Logout"}
        </button>
      </div>
      <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2" aria-label="Admin sections">
        {ITEMS.map(([href, label]) => {
          const on = pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={`whitespace-nowrap rounded-[10px] px-3.5 py-2 text-sm font-semibold transition-colors ${
                on ? "bg-white/15 text-white shadow-[inset_0_-2px_0_#fff]" : "text-white/70 hover:bg-white/10 hover:text-white"
              }`}
            >
              {label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
