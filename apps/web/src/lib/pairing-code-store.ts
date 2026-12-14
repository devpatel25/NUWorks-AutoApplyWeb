// FR-ONB-3 server-only pairing code store and session check. pairing_codes has
// no grants for students or the agent, so writes use the service role key
// (CLAUDE.md: server code only, pairing). Never import from client code, and
// never log arguments: they hold code hashes and access tokens.
import { rest } from "./device-store";
import type { CodeStore } from "./pairing-code-route";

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

// Kept here too, so existing imports keep working.
export { lookupUser } from "./supabase-user";
