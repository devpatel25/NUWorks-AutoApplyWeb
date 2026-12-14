// FR-TLR-1 the saved profile through Supabase as the signed-in student. RLS
// limits the read to their own profiles row. Saving goes through
// POST /api/profile, which checks the body first.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Profile } from "@nuworks/contract";
import type { ProfileAccount } from "@/lib/profile-account";
import { supabaseSettings } from "@/lib/sign-in";

export function profileAccount(client: SupabaseClient): ProfileAccount {
  return {
    async load() {
      const { data: auth } = await client.auth.getSession();
      const session = auth.session;
      if (session === null) return { kind: "signed-out" };
      const { data, error } = await client
        .from("profiles")
        .select("profile_json")
        .eq("user_id", session.user.id)
        .maybeSingle();
      if (error) return { kind: "error" };
      // Nothing saved, or something that no longer fits the schema: start fresh.
      const parsed = Profile.safeParse(data?.profile_json);
      return { kind: "ok", profile: parsed.success ? parsed.data : null };
    },

    async accessToken() {
      const { data } = await client.auth.getSession();
      return data.session?.access_token ?? null;
    },
  };
}

/** The browser's account, or null when Supabase isn't configured. */
export function browserProfileAccount(): ProfileAccount | null {
  // Written out in full so Next.js inlines them into the browser bundle.
  const settings = supabaseSettings({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!settings) return null;
  // Made on first use; in the browser @supabase/ssr returns one shared client.
  let account: ProfileAccount | undefined;
  const get = () =>
    (account ??= profileAccount(
      createBrowserClient(settings.url, settings.anonKey),
    ));
  return {
    load: () => get().load(),
    accessToken: () => get().accessToken(),
  };
}
