"use client";

import "./scheduling/sheets.css";
import "./scheduling/scheduling.css";
import { Hanken_Grotesk } from "next/font/google";
import { useSyncExternalStore } from "react";
import { Logo } from "./scheduling/Logo";

const hanken = Hanken_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-hanken", display: "swap" });

/** The sign-in pages (Sign in, Set a new password) in the scheduling app's look: its bar, card, fields and buttons. */
export function AuthShell({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className={`sch ${hanken.variable}`}>
      <header className="bar"><div className="inr"><div className="brand"><Logo /><span>Kerala Programs</span></div></div></header>
      <main className="w">
        <div className="spg auth">
          <div className="pghd"><h1>{title}</h1>{sub ? <div className="sub">{sub}</div> : null}</div>
          {children}
        </div>
      </main>
    </div>
  );
}

const never = () => () => {};
/** False until the page's own code is running. A form sent before that would go out the browser's way, with the password in the address,
 *  so its button stays disabled until then. */
export const usePageReady = () => useSyncExternalStore(never, () => true, () => false);
