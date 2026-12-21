import "server-only";

import { createSign } from "crypto";
import type { Grid } from "./ishangaSheet";

/**
 * Reads one range of one tab of a Google Sheet with a service account. Server only.
 * The account comes from GOOGLE_SERVICE_ACCOUNT_JSON (the whole JSON file as one value). The key is never logged or returned;
 * only client_email (not secret) is shown, so the sheet can be shared with it. No library: the sign-in token is signed with Node's crypto.
 */

type Account = { client_email: string; private_key: string };

export class SheetReadError extends Error {}

function account(): Account | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as { client_email?: string; private_key?: string };
    if (!j.client_email || !j.private_key) return null;
    // Pasted into an env variable, the key's line breaks often arrive as the two characters \n.
    return { client_email: j.client_email, private_key: j.private_key.replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

/** The address the sheet must be shared with, or null when the account is not set up. Not secret. */
export const sheetClientEmail = (): string | null => account()?.client_email ?? null;

let cached: { token: string; until: number } | null = null;

async function accessToken(a: Account): Promise<string> {
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const body = `${enc({ alg: "RS256", typ: "JWT" })}.${enc({ iss: a.client_email, scope: "https://www.googleapis.com/auth/spreadsheets.readonly", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })}`;
  let sig: string;
  try { sig = createSign("RSA-SHA256").update(body).sign(a.private_key).toString("base64url"); }
  catch { throw new SheetReadError("The Google account key could not be used."); }
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${body}.${sig}` }),
    cache: "no-store",
  });
  if (!res.ok) throw new SheetReadError(`Google sign-in failed (${res.status}).`);
  const j = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!j.access_token) throw new SheetReadError("Google sign-in failed.");
  cached = { token: j.access_token, until: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return j.access_token;
}

/** One values.get on the given tab only: unformatted values, dates as serial numbers (so they keep their year). */
export async function readTab(sheetId: string, tab: string, cells = "A1:AZ1000"): Promise<Grid> {
  const a = account();
  if (!a) throw new SheetReadError("GOOGLE_SERVICE_ACCOUNT_JSON is not set on the server.");
  const token = await accessToken(a);
  const range = `'${tab.replace(/'/g, "''")}'!${cells}`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(range)}?majorDimension=ROWS&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!res.ok) throw new SheetReadError(`The sheet could not be read (${res.status}).`);
  const j = (await res.json()) as { values?: Grid };
  return j.values ?? [];
}
