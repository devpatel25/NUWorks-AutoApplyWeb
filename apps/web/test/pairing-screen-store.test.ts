// FR-ONB-3 the pairing screen through Supabase and the pairing-code route,
// with a fake client and fetch.
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  browserPairingScreenStore,
  pairingScreenStore,
} from "../src/lib/supabase/pairing-screen-store";

type Reply = { data: unknown; error: unknown };

function fakeClient(replies: Reply[], session = true) {
  const calls: unknown[][] = [];
  const queue = [...replies];
  const chain = () => {
    const reply = queue.shift() ?? { data: null, error: { code: "none" } };
    const c = {
      select: (...a: unknown[]) => (calls.push(["select", ...a]), c),
      update: (...a: unknown[]) => (calls.push(["update", ...a]), c),
      eq: (...a: unknown[]) => (calls.push(["eq", ...a]), c),
      is: (...a: unknown[]) => (calls.push(["is", ...a]), c),
      then: (ok: (r: Reply) => unknown) => Promise.resolve(reply).then(ok),
    };
    return c;
  };
  const client = {
    auth: {
      getSession: vi.fn(async () => ({
        data: {
          session: session
            ? { access_token: "acc-token", user: { id: "u1" } }
            : null,
        },
        error: null,
      })),
    },
    from: vi.fn((table: string) => (calls.push(["from", table]), chain())),
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const fetcherReturning = (res: Response) =>
  vi.fn(async (url: string, init?: RequestInit) => (void url, void init, res));

describe("FR-ONB-3 pairingScreenStore.devices", () => {
  test("FR-ONB-3 reads the student's devices, never the token hash", async () => {
    const rows = [{ id: "d1" }];
    const f = fakeClient([{ data: rows, error: null }]);
    expect(await pairingScreenStore(f.client).devices()).toEqual({
      kind: "ok",
      devices: rows,
    });
    expect(f.calls).toEqual([
      ["from", "devices"],
      ["select", "id, name, created_at, last_seen_at, revoked_at"],
    ]);
  });

  test("FR-ONB-3 signed out or a read error", async () => {
    const out = fakeClient([], false);
    expect(await pairingScreenStore(out.client).devices()).toEqual({
      kind: "signed-out",
    });
    const bad = fakeClient([{ data: null, error: { code: "500" } }]);
    expect(await pairingScreenStore(bad.client).devices()).toEqual({
      kind: "error",
    });
  });
});

describe("FR-ONB-3 pairingScreenStore.newCode", () => {
  const OK = { code: "ABCD2345", expires_at: "2026-12-13T15:10:00.000Z" };

  test("FR-ONB-3 asks the server for a code with the session's access token", async () => {
    const f = fakeClient([]);
    const fetcher = fetcherReturning(Response.json(OK));
    expect(
      await pairingScreenStore(f.client, fetcher as typeof fetch).newCode(),
    ).toEqual({ kind: "ok", code: "ABCD2345", expiresAt: OK.expires_at });
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe("/api/pairing-codes");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer acc-token",
    );
  });

  test.each([
    [new Response(null, { status: 401 }), "signed-out"],
    [new Response(null, { status: 429 }), "rate-limited"],
    [new Response(null, { status: 500 }), "error"],
    [Response.json({ code: "bad" }), "error"],
    [new Response("nope", { status: 200 }), "error"],
  ])("FR-ONB-3 a %# reply", async (res, kind) => {
    const f = fakeClient([]);
    const store = pairingScreenStore(
      f.client,
      fetcherReturning(res) as typeof fetch,
    );
    expect(await store.newCode()).toEqual({ kind });
  });

  test("FR-ONB-3 signed out or offline, without throwing", async () => {
    const out = fakeClient([], false);
    const fetcher = fetcherReturning(Response.json(OK));
    expect(
      await pairingScreenStore(out.client, fetcher as typeof fetch).newCode(),
    ).toEqual({ kind: "signed-out" });
    expect(fetcher).not.toHaveBeenCalled();
    const offline = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    expect(
      await pairingScreenStore(
        fakeClient([]).client,
        offline as typeof fetch,
      ).newCode(),
    ).toEqual({ kind: "error" });
  });
});

describe("FR-ONB-3 pairingScreenStore.revoke", () => {
  test("FR-ONB-3 sets revoked_at only on a device that isn't revoked yet", async () => {
    const f = fakeClient([{ data: [{ id: "d1" }], error: null }]);
    expect(await pairingScreenStore(f.client).revoke("d1")).toBe("ok");
    expect(f.calls[0]).toEqual(["from", "devices"]);
    expect(f.calls[1]?.[0]).toBe("update");
    expect(f.calls[1]?.[1]).toEqual({ revoked_at: expect.any(String) });
    expect(f.calls.slice(2)).toEqual([
      ["eq", "id", "d1"],
      ["is", "revoked_at", null],
      ["select", "id"],
    ]);
  });

  test("FR-ONB-3 already revoked is fine; an error or no session is not", async () => {
    const done = fakeClient([{ data: [], error: null }]);
    expect(await pairingScreenStore(done.client).revoke("d1")).toBe("ok");
    const bad = fakeClient([{ data: null, error: { code: "500" } }]);
    expect(await pairingScreenStore(bad.client).revoke("d1")).toBe("error");
    const out = fakeClient([], false);
    expect(await pairingScreenStore(out.client).revoke("d1")).toBe("error");
  });
});

describe("FR-ONB-3 browserPairingScreenStore", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("FR-ONB-3 null when Supabase isn't configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(browserPairingScreenStore()).toBeNull();
  });
});
