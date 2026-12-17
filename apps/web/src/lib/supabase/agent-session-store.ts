// FR-AGT-2 latest heartbeat (agent_events) and the login request
// (profiles.nuworks_login_requested_at) as the signed-in student. RLS limits
// both to their own rows.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AgentSessionStore } from "@/lib/agent-session-store";
import { supabaseSettings } from "@/lib/sign-in";

export function agentSessionStore(client: SupabaseClient): AgentSessionStore {
  const userId = async () =>
    (await client.auth.getSession()).data.session?.user.id;
  return {
    async load() {
      const id = await userId();
      if (!id) return { kind: "signed-out", latest: null };
      const { data, error } = await client
        .from("agent_events")
        .select("created_at, detail")
        .eq("type", "heartbeat")
        .eq("user_id", id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) return { kind: "error", latest: null };
      if (!data) return { kind: "ok", latest: null };
      const session = (data.detail as { nuworks_session?: unknown } | null)
        ?.nuworks_session;
      return {
        kind: "ok",
        latest: {
          createdAt: String(data.created_at),
          nuworksSession: session === "expired" ? "expired" : "ok",
        },
      };
    },
    async requestLogin() {
      const id = await userId();
      if (!id) return "error";
      const { error } = await client
        .from("profiles")
        .update({ nuworks_login_requested_at: new Date().toISOString() })
        .eq("user_id", id);
      return error ? "error" : "ok";
    },
  };
}

/** The browser's store, or null when Supabase isn't configured. */
export function browserAgentSessionStore(): AgentSessionStore | null {
  // Written out in full so Next.js inlines them into the browser bundle.
  const settings = supabaseSettings({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!settings) return null;
  let store: AgentSessionStore | undefined;
  const get = () =>
    (store ??= agentSessionStore(
      createBrowserClient(settings.url, settings.anonKey),
    ));
  return { load: () => get().load(), requestLogin: () => get().requestLogin() };
}
