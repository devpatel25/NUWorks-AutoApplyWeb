// FR-AGT-6 the laptop's status data through Supabase, with a fake client
// standing in for supabase-js.
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  browserLaptopStore,
  laptopStore,
} from "../src/lib/supabase/laptop-store";

type Reply = { data: unknown; error: unknown };

// Each from() gets the next reply in order.
function fakeClient(replies: Reply[], session = true) {
  const calls: unknown[][] = [];
  let next = 0;
  const client = {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: session ? { user: { id: "u1" } } : null },
        error: null,
      })),
    },
    from: vi.fn((table: string) => {
      calls.push(["from", table]);
      const reply = replies[next++] ?? { data: null, error: "no reply" };
      const c = {
        select: (...a: unknown[]) => (calls.push(["select", ...a]), c),
        eq: (...a: unknown[]) => (calls.push(["eq", ...a]), c),
        in: (...a: unknown[]) => (calls.push(["in", ...a]), c),
        order: (...a: unknown[]) => (calls.push(["order", ...a]), c),
        limit: (...a: unknown[]) => (calls.push(["limit", ...a]), c),
        maybeSingle: () => (calls.push(["maybeSingle"]), c),
        then: (ok: (r: Reply) => unknown) => Promise.resolve(reply).then(ok),
      };
      return c;
    }),
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const ok = (data: unknown): Reply => ({ data, error: null });
const DEVICES = [
  { id: "dev1", revoked_at: null },
  { id: "dev2", revoked_at: "2026-12-10T00:00:00Z" },
];
const BEAT = {
  device_id: "dev1",
  created_at: "2026-12-15T21:55:00Z",
  detail: {},
};

afterEach(() => vi.unstubAllEnvs());

describe("FR-AGT-6 laptopStore.load", () => {
  test("FR-AGT-6 reads devices, the newest heartbeat of an active laptop, and the interval", async () => {
    const f = fakeClient([
      ok(DEVICES),
      ok([BEAT]),
      ok({ check_interval_min: 60 }),
    ]);
    expect(await laptopStore(f.client).load()).toEqual({
      kind: "ok",
      devices: DEVICES,
      heartbeat: BEAT,
      checkIntervalMin: 60,
    });
    expect(f.calls).toEqual([
      ["from", "devices"],
      ["select", "id, revoked_at"],
      ["eq", "user_id", "u1"],
      ["from", "agent_events"],
      ["select", "device_id, detail, created_at"],
      ["eq", "user_id", "u1"],
      ["eq", "type", "heartbeat"],
      ["in", "device_id", ["dev1"]],
      ["order", "created_at", { ascending: false }],
      ["limit", 1],
      ["from", "search_configs"],
      ["select", "check_interval_min"],
      ["eq", "user_id", "u1"],
      ["maybeSingle"],
    ]);
  });

  test("FR-AGT-6 no active laptop skips the heartbeat read", async () => {
    const f = fakeClient([ok([DEVICES[1]]), ok(null)]);
    expect(await laptopStore(f.client).load()).toEqual({
      kind: "ok",
      devices: [DEVICES[1]],
      heartbeat: null,
      checkIntervalMin: null,
    });
    expect(f.calls.some((c) => c[1] === "agent_events")).toBe(false);
  });

  test("FR-AGT-6 no heartbeat yet is null", async () => {
    const f = fakeClient([ok(DEVICES), ok([]), ok(null)]);
    expect(await laptopStore(f.client).load()).toMatchObject({
      kind: "ok",
      heartbeat: null,
      checkIntervalMin: null,
    });
  });

  test.each([
    ["devices", [{ data: null, error: "x" }]],
    ["heartbeat", [ok(DEVICES), { data: null, error: "x" }]],
    ["interval", [ok(DEVICES), ok([BEAT]), { data: null, error: "x" }]],
  ])("FR-AGT-6 a failed %s read is an error", async (_name, replies) => {
    expect(await laptopStore(fakeClient(replies).client).load()).toEqual({
      kind: "error",
    });
  });

  test("FR-AGT-6 signed out reads nothing", async () => {
    const f = fakeClient([], false);
    expect(await laptopStore(f.client).load()).toEqual({ kind: "signed-out" });
    expect(f.calls).toEqual([]);
  });
});

describe("FR-AGT-6 browserLaptopStore", () => {
  test("FR-AGT-6 null when Supabase isn't configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(browserLaptopStore()).toBeNull();
  });

  test("FR-AGT-6 a store when it is", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    expect(Object.keys(browserLaptopStore() ?? {})).toEqual(["load"]);
  });
});
