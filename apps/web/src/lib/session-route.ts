// FR-ONB-3 POST /api/agent/v1/session handler (wrapped by withDevice).
import { signAgentJwt } from "./agent-jwt";

export const makeSessionHandler =
  ({
    secret = () => process.env.SUPABASE_JWT_SECRET,
    now = Date.now,
  }: { secret?: () => string | undefined; now?: () => number } = {}) =>
  async ({ user_id, device_id }: { user_id: string; device_id: string }) => {
    const s = secret();
    // Throws -> the wrapper's generic 500; the message never reaches a client.
    if (!s) throw new Error("jwt secret missing");
    return Response.json(signAgentJwt({ user_id, device_id }, s, now()));
  };
