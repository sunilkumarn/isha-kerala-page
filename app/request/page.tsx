"use client";

import "../scheduling/sheets.css";
import "../scheduling/scheduling.css";
import { Hanken_Grotesk } from "next/font/google";
import { MeContext } from "../scheduling/MeContext";
import RequestForm from "../scheduling/RequestForm";

const hanken = Hanken_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-hanken", display: "swap" });

/** Public program request form: no sign-in needed. Signed-in volunteers keep using /scheduling/new. */
export default function PublicRequestPage() {
  return (
    <MeContext.Provider value={null}>
      <div className={`sch ${hanken.variable}`}>
        <header className="bar">
          <div className="inr">
            <div className="brand"><span>Kerala Programs</span></div>
          </div>
        </header>
        <div className="w">
          <RequestForm open />
        </div>
      </div>
    </MeContext.Provider>
  );
}
