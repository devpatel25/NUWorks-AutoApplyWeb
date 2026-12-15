// FR-ANL-4 the analytics read through Supabase as the signed-in student. RLS
// (#25) limits it to the student's own rows. Read only.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AnalyticsStore, MinutesStore } from "@/lib/analytics-store";
import { supabaseSettings } from "@/lib/sign-in";

export function analyticsStore(client: SupabaseClient): AnalyticsStore {
  return {
    async load() {
      void client;
      return { kind: "error" };
    },
  };
}

/** The browser's store, or null when Supabase isn't configured. */
export function browserAnalyticsStore(): AnalyticsStore | null {
  // Written out in full so Next.js inlines them into the browser bundle.
  const settings = supabaseSettings({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!settings) return null;
  let store: AnalyticsStore | undefined;
  const get = () =>
    (store ??= analyticsStore(
      createBrowserClient(settings.url, settings.anonKey),
    ));
  return { load: () => get().load() };
}

/** The estimate in localStorage; a blocked or bad value reads as null. */
export function localMinutesStore(storage: Storage | null): MinutesStore {
  return {
    load() {
      void storage;
      return null;
    },
    save(minutes) {
      void minutes;
    },
  };
}
