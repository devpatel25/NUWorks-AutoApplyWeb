// FR-ONB-3 POST /api/agent/v1/pair and POST /session handlers (no network).
import { createHash } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import { PairResponse, SessionResponse } from "@nuworks/contract";
import { makePairRoute } from "../src/lib/pair-route";
import { makeSessionHandler } from "../src/lib/session-route";
import { makeWithDevice } from "../src/lib/agent-route";
import { createRateLimiter } from "../src/lib/rate-limit";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const NOW = 1_800_000_000_000;
const DEV = "0b9f1c52-6d7e-4b6a-9c43-1f2a3b4c5d6e";

const setup = (claimed: string | null = "user-1", limit = 10) => {
  const store = {
    claimCode: vi.fn(async () => claimed),
    createDevice: vi.fn(async () => DEV),
  };
  const route = makePairRoute({
    store,
    limiter: createRateLimiter({ limit, now: () => 0 }),
    now: () => NOW,
  });
  return { store, route };
};
const post = (route: (r: Request) => Promise<Response>, body: unknown) =>
  route(
    new Request("http://localhost/api/agent/v1/pair", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
const ok = { code: "ABCD2345", device_name: "My laptop" };

afterEach(() => vi.restoreAllMocks());

test("FR-ONB-3 valid code -> 200, 43-char token, only hashes stored", async () => {
  const { store, route } = setup();
  const res = await post(route, ok);
  expect(res.status).toBe(200);
  const body = PairResponse.parse(await res.json());
  expect(body.device_id).toBe(DEV);
  expect(body.token).toHaveLength(43);
  expect(store.claimCode).toHaveBeenCalledWith(
    sha("ABCD2345"),
    new Date(NOW).toISOString(),
  );
  expect(store.createDevice).toHaveBeenCalledWith({
    user_id: "user-1",
    name: "My laptop",
    token_hash: sha(body.token),
  });
  expect(JSON.stringify(store.createDevice.mock.calls)).not.toContain(
    body.token,
  );
});

test.each(["abcd2345", "  abcd2345\n", " ABCD2345 "])(
  "FR-ONB-3 pasted code %j is trimmed and uppercased before hashing",
  async (code) => {
    const { store, route } = setup();
    const res = await post(route, { ...ok, code });
    expect(res.status).toBe(200);
    expect(store.claimCode).toHaveBeenCalledWith(
      sha("ABCD2345"),
      new Date(NOW).toISOString(),
    );
  },
);

test("FR-ONB-3 unknown, used or expired code -> 401, no device created", async () => {
  const { store, route } = setup(null);
  const res = await post(route, ok);
  expect(res.status).toBe(401);
  expect(await res.json()).toEqual({ error: "unauthorized" });
  expect(store.createDevice).not.toHaveBeenCalled();
});

test.each([
  ["unknown key", { ...ok, extra: 1 }],
  ["user_id", { ...ok, user_id: "x" }],
  ["7-char code", { ...ok, code: "ABCD234" }],
  ["blank name", { ...ok, device_name: "  " }],
])("FR-ONB-3 %s -> 400 with field errors", async (_n, body) => {
  const { store, route } = setup();
  const res = await post(route, body);
  expect(res.status).toBe(400);
  expect((await res.json()).field_errors).toBeDefined();
  expect(store.claimCode).not.toHaveBeenCalled();
});

test("FR-ONB-3 non-JSON body -> 400", async () => {
  expect((await post(setup().route, "{nope")).status).toBe(400);
});

test("FR-ONB-3 pairing is rate limited per client (code guessing)", async () => {
  const { route } = setup(null, 2);
  await post(route, ok);
  await post(route, ok);
  expect((await post(route, ok)).status).toBe(429);
});

test("FR-ONB-3 store failure -> generic 500, nothing logged", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { store, route } = setup();
  store.claimCode.mockRejectedValue(new Error("db down for ABCD2345"));
  const res = await post(route, ok);
  expect(res.status).toBe(500);
  expect(JSON.stringify(await res.json())).not.toContain("ABCD2345");
  expect(log).not.toHaveBeenCalled();
});

const session = (secret: string | undefined) => {
  const route = makeWithDevice({
    lookup: async () => ({ id: "dev-1", user_id: "user-1", revoked_at: null }),
    limiter: createRateLimiter({ now: () => 0 }),
  })({}, makeSessionHandler({ secret: () => secret, now: () => NOW }));
  return route(
    new Request("http://localhost/api/agent/v1/session", {
      method: "POST",
      headers: { authorization: "Bearer tok" },
    }),
  );
};

test("FR-ONB-3 /session returns a 15-minute agent JWT", async () => {
  const res = await session("secret");
  expect(res.status).toBe(200);
  const body = SessionResponse.parse(await res.json());
  const claims = JSON.parse(
    Buffer.from(body.access_token.split(".")[1]!, "base64url").toString(),
  );
  expect(claims).toMatchObject({
    sub: "user-1",
    agent: true,
    device_id: "dev-1",
  });
  expect(claims.exp - claims.iat).toBe(900);
});

test("FR-ONB-3 /session without SUPABASE_JWT_SECRET -> generic 500", async () => {
  expect((await session(undefined)).status).toBe(500);
});
