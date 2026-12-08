// A small browser cache for lists that rarely change (program setup, fees, centres, people, plan labels, institutions).
// - Kept in the tab's memory and in session storage, so it survives a page reload but not closing the tab.
//   Nothing is shared between tabs, people or devices, and nothing is stored on the server.
// - Expires by itself after a few minutes, so a change made by someone else (or in the database) shows up soon.
// - The settings pages call invalidate() right after they save, so the person who made the change sees it at once.
// - Cleared whenever the signed-in person changes or signs out, so one person's lists are never shown to another.
// - Only a successful read is kept; an error is never cached.
import { supabase } from "@/lib/supabase";

type Entry = { at: number; value: unknown };

const PREFIX = "rc:";
const USER_KEY = "rc-user";
const store = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();
const TTL_MS = 5 * 60 * 1000;
let watching = false;
let generation = 0;   // bumped by every invalidate(), so a read that started before a save cannot store its old result afterwards

function disk(): Storage | null {
  try { return typeof window !== "undefined" ? window.sessionStorage : null; } catch { return null; }
}

function clearDisk(prefixes: string[]) {
  const s = disk();
  if (!s) return;
  try {
    for (const k of Object.keys(s)) {
      if (!k.startsWith(PREFIX)) continue;
      const name = k.slice(PREFIX.length);
      if (!prefixes.length || prefixes.some((p) => name.startsWith(p))) s.removeItem(k);
    }
  } catch { /* storage unavailable: the memory copy is enough */ }
}

/** Forget every cached list whose key starts with one of these prefixes (no argument forgets everything). */
export function invalidate(...prefixes: string[]) {
  generation++;
  for (const k of Array.from(store.keys())) {
    if (!prefixes.length || prefixes.some((p) => k.startsWith(p))) store.delete(k);
  }
  for (const k of Array.from(inflight.keys())) {
    if (!prefixes.length || prefixes.some((p) => k.startsWith(p))) inflight.delete(k);
  }
  clearDisk(prefixes);
}

// A different person signing in, or signing out, empties the cache.
function watchUser() {
  if (watching || typeof window === "undefined") return;
  watching = true;
  try {
    supabase.auth.onAuthStateChange((event, session) => {
      const s = disk();
      const uid = session?.user?.id ?? "";
      let known = "";
      try { known = s?.getItem(USER_KEY) ?? ""; } catch { /* ignore */ }
      if (event === "SIGNED_OUT" || (known && known !== uid)) invalidate();
      try { if (uid) s?.setItem(USER_KEY, uid); else s?.removeItem(USER_KEY); } catch { /* ignore */ }
    });
  } catch { /* without the watcher the cache still expires on its own */ }
}

function fromDisk(key: string, ttlMs: number): Entry | null {
  const s = disk();
  if (!s) return null;
  try {
    const raw = s.getItem(PREFIX + key);
    if (!raw) return null;
    const e = JSON.parse(raw) as Entry;
    return e && typeof e.at === "number" && Date.now() - e.at < ttlMs ? e : null;
  } catch { return null; }
}

function toDisk(key: string, e: Entry) {
  try { disk()?.setItem(PREFIX + key, JSON.stringify(e)); } catch { /* full or blocked: memory only */ }
}

export async function cached<T>(key: string, load: () => Promise<T>, ttlMs: number = TTL_MS): Promise<T> {
  watchUser();
  const hit = store.get(key) ?? fromDisk(key, ttlMs);
  if (hit && Date.now() - hit.at < ttlMs) { store.set(key, hit); return hit.value as T; }
  const running = inflight.get(key);
  if (running) return running as Promise<T>;   // two callers at once share one request
  const started = generation;
  const p = load()
    .then((value) => { if (started === generation) { const e = { at: Date.now(), value }; store.set(key, e); toDisk(key, e); } return value; })
    .finally(() => { inflight.delete(key); });
  inflight.set(key, p);
  return p;
}
