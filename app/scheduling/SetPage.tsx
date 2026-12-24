"use client";

import { useRouter } from "next/navigation";
import { Ic } from "./Icons";

/** The page frame used by every Settings page in the sheets app: back link, title, one-line description, then the body. */
/** back: the "Back to home" row, only for a page outside the menu (Change password). A page in the menu has its sub-bar. */
export function SetPage({ title, sub, children, back = false }: { title: string; sub: string; children: React.ReactNode; back?: boolean }) {
  const router = useRouter();
  return (
    <div className="spg">
      {back && <button className="back" onClick={() => router.push("/scheduling")}><Ic n="back" />Back to home</button>}
      <div className="pghd"><h1>{title}</h1><div className="sub">{sub}</div></div>
      {children}
    </div>
  );
}

export function CardH({ title, sub, act }: { title: React.ReactNode; sub?: string; act?: React.ReactNode }) {
  return <div className="cardh">{title ? <h2>{title}</h2> : null}{sub ? <span className="sub">{sub}</span> : null}{act}</div>;
}
