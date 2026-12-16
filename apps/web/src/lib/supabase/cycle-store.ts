// FR-ONB-6 the saved co-op cycle (search_configs.coop_cycle) as the signed-in
// student. RLS limits the read to their own row.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CycleStore } from "@/lib/cycle-store";
import { supabaseSettings } from "@/lib/sign-in";

export function cycleStore(client: SupabaseClient): CycleStore {
  return {
    async load() {
      const { data: auth } = await client.auth.getSession();
      const id = auth.session?.user.id;
      if (!id) return { kind: "signed-out" };
      const { data, error } = await client
        .from("search_configs")
        .select("coop_cycle")
        .eq("user_id", id)
        .maybeSingle();
      if (error) return { kind: "error" };
      return { kind: "ok", coopCycle: data?.coop_cycle ?? null };
    },
  };
}

/** The browser's store, or null when Supabase isn't configured. */
export function browserCycleStore(): CycleStore | null {
  // Written out in full so Next.js inlines them into the browser bundle.
  const settings = supabaseSettings({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!settings) return null;
  let store: CycleStore | undefined;
  const get = () =>
    (store ??= cycleStore(createBrowserClient(settings.url, settings.anonKey)));
  return { load: () => get().load() };
}
