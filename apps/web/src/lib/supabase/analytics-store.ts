// FR-ANL-4 the analytics read through Supabase as the signed-in student. RLS
// (#25) limits it to the student's own rows. Read only.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseMinutes } from "@/lib/analytics";
import type { AnalyticsStore, MinutesStore } from "@/lib/analytics-store";
import { supabaseSettings } from "@/lib/sign-in";

// Only what the metrics (FR-ANL-4) and the breakdown (FR-ANL-5) need; the job
// comes embedded (composite FK).
const ANALYTICS_COLUMNS =
  "status, submitted_at, outcome, jobs(first_seen_at, employer, title)";
const MINUTES_KEY = "nuworks.analytics.minutes";

export function analyticsStore(client: SupabaseClient): AnalyticsStore {
  return {
    async load() {
      const { data: auth } = await client.auth.getSession();
      if (auth.session === null) return { kind: "signed-out" };
      const apps = await client
        .from("applications")
        .select(ANALYTICS_COLUMNS)
        .eq("status", "submitted");
      if (apps.error || !Array.isArray(apps.data)) return { kind: "error" };
      return { kind: "ok", rows: apps.data };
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
      try {
        return parseMinutes(storage?.getItem(MINUTES_KEY) ?? "");
      } catch {
        return null;
      }
    },
    save(minutes) {
      try {
        storage?.setItem(MINUTES_KEY, String(minutes));
      } catch {
        // Private mode or blocked storage: the estimate just isn't remembered.
      }
    },
  };
}
