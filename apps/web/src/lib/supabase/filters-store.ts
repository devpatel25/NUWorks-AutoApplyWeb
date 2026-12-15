// FR-ONB-4 the filters in search_configs, read and saved as the signed-in
// student. RLS (#25) limits both to the student's own row.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FiltersStore } from "@/lib/filters-store";
import { supabaseSettings } from "@/lib/sign-in";

export function filtersStore(client: SupabaseClient): FiltersStore {
  return {
    async load() {
      void client;
      return { kind: "error" };
    },
    async save(row) {
      void row;
      return "error";
    },
  };
}

/** The browser's store, or null when Supabase isn't configured. */
export function browserFiltersStore(): FiltersStore | null {
  // Written out in full so Next.js inlines them into the browser bundle.
  const settings = supabaseSettings({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!settings) return null;
  let store: FiltersStore | undefined;
  const get = () =>
    (store ??= filtersStore(
      createBrowserClient(settings.url, settings.anonKey),
    ));
  return { load: () => get().load(), save: (row) => get().save(row) };
}
