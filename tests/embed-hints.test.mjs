// Since SQL 174 (request_ishangas) PostgREST finds two paths between requests and teachers: requests.teacher_id and the many-to-many path
// through request_ishangas. An embed of teachers that does not name its relationship then fails with "more than one relationship was found".
// This test reads the app's code and fails on any such embed: teachers(...) must be teachers!requests_teacher_id_fkey(...) (or another named
// hint), nothing may embed through request_ishangas, and a select from teachers may not embed requests without a hint.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const DIRS = ["app", "lib", "components"];
const files = [];
const walk = (d) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (n === "node_modules" || n.startsWith(".")) continue;
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|tsx|js|mjs)$/.test(n)) files.push(p);
  }
};
DIRS.forEach((d) => { try { walk(join(ROOT, d)); } catch { /* a folder that does not exist */ } });

/** Every unhinted embed in one file's text: [line, text]. Only inside string literals, so code like teachers.find( never counts. */
export function badEmbeds(src) {
  const out = [];
  const strings = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
  for (const m of src.matchAll(strings)) {
    const s = m[0];
    const line = src.slice(0, m.index).split("\n").length;
    // teachers(...) or alias:teachers(...) with no !hint
    if (/(^|[\s,(:"'`])teachers\s*\(/.test(s)) out.push([line, s]);
    // anything embedded through request_ishangas
    if (/(^|[\s,(:"'`])request_ishangas\s*[(!]/.test(s)) out.push([line, s]);
  }
  // a select from teachers that embeds requests without a hint
  for (const m of src.matchAll(/from\(\s*["']teachers["']\s*\)\s*\.select\(\s*(["'`])([^"'`]*)\1/g)) {
    if (/(^|[\s,(:])requests\s*\(/.test(m[2])) out.push([src.slice(0, m.index).split("\n").length, m[2]]);
  }
  return out;
}

test("embed check: it catches the forms that fail and passes the named ones", () => {
  assert.equal(badEmbeds('select("id, teachers(name)")').length, 1);
  assert.equal(badEmbeds('select("id, teacher:teachers(name)")').length, 1);
  assert.equal(badEmbeds('select("id, teachers (name)")').length, 1);
  assert.equal(badEmbeds('select(`id, request_ishangas(teacher_id)`)').length, 1);
  assert.equal(badEmbeds('from("teachers").select("id, requests(id)")').length, 1);
  assert.equal(badEmbeds('select("id, teachers!requests_teacher_id_fkey(name)")').length, 0);
  assert.equal(badEmbeds('select("id, teacher:teachers!teacher_id(name)")').length, 0);
  assert.equal(badEmbeds('const n = teachers.find((t) => t.id === x)?.name; teachers.filter(f)').length, 0);
  assert.equal(badEmbeds('supabase.from("request_ishangas").select("request_id, teacher_id")').length, 0);
});

test("embed check: no select in the app embeds teachers from requests without naming the relationship", () => {
  assert.ok(files.length > 20, `read ${files.length} files`);
  const found = files.flatMap((f) => badEmbeds(readFileSync(f, "utf8")).map(([l, s]) => `${relative(ROOT, f)}:${l} ${s.slice(0, 120)}`));
  assert.deepEqual(found, [], `Name the relationship (teachers!requests_teacher_id_fkey(...)):\n${found.join("\n")}`);
});
