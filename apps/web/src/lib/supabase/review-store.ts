// FR-APR-3 the review screen through Supabase. Red-test stub.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReviewStore } from "@/lib/review-store";

export function reviewStore(client: SupabaseClient): ReviewStore {
  void client;
  return {
    load: async () => ({ kind: "error" }),
    approve: async () => "error",
    skip: async () => "error",
  };
}

export function browserReviewStore(): ReviewStore | null {
  return reviewStore({} as SupabaseClient);
}
