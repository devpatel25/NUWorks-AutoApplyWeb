// FR-TLR-1 the saved profile through Supabase. Red-test stub.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProfileAccount } from "@/lib/profile-account";

export function profileAccount(client: SupabaseClient): ProfileAccount {
  void client;
  return {
    load: async () => ({ kind: "error" }),
    accessToken: async () => null,
  };
}

export function browserProfileAccount(): ProfileAccount | null {
  return profileAccount({} as SupabaseClient);
}
