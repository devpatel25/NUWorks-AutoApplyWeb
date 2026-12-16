// FR-ONB-4 the filters in search_configs, read and saved as the signed-in
// student. RLS (#25) limits both to the student's own row.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FiltersStore } from "@/lib/filters-store";
import { supabaseSettings } from "@/lib/sign-in";

const FILTER_COLUMNS =
  "posted_within_days, exclude_keywords, exclude_companies, check_interval_min, quiet_hours, coop_cycle";

export function filtersStore(client: SupabaseClient): FiltersStore {
  async function userId(): Promise<string | null> {
    const { data } = await client.auth.getSession();
    return data.session?.user.id ?? null;
  }

  return {
    async load() {
      const id = await userId();
      if (!id) return { kind: "signed-out" };
      const { data, error } = await client
        .from("search_configs")
        .select(FILTER_COLUMNS)
        .eq("user_id", id)
        .maybeSingle();
      if (error) return { kind: "error" };
      return { kind: "ok", row: data ?? null };
    },

    // One row per student (user_id is the key): insert on the first save,
    // update after. RLS checks user_id is the signed-in student.
    async save(row) {
      const id = await userId();
      if (!id) return "signed-out";
      const { data, error } = await client
        .from("search_configs")
        .upsert({ user_id: id, ...row }, { onConflict: "user_id" })
        .select("user_id");
      return !error && Array.isArray(data) && data.length === 1
        ? "ok"
        : "error";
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
