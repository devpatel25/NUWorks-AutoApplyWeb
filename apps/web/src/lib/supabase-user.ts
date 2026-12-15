// Server only: asks Supabase Auth whose access token this is. Used by the web
// routes that act for the signed-in student (pairing codes, profile). Uses the
// public anon key only; never log the token.
import type { UserLookup } from "./pairing-code-route";

/** Supabase Auth checks the access token and says whose it is. */
export const lookupUser: UserLookup = async (accessToken) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  const res = await fetch(`${url}/auth/v1/user`, {
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
    headers: { apikey: anonKey, authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  try {
    const body: unknown = await res.json();
    return typeof body === "object" &&
      body !== null &&
      "id" in body &&
      typeof body.id === "string"
      ? body.id
      : null;
  } catch {
    return null;
  }
};
