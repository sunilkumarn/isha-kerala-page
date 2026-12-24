// "Pending / waiting" uses the clock icon everywhere; the hourglass is gone.
// Run with: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { creativeChip, creativeForCentre } from "../lib/scheduling.ts";

test("Creative pending and To make show the clock", () => {
  assert.equal(creativeForCentre({ program_name: "Free Yoga", status: "Web updated", creative_state: null }).icon, "clock");
  assert.equal(creativeForCentre({ program_name: "Free Yoga", status: "Web updated", creative_state: null }).label, "Creative pending");
  assert.equal(creativeChip(null).icon, "clock");
  assert.equal(creativeChip(null).label, "To make");
});

test("no hourglass icon anywhere in the app", () => {
  const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  for (const p of [...walk(join(root, "app")), ...walk(join(root, "lib"))].filter((p) => /\.(tsx?|css)$/.test(p))) {
    assert.doesNotMatch(readFileSync(p, "utf8"), /hourglass/i, p);
  }
});
