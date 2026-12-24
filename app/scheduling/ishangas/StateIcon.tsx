// The three request states of an Ishanga Calendar chip, drawn the same everywhere they appear (the chips, the Key line, the Filter toggles):
// inline SVG, 16×16 drawing at 15px, in the text colour around it (currentColor), no network request.
//   nq  No request yet                    a thin dashed ring (light: 1.1 stroke, 80% opacity)
//   rr  Request received, not confirmed   a clock (outline circle with hands)
//   cf  Confirmed                         a solid disc with a tick cut out in the surface colour behind it (--chip-bg)

export type ReqState = "nq" | "rr" | "cf";

export const STATE_TITLE: Record<ReqState, string> = { nq: "No request yet", rr: "Request received, not confirmed", cf: "Confirmed" };

/** One state icon. Decorative (aria-hidden): the words sit on the element around it (the chip's title and aria-label, the Key's and the
 *  Filter's text). --chip-bg is the colour the tick is cut out in: the chip's fill on a chip, the card or toggle surface elsewhere. */
export default function StateIcon({ s }: { s: ReqState }) {
  return (
    <svg className={`sti sti-${s}`} viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" focusable="false">
      {s === "nq" ? (
        <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.1" strokeDasharray="1.6 2.1" strokeLinecap="round" opacity="0.8" />
      ) : s === "rr" ? (
        <>
          <circle cx="8" cy="8" r="6.3" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M8 4.6V8l2.2 1.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="M4.8 8.2l2.3 2.3 4.2-4.6" fill="none" style={{ stroke: "var(--chip-bg, #fff)" }} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}

/** The ≠ mark ("the sheet says something else", or "assigned to another Ishanga"): two short lines and a diagonal, 12px, in the text colour
 *  at 80%. Drawn, not a font character, so it lines up with the 15px state icon in any font. Decorative: its button carries the words. */
export function NeqIcon() {
  return (
    <svg className="neqi" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false">
      <path d="M2.5 4.6h7M2.5 7.4h7M7.6 2.2l-3.2 7.6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.8" />
    </svg>
  );
}
