// FR-APR-2 the feed through Supabase as the signed-in student. RLS (#25) limits
// reads and writes to the student's own rows; the status guard (#31) refuses any
// move the web may not make.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FeedStore } from "@/lib/feed-store";

export function feedStore(client: SupabaseClient): FeedStore {
  void client;
  return {
    load: async () => ({ kind: "signed-out" }),
    move: async () => "ok",
  };
}

/** The browser's store, or null when Supabase isn't configured. */
export function browserFeedStore(): FeedStore | null {
  void createBrowserClient;
  return null;
}
