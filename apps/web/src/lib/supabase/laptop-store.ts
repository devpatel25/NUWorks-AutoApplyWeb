// FR-AGT-6 the laptop's status data as the signed-in student: their devices,
// the newest heartbeat from an active one, and their check interval. RLS
// limits every read to the student's own rows.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LaptopStore } from "@/lib/laptop-store";
import { supabaseSettings } from "@/lib/sign-in";

export function laptopStore(client: SupabaseClient): LaptopStore {
  return {
    async load() {
      const { data: auth } = await client.auth.getSession();
      const id = auth.session?.user.id;
      if (!id) return { kind: "signed-out" };

      const devices = await client
        .from("devices")
        .select("id, revoked_at")
        .eq("user_id", id);
      if (devices.error || !Array.isArray(devices.data)) {
        return { kind: "error" };
      }
      const rows: unknown[] = devices.data;
      // A revoked laptop's old heartbeats don't count.
      const activeIds = devices.data
        .filter((d) => d.revoked_at === null && typeof d.id === "string")
        .map((d) => d.id as string);

      let heartbeat: unknown = null;
      if (activeIds.length > 0) {
        const beats = await client
          .from("agent_events")
          .select("device_id, detail, created_at")
          .eq("user_id", id)
          .eq("type", "heartbeat")
          .in("device_id", activeIds)
          .order("created_at", { ascending: false })
          .limit(1);
        if (beats.error || !Array.isArray(beats.data)) return { kind: "error" };
        heartbeat = beats.data[0] ?? null;
      }

      const config = await client
        .from("search_configs")
        .select("check_interval_min")
        .eq("user_id", id)
        .maybeSingle();
      if (config.error) return { kind: "error" };

      return {
        kind: "ok",
        devices: rows,
        heartbeat,
        checkIntervalMin: config.data?.check_interval_min ?? null,
      };
    },
  };
}

/** The browser's store, or null when Supabase isn't configured. */
export function browserLaptopStore(): LaptopStore | null {
  // Written out in full so Next.js inlines them into the browser bundle.
  const settings = supabaseSettings({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!settings) return null;
  let store: LaptopStore | undefined;
  const get = () =>
    (store ??= laptopStore(
      createBrowserClient(settings.url, settings.anonKey),
    ));
  return { load: () => get().load() };
}
