// FR-ONB-4 the filters through Supabase, with a fake client standing in for
// supabase-js.
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { FiltersRow } from "../src/lib/filters";
import {
  browserFiltersStore,
  filtersStore,
} from "../src/lib/supabase/filters-store";

type Reply = { data: unknown; error: unknown };

function fakeClient(reply: Reply, session = true) {
  const calls: unknown[][] = [];
  const c = {
    select: (...a: unknown[]) => (calls.push(["select", ...a]), c),
    eq: (...a: unknown[]) => (calls.push(["eq", ...a]), c),
    upsert: (...a: unknown[]) => (calls.push(["upsert", ...a]), c),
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

const ROW: FiltersRow = {
  posted_within_days: 14,
  exclude_keywords: ["senior"],
  exclude_companies: [],
  check_interval_min: 60,
  quiet_hours: null,
  coop_cycle: "Spring 2027",
};

describe("FR-ONB-4 filtersStore.load", () => {
  test("FR-ONB-4 reads the student's own filter columns", async () => {
    const f = fakeClient({ data: ROW, error: null });
    expect(await filtersStore(f.client).load()).toEqual({
      kind: "ok",
      row: ROW,
    });
    expect(f.calls).toEqual([
      ["from", "search_configs"],
      [
        "select",
        "posted_within_days, exclude_keywords, exclude_companies, check_interval_min, quiet_hours, coop_cycle",
      ],
      ["eq", "user_id", "u1"],
      ["maybeSingle"],
    ]);
  });

  test("FR-ONB-4 no saved row is ok with a null row", async () => {
    const f = fakeClient({ data: null, error: null });
    expect(await filtersStore(f.client).load()).toEqual({
      kind: "ok",
      row: null,
    });
  });

  test("FR-ONB-4 no session means signed out, and nothing is read", async () => {
    const f = fakeClient({ data: null, error: null }, false);
    expect(await filtersStore(f.client).load()).toEqual({
      kind: "signed-out",
    });
    expect(f.calls).toEqual([]);
  });

  test("FR-ONB-4 a read error is reported", async () => {
    const f = fakeClient({ data: null, error: { code: "500" } });
    expect(await filtersStore(f.client).load()).toEqual({ kind: "error" });
  });
});

describe("FR-ONB-4 filtersStore.save", () => {
  test("FR-ONB-4 upserts the student's one row", async () => {
    const f = fakeClient({ data: [{ user_id: "u1" }], error: null });
    expect(await filtersStore(f.client).save(ROW)).toBe("ok");
    expect(f.calls).toEqual([
      ["from", "search_configs"],
      ["upsert", { user_id: "u1", ...ROW }, { onConflict: "user_id" }],
      ["select", "user_id"],
    ]);
  });

  test("FR-ONB-4 a write error, or no row back, is an error", async () => {
    expect(
      await filtersStore(
        fakeClient({ data: null, error: { code: "42501" } }).client,
      ).save(ROW),
    ).toBe("error");
    expect(
      await filtersStore(fakeClient({ data: [], error: null }).client).save(
        ROW,
      ),
    ).toBe("error");
  });

  test("FR-ONB-4 no session means signed out, and nothing is written", async () => {
    const f = fakeClient({ data: null, error: null }, false);
    expect(await filtersStore(f.client).save(ROW)).toBe("signed-out");
    expect(f.calls).toEqual([]);
  });
});

describe("FR-ONB-4 browserFiltersStore", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("FR-ONB-4 null when Supabase isn't configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(browserFiltersStore()).toBeNull();
  });
});
