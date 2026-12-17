// FR-ONB-3 the code the screen shows is the code /pair accepts: the issuing
// route's stored hash is what /pair's claimCode looks up. No network.
import { PairRequest } from "@nuworks/contract";
import { afterEach, describe, expect, test, vi } from "vitest";
import { makePairRoute } from "../src/lib/pair-route";
import { makePairingCodeRoute } from "../src/lib/pairing-code-route";
import type { CodeRow } from "../src/lib/pairing-code-route";
import { createRateLimiter } from "../src/lib/rate-limit";
import { PairingCodeResponse } from "../src/lib/pairing";
import { randomBytes } from "node:crypto";

describe("FR-ONB-3 pairing code round trip", () => {
  afterEach(() => vi.unstubAllEnvs());
  test("FR-ONB-3 a displayed code passes PairRequest and /pair claims its stored hash", async () => {
    let saved: CodeRow | undefined;
    const issue = makePairingCodeRoute({
      store: {
        replaceCode: async (row) => {
          saved = row;
        },
      },
      lookupUser: async () => "u-1",
      limiter: createRateLimiter({ limit: 5 }),
      random: (n) => new Uint8Array(randomBytes(n)),
    });
    const issued = await issue(
      new Request("http://localhost/api/pairing-codes", {
        method: "POST",
        headers: { authorization: "Bearer t" },
      }),
    );
    const { code } = PairingCodeResponse.parse(await issued.json());
    expect(PairRequest.safeParse({ code, device_name: "Laptop" }).success).toBe(
      true,
    );

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-public-key");
    const claimCode = vi.fn(async (hash: string) =>
      hash === saved?.code_hash ? "u-1" : null,
    );
    const pair = makePairRoute({
      store: { claimCode, createDevice: async () => "dev-1" },
      limiter: createRateLimiter({ limit: 10 }),
    });
    const res = await pair(
      new Request("http://localhost/api/agent/v1/pair", {
        method: "POST",
        body: JSON.stringify({ code, device_name: "Laptop" }),
      }),
    );
    expect(res.status).toBe(200);
    expect(claimCode).toHaveBeenCalledWith(
      saved?.code_hash,
      expect.any(String),
    );
  });
});
