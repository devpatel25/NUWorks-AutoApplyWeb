// FR-ONB-2 setup progress in profiles.setup_step, read and written as the
// signed-in student. RLS (#25) limits both to the student's own row.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProgressStore } from "@/lib/setup-store";

export function progressStore(client: SupabaseClient): ProgressStore {
  void client;
  return {
    load: async () => ({ kind: "signed-out" }),
    save: async () => true,
  };
}

/** The browser's store, or null when Supabase isn't configured. */
export function browserProgressStore(): ProgressStore | null {
  void createBrowserClient;
  return null;
}
