"use client";

import type { CSSProperties, ReactNode } from "react";
import { Ic } from "./Icons";

/** A quiet text-style button, for the "keep it as it is" side of a choice. */
export const LINK_BTN: CSSProperties = { border: 0, background: "transparent", color: "var(--mut)", minHeight: 0, padding: "0 6px" };

/** One thing that can still change after a program is confirmed: an icon and name, what it is now, and a small outlined button that opens its form right here. */
export default function ChangeRow({ icon, label, value, action, open, onOpen, onClose, children }: { icon: string; label: string; value: string; action: string; open: boolean; onOpen: () => void; onClose?: () => void; children?: ReactNode }) {
  return (
    <div data-chg={label} className={open ? "chr open msheet" : "chr"} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "10px 12px", marginBottom: 8, background: "var(--card)" }}>
      {open && (
        <div className="mshh">
          <div className="mshs"><b>{action} {label.toLowerCase()}</b><span>Now: {value}</span></div>
          {onClose && <button type="button" className="mshx" aria-label="Close" onClick={onClose}>✕</button>}
        </div>
      )}
      <div className="chrh" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span className="chrl" style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 600, fontSize: 13, minWidth: 140 }}><Ic n={icon} />{label}</span>
        <span className="sub chrv" style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{value}</span>
        {!open && <button type="button" className="o sm chra" onClick={onOpen}>{action}</button>}
      </div>
      {open && <div className="mshb" style={{ marginTop: 10, background: "var(--chip)", borderRadius: 10, padding: "10px 12px" }}>{children}</div>}
    </div>
  );
}
