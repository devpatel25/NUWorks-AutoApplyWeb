// FR-ONB-3 server-only device lookup. devices has no grants for students or
// the agent JWT, so this uses the service role key (CLAUDE.md: server code
// only: agent API routes, cron, pairing). Never import from client code.
// ponytail: plain fetch to PostgREST instead of adding @supabase/supabase-js
// for two queries; switch when a route needs more than this.
import type { DeviceRow, DeviceStore } from "./agent-auth";

export const rest = async (path: string, init: RequestInit = {}) => {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("supabase env missing");
  const res = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      ...init.headers,
    },
  });
  // Status only: never echo the URL (holds the token hash) or the body.
  if (!res.ok) throw new Error(`supabase query failed: ${res.status}`);
  return res;
};

export const deviceStore: DeviceStore = {
  async lookup(tokenHash) {
    const res = await rest(
      `devices?select=id,user_id,revoked_at&limit=1&token_hash=eq.${encodeURIComponent(tokenHash)}`,
    );
    const rows = (await res.json()) as DeviceRow[];
    return rows[0] ?? null;
  },
  async touch(deviceId) {
    await rest(`devices?id=eq.${encodeURIComponent(deviceId)}`, {
      method: "PATCH",
      headers: { prefer: "return=minimal" },
      body: JSON.stringify({ last_seen_at: new Date().toISOString() }),
    });
  },
};
