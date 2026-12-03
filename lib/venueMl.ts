import { supabase } from "@/lib/supabase";

// Asks the server to suggest a Malayalam name and address for a venue that was just created.
// Safe to call for any venue: the server only acts on venues marked as new, and only once.
// Failures are ignored on purpose: people can always type the Malayalam by hand.
export async function suggestForNewVenue(venueId: string | null | undefined): Promise<void> {
  if (!venueId) return;
  try {
    const { data } = await supabase.auth.getSession();
    await fetch("/api/suggest-ml", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
      body: JSON.stringify({ venue_id: venueId }),
    });
  } catch { /* ignore */ }
}

// A Google Translate link with the English text filled in, English to Malayalam.
// People open it in a new tab, then copy the Malayalam back into the box by hand.
export function googleTranslateUrl(text: string): string {
  return `https://translate.google.com/?sl=en&tl=ml&op=translate&text=${encodeURIComponent(text)}`;
}
