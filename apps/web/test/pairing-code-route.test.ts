// FR-ONB-3 POST /api/pairing-codes: a signed-in student gets a fresh 10-minute
// one-time code. Only its hash is stored. No network.
import { createHash } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import { PairingCodeResponse } from "../src/lib/pairing";
import {
  CODE_ALPHABET,
  CODE_TTL_MS,
  generateCode,
  makePairingCodeRoute,
} from "../src/lib/pairing-code-route";
import { createRateLimiter } from "../src/lib/rate-limit";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const NOW = Date.parse("2026-12-13T15:00:00.000Z");
const USER = "u-1";

function setup(
  opts: {
    user?: string | null;
    limit?: number;
    fail?: boolean;
  } = {},
) {
  const store = {
    replaceCode: vi.fn(async () => {
      if (opts.fail) throw new Error("db down");
    }),
  };
  const lookupUser = vi.fn(async (token: string) =>
    token === "good-token"
      ? opts.user === undefined
        ? USER
        : opts.user
      : null,
  );
  const route = makePairingCodeRoute({
    store,
    lookupUser,
    limiter: createRateLimiter({ limit: opts.limit ?? 5, now: () => 0 }),
    now: () => NOW,
    // Bytes 0..7 map to the first eight letters of the alphabet.
    random: (n) => Uint8Array.from({ length: n }, (_, i) => i),
  });
  return { store, lookupUser, route };
}

const post = (
  route: (r: Request) => Promise<Response>,
  init: { auth?: string; body?: string } = {},
) =>
  route(
    new Request("http://localhost/api/pairing-codes", {
      method: "POST",
      headers: init.auth === undefined ? {} : { authorization: init.auth },
      body: init.body,
    }),
  );

describe("FR-ONB-3 POST /api/pairing-codes", () => {
  test("FR-ONB-3 a signed-in student gets a code that lasts 10 minutes; only its hash is stored", async () => {
    const { store, lookupUser, route } = setup();
    const res = await post(route, { auth: "Bearer good-token" });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = PairingCodeResponse.parse(await res.json());
    expect(body).toEqual({
      code: "ABCDEFGH",
      expires_at: new Date(NOW + CODE_TTL_MS).toISOString(),
    });
    expect(lookupUser).toHaveBeenCalledExactlyOnceWith("good-token");
    expect(store.replaceCode).toHaveBeenCalledExactlyOnceWith(
      {
        user_id: USER,
        code_hash: sha("ABCDEFGH"),
        expires_at: body.expires_at,
      },
      new Date(NOW).toISOString(),
    );
    expect(JSON.stringify(store.replaceCode.mock.calls)).not.toContain(
      "ABCDEFGH",
    );
  });

  test.each([
    [undefined],
    [""],
    ["Bearer"],
    ["Basic good-token"],
    ["Bearer bad-token"],
  ])(
    "FR-ONB-3 no valid session (%s) is 401 and stores nothing",
    async (auth) => {
      const { store, route } = setup();
      const res = await post(route, { auth });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "unauthorized" });
      expect(store.replaceCode).not.toHaveBeenCalled();
    },
  );

  test("FR-ONB-3 a body with any keys is 400 (the user comes from the session, never the body)", async () => {
    const { store, route } = setup();
    const res = await post(route, {
      auth: "Bearer good-token",
      body: JSON.stringify({ user_id: "someone-else" }),
    });
    expect(res.status).toBe(400);
    expect(store.replaceCode).not.toHaveBeenCalled();
    const bad = await post(route, { auth: "Bearer good-token", body: "{" });
    expect(bad.status).toBe(400);
  });

  test("FR-ONB-3 an empty JSON body is fine", async () => {
    const { route } = setup();
    const res = await post(route, { auth: "Bearer good-token", body: "{}" });
    expect(res.status).toBe(200);
  });

  test("FR-ONB-3 too many codes a minute per student is 429", async () => {
    const { store, route } = setup({ limit: 2 });
    for (let i = 0; i < 2; i++) {
      expect((await post(route, { auth: "Bearer good-token" })).status).toBe(
        200,
      );
    }
    expect((await post(route, { auth: "Bearer good-token" })).status).toBe(429);
    expect(store.replaceCode).toHaveBeenCalledTimes(2);
  });

  test("FR-ONB-3 a database failure is a plain 500", async () => {
    const { route } = setup({ fail: true });
    const res = await post(route, { auth: "Bearer good-token" });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internal_error" });
  });
});

describe("FR-ONB-3 generateCode", () => {
  test("FR-ONB-3 8 characters from an alphabet without look-alikes (0/O, 1/I)", () => {
    expect(CODE_ALPHABET).toHaveLength(32);
    expect(CODE_ALPHABET).not.toMatch(/[01OI]/);
    expect(generateCode(Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7]))).toBe(
      "ABCDEFGH",
    );
    // 256 is a multiple of 32, so every byte maps evenly (no bias).
    expect(
      generateCode(Uint8Array.from([31, 32, 255, 224, 63, 64, 95, 96])),
    ).toBe("9A9A9A9A");
  });
});
