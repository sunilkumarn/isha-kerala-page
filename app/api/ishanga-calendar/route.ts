import { NextResponse } from "next/server";
import { readTab, sheetClientEmail } from "@/lib/googleSheets";
import { SHEET_ERROR, caller, canMap, canRead } from "@/lib/ishangaServer";
import { colLetters, colNumber, detectHeaderRows, distinctPlaces, fingerprint, readColumns, sheetIdFrom, type Layout } from "@/lib/ishangaSheet";

// The Ishanga calendar sheet: what the settings screen needs. Nothing here writes to the database.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The address to share the sheet with (not secret). */
export async function GET(req: Request) {
  const c = await caller(req);
  if (!c || !canRead(c)) return NextResponse.json({ error: "You are not allowed to see this." }, { status: 403 });
  return NextResponse.json({ client_email: sheetClientEmail() });
}

/** "Read columns": reads the configured tab once and returns the column pairs with their headings, the distinct places,
 *  and the fingerprint the admin confirms against. Admins only. Saves nothing: the admin confirms on the page. */
export async function POST(req: Request) {
  const c = await caller(req);
  if (!c || !canMap(c)) return NextResponse.json({ error: "Only an admin can read the columns." }, { status: 403 });
  let b: { sheet?: string; tab_name?: string; names_row?: number | null; subheader_row?: number | null; first_data_row?: number; date_col?: string };
  try { b = await req.json(); } catch { return NextResponse.json({ error: "Bad request." }, { status: 400 }); }
  const sheet_id = sheetIdFrom(String(b.sheet ?? ""));
  const tab_name = String(b.tab_name ?? "").trim();
  const date_col = String(b.date_col ?? "A").trim().toUpperCase() || "A";
  const first_data_row = Math.max(1, Math.floor(Number(b.first_data_row) || 8));
  if (!sheet_id) return NextResponse.json({ error: "Paste the sheet's link." }, { status: 400 });
  if (!tab_name) return NextResponse.json({ error: "Enter the tab name." }, { status: 400 });
  if (!colNumber(date_col)) return NextResponse.json({ error: "The date column should be a letter such as A." }, { status: 400 });

  let g;
  try { g = await readTab(sheet_id, tab_name); }
  catch { return NextResponse.json({ error: SHEET_ERROR(sheetClientEmail()) }, { status: 502 }); }

  let names_row = Number(b.names_row) || null, subheader_row = Number(b.subheader_row) || null, detected = false;
  if (!names_row || !subheader_row) {
    const d = detectHeaderRows(g);
    if (!d) return NextResponse.json({ error: "No row with Program and Place labels was found near the top of the tab. Enter the names row and the Program/Place row." }, { status: 422 });
    names_row = d.names_row; subheader_row = d.subheader_row; detected = true;
  }
  const layout: Layout = { tab_name, names_row, subheader_row, first_data_row, date_col };
  const cols = readColumns(g, names_row, subheader_row);
  if (!cols.length) return NextResponse.json({ error: `Row ${subheader_row} has no Program / Place column pairs.` }, { status: 422 });
  return NextResponse.json({
    sheet_id, layout, detected,
    columns: cols.map((x) => ({ ...x, letters: `${colLetters(x.first_col)}–${colLetters(x.first_col + 1)}` })),
    places: distinctPlaces(g, layout, cols),
    fingerprint: fingerprint(layout, cols),
  });
}
