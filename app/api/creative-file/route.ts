import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { downloadUrl } from "@/lib/messageVersions";

/**
 * GET /api/creative-file?u=<creative link>
 * The creative's file, for Copy image and Share on the Communication page: a browser cannot read a Google Drive file from our page
 * itself, so this fetches it once, when the button is tapped. Only for the communication coordinator and admin, only from Google
 * Drive's own hosts, only images, at most 15 MB. Nothing is stored.
 */
export const dynamic = "force-dynamic";

const HOSTS = /^(drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com|lh\d\.googleusercontent\.com)$/i;
const MAX = 15 * 1024 * 1024;

export async function GET(req: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? "";
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!url || !anon || !token) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const db = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const u = await db.auth.getUser(token);
  if (!u.data.user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const roles = await Promise.all([db.rpc("has_role", { r: "communication" }), db.rpc("has_role", { r: "admin" })]);
  if (!roles.some((x) => x.data === true)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });

  let target: URL;
  try { target = new URL(downloadUrl(new URL(req.url).searchParams.get("u") ?? "")); } catch { return NextResponse.json({ error: "Not a link." }, { status: 400 }); }
  if (target.protocol !== "https:" || !HOSTS.test(target.hostname)) return NextResponse.json({ error: "Only Google Drive creatives can be copied." }, { status: 400 });

  const res = await fetch(target, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0" } }).catch(() => null);
  if (!res || !res.ok) return NextResponse.json({ error: "Could not fetch the creative." }, { status: 502 });
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  // a private file (Drive's sign-in page) or a video is not an image: nothing to copy
  if (!type.startsWith("image/")) return NextResponse.json({ error: "The creative is not an image, or it is not shared publicly." }, { status: 415 });
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX) return NextResponse.json({ error: "The creative is too large to copy." }, { status: 413 });
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX) return NextResponse.json({ error: "The creative is too large to copy." }, { status: 413 });
  return new NextResponse(buf, { headers: { "Content-Type": type, "Cache-Control": "private, no-store" } });
}
