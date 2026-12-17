// FR-AGT-2 heartbeat read and login request through Supabase, with a fake client.
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  agentSessionStore,
  browserAgentSessionStore,
} from "../src/lib/supabase/agent-session-store";

type Reply = { data: unknown; error: unknown };

function fakeClient(reply: Reply, session = true) {
  const calls: unknown[][] = [];
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit", "update", "maybeSingle"])
    c[m] = (...a: unknown[]) => (calls.push([m, ...a]), c);
  c.then = (ok: (r: Reply) => unknown) => Promise.resolve(reply).then(ok);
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

describe("FR-AGT-2 agentSessionStore.load", () => {
  test("FR-AGT-2 reads the student's latest heartbeat", async () => {
    const f = fakeClient({
      data: {
        created_at: "2026-12-16T12:00:00Z",
        detail: { nuworks_session: "expired" },
      },
      error: null,
    });
    expect(await agentSessionStore(f.client).load()).toEqual({
      kind: "ok",
      latest: { createdAt: "2026-12-16T12:00:00Z", nuworksSession: "expired" },
    });
    expect(f.calls).toContainEqual(["eq", "type", "heartbeat"]);
    expect(f.calls).toContainEqual(["eq", "user_id", "u1"]);
  });

  test("FR-AGT-2 no row, error and signed-out", async () => {
    expect(
      await agentSessionStore(
        fakeClient({ data: null, error: null }).client,
      ).load(),
    ).toEqual({ kind: "ok", latest: null });
    expect(
      await agentSessionStore(
        fakeClient({ data: null, error: { message: "x" } }).client,
      ).load(),
    ).toEqual({ kind: "error", latest: null });
    expect(
      await agentSessionStore(
        fakeClient({ data: null, error: null }, false).client,
      ).load(),
    ).toEqual({ kind: "signed-out", latest: null });
  });

  test("FR-AGT-2 an odd detail counts as ok", async () => {
    const f = fakeClient({
      data: { created_at: "t", detail: null },
      error: null,
    });
    const r = await agentSessionStore(f.client).load();
    expect(r.latest?.nuworksSession).toBe("ok");
  });
});

describe("FR-AGT-2 agentSessionStore.requestLogin", () => {
  test("FR-AGT-2 stamps only the student's own profile", async () => {
    const f = fakeClient({ data: null, error: null });
    expect(await agentSessionStore(f.client).requestLogin()).toBe("ok");
    expect(f.calls[0]).toEqual(["from", "profiles"]);
    expect(f.calls).toContainEqual(["eq", "user_id", "u1"]);
  });
  test("FR-AGT-2 error and signed-out are errors", async () => {
    expect(
      await agentSessionStore(
        fakeClient({ data: null, error: { message: "x" } }).client,
      ).requestLogin(),
    ).toBe("error");
    expect(
      await agentSessionStore(
        fakeClient({ data: null, error: null }, false).client,
      ).requestLogin(),
    ).toBe("error");
  });
});

describe("FR-AGT-2 browserAgentSessionStore", () => {
  test("FR-AGT-2 null unless Supabase is configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(browserAgentSessionStore()).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    expect(Object.keys(browserAgentSessionStore() ?? {})).toEqual([
      "load",
      "requestLogin",
    ]);
  });
});
