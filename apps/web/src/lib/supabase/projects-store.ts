// FR-TLR-8 red-phase stub: every call fails.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProjectsStore } from "@/lib/projects-store";

export function projectsStore(client: SupabaseClient): ProjectsStore {
  void client;
  return {
    load: async () => ({ kind: "error" }),
    saveUsername: async () => "error",
    setTicked: async () => "error",
    addManual: async () => "error",
    updateManual: async () => "error",
  };
}

export function browserProjectsStore(): ProjectsStore | null {
  return null;
}
