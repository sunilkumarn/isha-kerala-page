"use client";

import { canPlanFor, isAdmin, isStaff } from "@/lib/scheduling";
import { useMe } from "../MeContext";
import SatsangPlan from "../ishangas/SatsangPlan";

export default function SatsangIshangaCalendar() {
  const me = useMe();
  if (!isStaff(me)) return <div className="card"><h2>Not available</h2><div className="sub">The Satsang Ishanga Calendar is for the scheduling volunteers.</div></div>;
  const canPlan = isAdmin(me) || !!me?.roles.includes("scheduling");
  const canSlots = isAdmin(me) || (!!me?.roles.includes("scheduling") && (me?.plans_for ?? []).includes("Satsang"));
  const q = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  return (
    <div className="igpage">
      <div className="igtop">
        <div><h1>Satsang Ishanga Calendar</h1><div className="sub">Mark the centres that have Satsang each Sunday, then choose an ishanga for each. A centre&rsquo;s request picks up the planned ishanga.</div></div>
      </div>
      <SatsangPlan okFor={(t) => canPlan && canPlanFor(me, t)} canPlan={canPlan} canSlots={canSlots} email={me?.email} initialDate={q?.get("date") ?? undefined} initialCentre={q?.get("centre") ?? undefined} />
    </div>
  );
}
