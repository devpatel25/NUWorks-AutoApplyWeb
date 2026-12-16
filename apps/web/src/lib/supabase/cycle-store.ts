// FR-ONB-6 red-phase stub: every call fails.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { CycleStore } from "@/lib/cycle-store";

export function cycleStore(client: SupabaseClient): CycleStore {
  void client;
  return { load: async () => ({ kind: "error" }) };
}

export function browserCycleStore(): CycleStore | null {
  return null;
}
