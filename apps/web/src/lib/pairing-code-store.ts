// FR-ONB-3 server-only pairing code store and session check. pairing_codes has
// no grants for students or the agent, so writes use the service role key
// (CLAUDE.md: server code only, pairing). Never import from client code, and
// never log arguments: they hold code hashes and access tokens.
import { rest } from "./device-store";
import type { CodeStore, UserLookup } from "./pairing-code-route";

export const codeStore: CodeStore = {
  async replaceCode(row, nowIso) {
    // One live code per student: asking again burns any older unused one.
    await rest(
      `pairing_codes?user_id=eq.${encodeURIComponent(row.user_id)}&used_at=is.null`,
      {
        method: "PATCH",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify({ used_at: nowIso }),
      },
    );
    await rest("pairing_codes", {
      method: "POST",
      headers: { prefer: "return=minimal" },
      body: JSON.stringify(row),
    });
  },
};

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
