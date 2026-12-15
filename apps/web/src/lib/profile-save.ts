// FR-TLR-1 server-side profile save, as the student: their access token and the
// public anon key, so RLS and the column grants decide (never the service role
// key). The profiles_touch trigger bumps profile_version when profile_json
// changes. Never log the profile or the token.
import type { SaveProfile } from "./profile-route";

export const saveProfileAsUser: SaveProfile = async (
  accessToken,
  userId,
  profile,
) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) throw new Error("supabase env missing");
  const res = await fetch(
    `${url}/rest/v1/profiles?user_id=eq.${encodeURIComponent(userId)}&select=profile_version`,
    {
      method: "PATCH",
      cache: "no-store",
      headers: {
        apikey: anonKey,
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
        prefer: "return=representation",
      },
      body: JSON.stringify({ profile_json: profile }),
    },
  );
  // Status only: never echo the body.
  if (!res.ok) throw new Error(`profile save failed: ${res.status}`);
  const rows = (await res.json()) as { profile_version?: unknown }[];
  const version = rows[0]?.profile_version;
  return typeof version === "number" ? version : null;
};
