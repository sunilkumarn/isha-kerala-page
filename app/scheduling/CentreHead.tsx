"use client";

/** A centre's heading in a list grouped under "All my centres": a round initial badge, the name and a quiet count ("8 requests"). */
export function CentreHead({ name, n, unit }: { name: string; n?: number; unit: string }) {
  return (
    <div className="ccgh" role="heading" aria-level={2}>
      <span className="ccgb" aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span>
      <b>{name}</b>
      {typeof n === "number" ? <span className="ccgn">{n} {n === 1 ? unit : `${unit}s`}</span> : null}
    </div>
  );
}
