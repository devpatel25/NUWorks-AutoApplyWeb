// FR-ONB-2 setup progress in profiles.setup_step, read and written as the
// signed-in student. RLS (#25) limits both to the student's own row, and
// setup_step is one of the columns students may update.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseProgress } from "@/lib/setup";
import type { ProgressStore } from "@/lib/setup-store";
import { supabaseSettings } from "@/lib/sign-in";

export function progressStore(client: SupabaseClient): ProgressStore {
  // The session is read locally; Postgres checks the token on every query anyway.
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
        .select("setup_step")
        .eq("user_id", id)
        .maybeSingle();
      if (error) return { kind: "error" };
      const raw: unknown = data?.setup_step;
      return {
        kind: "ok",
        progress: parseProgress(typeof raw === "string" ? raw : null),
      };
    },

    async save(progress) {
      const id = await userId();
      if (!id) return false;
      const { data, error } = await client
        .from("profiles")
        .update({ setup_step: progress })
        .eq("user_id", id)
        .select("setup_step");
      return !error && Array.isArray(data) && data.length === 1;
    },
  };
}

/** The browser's store, or null when Supabase isn't configured. */
export function browserProgressStore(): ProgressStore | null {
  // Written out in full so Next.js inlines them into the browser bundle.
  const settings = supabaseSettings({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!settings) return null;
  // Made on first use; in the browser @supabase/ssr returns one shared client,
  // the same one sign-in used, so the session from sign-in is here.
  let store: ProgressStore | undefined;
  const get = () =>
    (store ??= progressStore(
      createBrowserClient(settings.url, settings.anonKey),
    ));
  return {
    load: () => get().load(),
    save: (progress) => get().save(progress),
  };
}
