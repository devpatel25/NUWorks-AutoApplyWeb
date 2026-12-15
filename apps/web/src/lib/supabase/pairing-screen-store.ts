// FR-ONB-3 the pairing screen through Supabase as the signed-in student. RLS
// limits devices to the student's own rows, the column grant limits updates to
// revoked_at, and a trigger makes revoking one-way with a server-set time. New
// codes come from POST /api/pairing-codes, which checks the access token.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PairingCodeResponse } from "@/lib/pairing";
import type { NewCode, PairingScreenStore } from "@/lib/pairing-screen-store";
import { supabaseSettings } from "@/lib/sign-in";

// Never token_hash: the screen has no use for it.
const DEVICE_COLUMNS = "id, name, created_at, last_seen_at, revoked_at";

export function pairingScreenStore(
  client: SupabaseClient,
  fetcher: typeof fetch = (...args) => fetch(...args),
): PairingScreenStore {
  async function accessToken(): Promise<string | null> {
    const { data } = await client.auth.getSession();
    return data.session?.access_token ?? null;
  }

  return {
    async devices() {
      if ((await accessToken()) === null) return { kind: "signed-out" };
      const { data, error } = await client
        .from("devices")
        .select(DEVICE_COLUMNS);
      if (error || !Array.isArray(data)) return { kind: "error" };
      return { kind: "ok", devices: data };
    },

    async newCode(): Promise<NewCode> {
      const token = await accessToken();
      if (token === null) return { kind: "signed-out" };
      try {
        const res = await fetcher("/api/pairing-codes", {
          method: "POST",
          headers: { authorization: `Bearer ${token}` },
        });
        if (res.status === 401) return { kind: "signed-out" };
        if (res.status === 429) return { kind: "rate-limited" };
        if (!res.ok) return { kind: "error" };
        const parsed = PairingCodeResponse.safeParse(await res.json());
        if (!parsed.success) return { kind: "error" };
        return {
          kind: "ok",
          code: parsed.data.code,
          expiresAt: parsed.data.expires_at,
        };
      } catch {
        return { kind: "error" };
      }
    },

    async revoke(deviceId) {
      if ((await accessToken()) === null) return "error";
      // The trigger replaces this time with the server's own.
      const { data, error } = await client
        .from("devices")
        .update({ revoked_at: new Date().toISOString() })
        .eq("id", deviceId)
        .is("revoked_at", null)
        .select("id");
      // No row: it was already revoked, which is what the student wanted.
      return error || !Array.isArray(data) ? "error" : "ok";
    },
  };
}

/** The browser's store, or null when Supabase isn't configured. */
export function browserPairingScreenStore(): PairingScreenStore | null {
  // Written out in full so Next.js inlines them into the browser bundle.
  const settings = supabaseSettings({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!settings) return null;
  // Made on first use; in the browser @supabase/ssr returns one shared client.
  let store: PairingScreenStore | undefined;
  const get = () =>
    (store ??= pairingScreenStore(
      createBrowserClient(settings.url, settings.anonKey),
    ));
  return {
    devices: () => get().devices(),
    newCode: () => get().newCode(),
    revoke: (id) => get().revoke(id),
  };
}
