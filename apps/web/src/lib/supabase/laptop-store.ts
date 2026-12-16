// FR-AGT-6 red-phase stub: every call fails.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { LaptopStore } from "@/lib/laptop-store";

export function laptopStore(client: SupabaseClient): LaptopStore {
  void client;
  return { load: async () => ({ kind: "error" }) };
}

export function browserLaptopStore(): LaptopStore | null {
  return null;
}
