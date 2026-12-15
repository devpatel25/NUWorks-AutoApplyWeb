// FR-ONB-3 the server-only pairing code store and session check, with fetch
// stubbed. No network.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { codeStore, lookupUser } from "../src/lib/pairing-code-store";

const URL_ = "https://example.supabase.co";
type Call = { url: string; init: RequestInit };

function stubFetch(responses: Response[]) {
  const calls: Call[] = [];
  const queue = [...responses];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      return queue.shift() ?? new Response(null, { status: 500 });
    }),
  );
  return calls;
}
const header = (c: Call, name: string) => new Headers(c.init.headers).get(name);

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_);
  vi.stubEnv("SUPABASE_URL", URL_);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("FR-ONB-3 codeStore.replaceCode", () => {
  const ROW = {
    user_id: "u-1",
    code_hash: "a".repeat(64),
    expires_at: "2026-12-13T15:10:00.000Z",
  };
  const NOW = "2026-12-13T15:00:00.000Z";

  test("FR-ONB-3 burns the student's unused codes, then saves the new hash", async () => {
    const calls = stubFetch([
      new Response(null, { status: 204 }),
      new Response(null, { status: 201 }),
    ]);
    await codeStore.replaceCode(ROW, NOW);
    expect(calls).toHaveLength(2);
    const [burn, insert] = calls as [Call, Call];
    expect(burn.url).toBe(
      `${URL_}/rest/v1/pairing_codes?user_id=eq.u-1&used_at=is.null`,
    );
    expect(burn.init.method).toBe("PATCH");
    expect(JSON.parse(String(burn.init.body))).toEqual({ used_at: NOW });
    expect(insert.url).toBe(`${URL_}/rest/v1/pairing_codes`);
    expect(insert.init.method).toBe("POST");
    expect(JSON.parse(String(insert.init.body))).toEqual(ROW);
    expect(header(insert, "authorization")).toBe("Bearer service-key");
  });

  test("FR-ONB-3 a failed write throws, so the route returns 500", async () => {
    stubFetch([new Response(null, { status: 500 })]);
    await expect(codeStore.replaceCode(ROW, NOW)).rejects.toThrow();
  });
});

describe("FR-ONB-3 lookupUser", () => {
  test("FR-ONB-3 asks Supabase Auth who the token belongs to, with the public key", async () => {
    const calls = stubFetch([
      Response.json({ id: "u-1", aud: "authenticated" }),
    ]);
    expect(await lookupUser("tok")).toBe("u-1");
    const [call] = calls as [Call];
    expect(call.url).toBe(`${URL_}/auth/v1/user`);
    expect(header(call, "apikey")).toBe("anon-key");
    expect(header(call, "authorization")).toBe("Bearer tok");
  });

  test.each([
    [new Response(null, { status: 401 })],
    [Response.json({ nope: true })],
    [new Response("not json", { status: 200 })],
  ])("FR-ONB-3 a refused or odd reply is no user", async (reply) => {
    stubFetch([reply]);
    expect(await lookupUser("tok")).toBeNull();
  });

  test("FR-ONB-3 without Supabase settings there is no user", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const calls = stubFetch([]);
    expect(await lookupUser("tok")).toBeNull();
    expect(calls).toEqual([]);
  });
});

describe("FR-ONB-3 lookupUser timeout", () => {
  test("FR-ONB-3 the Auth lookup carries an abort signal so a slow Auth cannot hang the route", async () => {
    const calls = stubFetch([
      new Response(JSON.stringify({ id: "u-1" }), { status: 200 }),
    ]);
    await lookupUser("tok");
    expect(calls[0]?.init.signal).toBeInstanceOf(AbortSignal);
  });
});
