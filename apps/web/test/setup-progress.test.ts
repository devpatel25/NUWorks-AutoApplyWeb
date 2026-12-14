// FR-ONB-2 setup progress in profiles.setup_step through Supabase, with a
// fake client standing in for supabase-js.
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  browserProgressStore,
  progressStore,
} from "../src/lib/supabase/setup-progress";

const USER = "11111111-1111-4111-8111-111111111111";

type Reply = { data: unknown; error: unknown };

function fakeClient({
  session = true,
  read = { data: { setup_step: "pair" }, error: null } as Reply,
  write = { data: [{ setup_step: "github" }], error: null } as Reply,
} = {}) {
  const calls: unknown[][] = [];
  const chain = (reply: Reply) => {
    const c = {
      select: (...a: unknown[]) => (calls.push(["select", ...a]), c),
      update: (...a: unknown[]) => (calls.push(["update", ...a]), c),
      eq: (...a: unknown[]) => (calls.push(["eq", ...a]), c),
      maybeSingle: async () => (calls.push(["maybeSingle"]), reply),
      then: (ok: (r: Reply) => unknown) => Promise.resolve(reply).then(ok),
    };
    return c;
  };
  let next: Reply = read;
  const client = {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: session ? { user: { id: USER } } : null },
        error: null,
      })),
    },
    from: vi.fn((table: string) => {
      calls.push(["from", table]);
      return chain(next);
    }),
  };
  return {
    client: client as unknown as SupabaseClient,
    calls,
    useWrite: () => (next = write),
  };
}

describe("FR-ONB-2 progressStore.load", () => {
  test("FR-ONB-2 no session means signed out, and nothing is read", async () => {
    const f = fakeClient({ session: false });
    expect(await progressStore(f.client).load()).toEqual({
      kind: "signed-out",
    });
    expect(f.calls).toEqual([]);
  });

  test("FR-ONB-2 reads the student's own setup_step", async () => {
    const f = fakeClient();
    expect(await progressStore(f.client).load()).toEqual({
      kind: "ok",
      progress: "pair",
    });
    expect(f.calls).toEqual([
      ["from", "profiles"],
      ["select", "setup_step"],
      ["eq", "user_id", USER],
      ["maybeSingle"],
    ]);
  });

  test("FR-ONB-2 an empty or missing row starts at the profile step", async () => {
    for (const data of [null, { setup_step: null }]) {
      const f = fakeClient({ read: { data, error: null } });
      expect(await progressStore(f.client).load()).toEqual({
        kind: "ok",
        progress: "profile",
      });
    }
  });

  test("FR-ONB-2 a read error is reported, not treated as a fresh start", async () => {
    const f = fakeClient({ read: { data: null, error: { code: "500" } } });
    expect(await progressStore(f.client).load()).toEqual({ kind: "error" });
  });
});

describe("FR-ONB-2 progressStore.save", () => {
  test("FR-ONB-2 writes setup_step on the student's own row", async () => {
    const f = fakeClient();
    f.useWrite();
    expect(await progressStore(f.client).save("github")).toBe(true);
    expect(f.calls).toEqual([
      ["from", "profiles"],
      ["update", { setup_step: "github" }],
      ["eq", "user_id", USER],
      ["select", "setup_step"],
    ]);
  });

  test("FR-ONB-2 no row updated means not saved", async () => {
    const f = fakeClient({ write: { data: [], error: null } });
    f.useWrite();
    expect(await progressStore(f.client).save("github")).toBe(false);
  });

  test("FR-ONB-2 a write error means not saved", async () => {
    const f = fakeClient({ write: { data: null, error: { code: "42501" } } });
    f.useWrite();
    expect(await progressStore(f.client).save("github")).toBe(false);
  });

  test("FR-ONB-2 signed out means not saved, and nothing is written", async () => {
    const f = fakeClient({ session: false });
    expect(await progressStore(f.client).save("github")).toBe(false);
    expect(f.calls).toEqual([]);
  });
});

describe("FR-ONB-2 browserProgressStore", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("FR-ONB-2 without the public settings there is no store", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(browserProgressStore()).toBeNull();
  });

  test("FR-ONB-2 with the public settings there is a store", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://demo.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "public-anon-key");
    expect(browserProgressStore()).not.toBeNull();
  });
});
