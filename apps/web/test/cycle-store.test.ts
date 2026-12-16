// FR-ONB-6 the saved co-op cycle through Supabase, with a fake client standing
// in for supabase-js.
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import { browserCycleStore, cycleStore } from "../src/lib/supabase/cycle-store";

type Reply = { data: unknown; error: unknown };

function fakeClient(reply: Reply, session = true) {
  const calls: unknown[][] = [];
  const c = {
    select: (...a: unknown[]) => (calls.push(["select", ...a]), c),
    eq: (...a: unknown[]) => (calls.push(["eq", ...a]), c),
    maybeSingle: () => (calls.push(["maybeSingle"]), c),
    then: (ok: (r: Reply) => unknown) => Promise.resolve(reply).then(ok),
  };
  const client = {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: session ? { user: { id: "u1" } } : null },
        error: null,
      })),
    },
    from: vi.fn((table: string) => (calls.push(["from", table]), c)),
  };
  return { client: client as unknown as SupabaseClient, calls };
}

afterEach(() => vi.unstubAllEnvs());

describe("FR-ONB-6 cycleStore.load", () => {
  test("FR-ONB-6 reads only the student's saved cycle", async () => {
    const f = fakeClient({ data: { coop_cycle: "Fall 2026" }, error: null });
    expect(await cycleStore(f.client).load()).toEqual({
      kind: "ok",
      coopCycle: "Fall 2026",
    });
    expect(f.calls).toEqual([
      ["from", "search_configs"],
      ["select", "coop_cycle"],
      ["eq", "user_id", "u1"],
      ["maybeSingle"],
    ]);
  });

  test("FR-ONB-6 no saved filters is no cycle", async () => {
    const f = fakeClient({ data: null, error: null });
    expect(await cycleStore(f.client).load()).toEqual({
      kind: "ok",
      coopCycle: null,
    });
  });

  test("FR-ONB-6 a failed read is an error", async () => {
    const f = fakeClient({ data: null, error: { message: "x" } });
    expect(await cycleStore(f.client).load()).toEqual({ kind: "error" });
  });

  test("FR-ONB-6 signed out reads nothing", async () => {
    const f = fakeClient({ data: null, error: null }, false);
    expect(await cycleStore(f.client).load()).toEqual({ kind: "signed-out" });
    expect(f.calls).toEqual([]);
  });
});

describe("FR-ONB-6 browserCycleStore", () => {
  test("FR-ONB-6 null when Supabase isn't configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(browserCycleStore()).toBeNull();
  });

  test("FR-ONB-6 a store when it is", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    expect(Object.keys(browserCycleStore() ?? {})).toEqual(["load"]);
  });
});
