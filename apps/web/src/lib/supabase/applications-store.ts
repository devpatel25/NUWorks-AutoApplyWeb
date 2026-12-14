// FR-ANL-1 the applications list through Supabase. Red-test stub.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ApplicationsStore } from "@/lib/applications-store";

export function applicationsStore(client: SupabaseClient): ApplicationsStore {
  void client;
  return { load: async () => ({ kind: "error" }) };
}

export function browserApplicationsStore(): ApplicationsStore | null {
  return { load: async () => ({ kind: "error" }) };
}
