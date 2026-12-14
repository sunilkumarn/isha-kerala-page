"use client";

import "../scheduling/sheets.css";
import "../scheduling/scheduling.css";
import { Hanken_Grotesk } from "next/font/google";
import RequestTabs from "../scheduling/RequestTabs";
import { Logo } from "../scheduling/Logo";

const hanken = Hanken_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-hanken", display: "swap" });

// The same request form the schedulers and centre coordinators use, opened to anyone with the link.
export default function OpenRequestPage() {
  return (
    <div className={`sch ${hanken.variable}`}>
      <header className="bar">
        <div className="inr">
          <div className="brand"><Logo /><span>Kerala Programs</span></div>
        </div>
      </header>
      <div className="w"><RequestTabs open /></div>
    </div>
  );
}
