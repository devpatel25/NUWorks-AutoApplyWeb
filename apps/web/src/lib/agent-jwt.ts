// FR-ONB-3: 15-minute Supabase JWT for the agent (Realtime + Storage), HS256
// with the project JWT secret. Server only. RLS reads the `agent` claim.
// ponytail: hand-rolled HS256 (no jose). Hosted projects on asymmetric signing
// keys need a different signer; verify against hosted Supabase (#52).
import { createHmac } from "node:crypto";

export const AGENT_JWT_TTL_S = 900;

const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");

export const signAgentJwt = (
  { user_id, device_id }: { user_id: string; device_id: string },
  secret: string,
  nowMs: number,
): { access_token: string; expires_at: string } => {
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + AGENT_JWT_TTL_S;
  const data = `${enc({ alg: "HS256", typ: "JWT" })}.${enc({
    role: "authenticated",
    aud: "authenticated",
    sub: user_id,
    agent: true,
    device_id,
    iat,
    exp,
  })}`;
  const sig = createHmac("sha256", secret).update(data).digest("base64url");
  return {
    access_token: `${data}.${sig}`,
    expires_at: new Date(exp * 1000).toISOString(),
  };
};
