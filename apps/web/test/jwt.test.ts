// FR-ONB-3 agent JWT minted for POST /session (HS256, 15 minutes).
import { createHmac } from "node:crypto";
import { expect, test } from "vitest";
import { signAgentJwt } from "../src/lib/agent-jwt";

const b64 = (s: string) => JSON.parse(Buffer.from(s, "base64url").toString());

test("FR-ONB-3 JWT carries role, aud, sub, agent and device_id, valid 900 s", () => {
  const { access_token, expires_at } = signAgentJwt(
    { user_id: "user-1", device_id: "dev-1" },
    "secret",
    1_800_000_000_000,
  );
  const [h, p, s] = access_token.split(".");
  expect(b64(h!)).toEqual({ alg: "HS256", typ: "JWT" });
  expect(b64(p!)).toEqual({
    role: "authenticated",
    aud: "authenticated",
    sub: "user-1",
    agent: true,
    device_id: "dev-1",
    iat: 1_800_000_000,
    exp: 1_800_000_900,
  });
  expect(s).toBe(
    createHmac("sha256", "secret").update(`${h}.${p}`).digest("base64url"),
  );
  expect(expires_at).toBe(new Date(1_800_000_900_000).toISOString());
});
