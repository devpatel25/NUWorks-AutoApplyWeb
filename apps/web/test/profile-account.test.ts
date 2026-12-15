// FR-TLR-1 reading the saved profile through Supabase, with a fake client.
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  browserProfileAccount,
  profileAccount,
} from "../src/lib/supabase/profile-account";

type Reply = { data: unknown; error: unknown };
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

function fakeClient(reply: Reply | null, session = true) {
  const calls: unknown[][] = [];
  const c = {
    select: (...a: unknown[]) => (calls.push(["select", ...a]), c),
    eq: (...a: unknown[]) => (calls.push(["eq", ...a]), c),
    maybeSingle: () => (calls.push(["maybeSingle"]), c),
    then: (ok: (r: Reply) => unknown) =>
      Promise.resolve(reply ?? { data: null, error: { code: "none" } }).then(
        ok,
      ),
  };
  const client = {
    auth: {
      getSession: vi.fn(async () => ({
        data: {
          session: session
            ? { access_token: "acc-token", user: { id: "u-1" } }
            : null,
        },
        error: null,
      })),
    },
    from: vi.fn((table: string) => (calls.push(["from", table]), c)),
  };
  return { client: client as unknown as SupabaseClient, calls };
}

describe("FR-TLR-1 profileAccount.load", () => {
  test("FR-TLR-1 reads the student's own saved profile", async () => {
    const f = fakeClient({ data: { profile_json: PROFILE }, error: null });
    expect(await profileAccount(f.client).load()).toEqual({
      kind: "ok",
      profile: PROFILE,
    });
    expect(f.calls).toEqual([
      ["from", "profiles"],
      ["select", "profile_json"],
      ["eq", "user_id", "u-1"],
      ["maybeSingle"],
    ]);
  });

  test.each([
    [{ data: { profile_json: null }, error: null }],
    [{ data: null, error: null }],
    [{ data: { profile_json: { contact: {} } }, error: null }],
  ])("FR-TLR-1 nothing valid saved yet is a null profile", async (reply) => {
    const f = fakeClient(reply);
    expect(await profileAccount(f.client).load()).toEqual({
      kind: "ok",
      profile: null,
    });
  });

  test("FR-TLR-1 signed out, or a read error", async () => {
    const out = fakeClient(null, false);
    expect(await profileAccount(out.client).load()).toEqual({
      kind: "signed-out",
    });
    expect(out.calls).toEqual([]);
    const bad = fakeClient({ data: null, error: { code: "500" } });
    expect(await profileAccount(bad.client).load()).toEqual({ kind: "error" });
  });
});

describe("FR-TLR-1 profileAccount.accessToken", () => {
  test("FR-TLR-1 the session's token, or null when signed out", async () => {
    expect(await profileAccount(fakeClient(null).client).accessToken()).toBe(
      "acc-token",
    );
    expect(
      await profileAccount(fakeClient(null, false).client).accessToken(),
    ).toBeNull();
  });
});

describe("FR-TLR-1 browserProfileAccount", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("FR-TLR-1 null when Supabase isn't configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(browserProfileAccount()).toBeNull();
  });
});
