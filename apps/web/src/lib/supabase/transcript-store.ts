// FR-TLR-9 red-phase stub: every call fails.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { TranscriptStore } from "@/lib/transcript-store";

export function transcriptStore(client: SupabaseClient): TranscriptStore {
  void client;
  return {
    load: async () => ({ kind: "error" }),
    save: async () => "error",
  };
}

export function browserTranscriptStore(): TranscriptStore | null {
  return null;
}
