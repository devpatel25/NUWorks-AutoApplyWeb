// FR-TLR-1 the server saves the profile as the student: their own access token
// and the public key, so RLS decides. Never the service role key. fetch is
// stubbed; no network.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { saveProfileAsUser } from "../src/lib/profile-save";

const URL_ = "https://example.supabase.co";
const PROFILE = {
  contact: {
    full_name: "Jordan Demo",
    email: "jordan.demo@example.com",
    phone: null,
    location: null,
  },
  links: [],
  education: [],
  experience: [],
  skills: ["Python"],
};
type Call = { url: string; init: RequestInit };

function stubFetch(res: Response) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      return res;
    }),
  );
  return calls;
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("FR-TLR-1 saveProfileAsUser", () => {
  test("FR-TLR-1 updates only profile_json on the student's row, with their token", async () => {
    const calls = stubFetch(Response.json([{ profile_version: 4 }]));
    expect(await saveProfileAsUser("user-token", "u-1", PROFILE)).toBe(4);
    const [call] = calls as [Call];
    expect(call.url).toBe(
      `${URL_}/rest/v1/profiles?user_id=eq.u-1&select=profile_version`,
    );
    expect(call.init.method).toBe("PATCH");
    const headers = new Headers(call.init.headers);
    expect(headers.get("apikey")).toBe("anon-key");
    expect(headers.get("authorization")).toBe("Bearer user-token");
    expect(headers.get("prefer")).toBe("return=representation");
    expect(JSON.stringify(call.init)).not.toContain("service-key");
    expect(JSON.parse(String(call.init.body))).toEqual({
      profile_json: PROFILE,
    });
  });

  test("FR-TLR-1 no row comes back as null", async () => {
    stubFetch(Response.json([]));
    expect(await saveProfileAsUser("user-token", "u-1", PROFILE)).toBeNull();
  });

  test("FR-TLR-1 a refused write throws, so the route returns 500", async () => {
    stubFetch(new Response(null, { status: 403 }));
    await expect(
      saveProfileAsUser("user-token", "u-1", PROFILE),
    ).rejects.toThrow();
  });

  test("FR-TLR-1 without Supabase settings it throws before any request", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const calls = stubFetch(Response.json([]));
    await expect(
      saveProfileAsUser("user-token", "u-1", PROFILE),
    ).rejects.toThrow();
    expect(calls).toEqual([]);
  });
});
