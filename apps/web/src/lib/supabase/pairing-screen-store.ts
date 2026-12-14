// FR-ONB-3 the pairing screen through Supabase. Red-test stub.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PairingScreenStore } from "@/lib/pairing-screen-store";

export function pairingScreenStore(
  client: SupabaseClient,
  fetcher: typeof fetch = fetch,
): PairingScreenStore {
  void client;
  void fetcher;
  return {
    devices: async () => ({ kind: "error" }),
    newCode: async () => ({ kind: "error" }),
    revoke: async () => "error",
  };
}

export function browserPairingScreenStore(): PairingScreenStore | null {
  return pairingScreenStore({} as SupabaseClient);
}
