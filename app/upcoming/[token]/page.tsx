import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { createSupabaseServerClient } from "@/lib/supabase-server";

import UpcomingList, { type UpcomingItem } from "./UpcomingList";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Upcoming programs in Kerala",
  robots: { index: false, follow: false },
};

type Row = {
  id: string;
  centre: string;
  program: string;
  start_date: string;
  end_date: string | null;
  state: string;
};

export default async function UpcomingPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ embed?: string }>;
}) {
  const { token } = await params;
  const embed = (await searchParams).embed === "1";
  const supabase = await createSupabaseServerClient();

  // The database only answers for a valid, un-revoked share link, and only returns
  // centre, program, dates and status. No names or phone numbers of people.
  const { data, error } = await supabase.rpc("upcoming_for_token", { p_token: token });
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as Row[];
  if (rows.length === 0) {
    // Either the link is wrong/revoked, or nothing is planned. Show an empty list rather than a 404 for valid links.
    const { data: ok } = await supabase.rpc("share_link_valid", { p_token: token });
    if (!ok) notFound();
  }

  const items: UpcomingItem[] = rows.map((r) => ({
    id: r.id,
    location_name: r.centre,
    program_name: r.program,
    start_date: r.start_date,
    end_date: r.end_date,
    status: r.state,
  }));
  return <UpcomingList items={items} embed={embed} />;
}
