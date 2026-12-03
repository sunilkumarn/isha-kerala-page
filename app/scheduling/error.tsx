"use client";

// If a scheduling page ever fails, show what went wrong instead of a blank screen.
export default function SchedulingError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="card">
      <h2>Something went wrong on this page</h2>
      <div className="sub">{error.message || "Unknown error"}</div>
      <div className="acts"><button onClick={reset}>Try again</button></div>
    </div>
  );
}
