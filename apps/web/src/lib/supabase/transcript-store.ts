// FR-TLR-9 the transcript flag (profiles.transcript_added) as the signed-in
// student. RLS limits both calls to their own row, and the column grant lets
// students change this flag.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { TranscriptStore } from "@/lib/transcript-store";
import { supabaseSettings } from "@/lib/sign-in";

export function transcriptStore(client: SupabaseClient): TranscriptStore {
  async function userId(): Promise<string | null> {
    const { data } = await client.auth.getSession();
    return data.session?.user.id ?? null;
  }

  return {
    async load() {
      const id = await userId();
      if (!id) return { kind: "signed-out" };
      const { data, error } = await client
        .from("profiles")
        .select("transcript_added")
        .eq("user_id", id)
        .maybeSingle();
      if (error) return { kind: "error" };
      const added: unknown = data?.transcript_added;
      return { kind: "ok", added: added === true };
    },

    async save(added) {
      const id = await userId();
      if (!id) return "signed-out";
      const { data, error } = await client
        .from("profiles")
        .update({ transcript_added: added })
        .eq("user_id", id)
        .select("user_id");
      if (error || !Array.isArray(data)) return "error";
      // No profile row to change yet (the profile was never saved).
      return data.length === 1 ? "ok" : "no-profile";
    },
  };
}

/** The browser's store, or null when Supabase isn't configured. */
export function browserTranscriptStore(): TranscriptStore | null {
  // Written out in full so Next.js inlines them into the browser bundle.
  const settings = supabaseSettings({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!settings) return null;
  let store: TranscriptStore | undefined;
  const get = () =>
    (store ??= transcriptStore(
      createBrowserClient(settings.url, settings.anonKey),
    ));
  return { load: () => get().load(), save: (added) => get().save(added) };
}
