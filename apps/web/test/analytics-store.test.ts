// FR-ANL-4 the analytics read through Supabase (fake client), and the
// minutes estimate kept in localStorage.
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  analyticsStore,
  browserAnalyticsStore,
  localMinutesStore,
} from "../src/lib/supabase/analytics-store";

type Reply = { data: unknown; error: unknown };

function fakeClient(reply: Reply, session = true) {
  const calls: unknown[][] = [];
  const c = {
    select: (...a: unknown[]) => (calls.push(["select", ...a]), c),
    eq: (...a: unknown[]) => (calls.push(["eq", ...a]), c),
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

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

describe("FR-ANL-4 analyticsStore.load", () => {
  test("FR-ANL-4 reads only submitted applications with the job's first-seen time, employer and title (FR-ANL-5)", async () => {
    const rows = [{ status: "submitted" }];
    const f = fakeClient({ data: rows, error: null });
    expect(await analyticsStore(f.client).load()).toEqual({ kind: "ok", rows });
    expect(f.calls).toEqual([
      ["from", "applications"],
      [
        "select",
        "status, submitted_at, outcome, jobs(first_seen_at, employer, title)",
      ],
      ["eq", "status", "submitted"],
    ]);
  });

  test("FR-ANL-4 no session means signed out, and nothing is read", async () => {
    const f = fakeClient({ data: [], error: null }, false);
    expect(await analyticsStore(f.client).load()).toEqual({
      kind: "signed-out",
    });
    expect(f.calls).toEqual([]);
  });

  test("FR-ANL-4 a read error is reported", async () => {
    const f = fakeClient({ data: null, error: { code: "500" } });
    expect(await analyticsStore(f.client).load()).toEqual({ kind: "error" });
  });
});

describe("FR-ANL-4 localMinutesStore", () => {
  test("FR-ANL-4 saves and reads back the estimate", () => {
    const storage = memoryStorage();
    const store = localMinutesStore(storage);
    expect(store.load()).toBeNull();
    store.save(45);
    expect(store.load()).toBe(45);
    expect(localMinutesStore(storage).load()).toBe(45);
  });

  test("FR-ANL-4 a bad saved value reads as null", () => {
    const key = (() => {
      const s = memoryStorage();
      localMinutesStore(s).save(10);
      return s.key(0) ?? "";
    })();
    expect(localMinutesStore(memoryStorage({ [key]: "lots" })).load()).toBe(
      null,
    );
  });

  test("FR-ANL-4 no storage, or storage that throws, reads as null and saves nothing", () => {
    expect(localMinutesStore(null).load()).toBeNull();
    expect(() => localMinutesStore(null).save(10)).not.toThrow();
    const blocked = memoryStorage();
    blocked.getItem = () => {
      throw new Error("blocked");
    };
    blocked.setItem = () => {
      throw new Error("blocked");
    };
    expect(localMinutesStore(blocked).load()).toBeNull();
    expect(() => localMinutesStore(blocked).save(10)).not.toThrow();
  });
});

describe("FR-ANL-4 browserAnalyticsStore", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("FR-ANL-4 null when Supabase isn't configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(browserAnalyticsStore()).toBeNull();
  });
});
