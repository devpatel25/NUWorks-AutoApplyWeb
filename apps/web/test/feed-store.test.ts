// FR-APR-2 the feed through Supabase, with a fake client standing in for supabase-js.
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import { browserFeedStore, feedStore } from "../src/lib/supabase/feed-store";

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
      in: (...a: unknown[]) => (calls.push(["in", ...a]), c),
      then: (ok: (r: Reply) => unknown) => Promise.resolve(reply).then(ok),
    };
    return c;
  };
  const client = {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: session ? { user: { id: "u1" } } : null },
        error: null,
      })),
    },
    from: vi.fn((table: string) => (calls.push(["from", table]), chain())),
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const APPS = [{ id: "a1", job_id: "j1", status: "new_match" }];
const JOBS = [{ id: "j1", title: "T" }];

describe("FR-APR-2 feedStore.load", () => {
  test("FR-APR-2 no session means signed out, and nothing is read", async () => {
    const f = fakeClient([], false);
    expect(await feedStore(f.client).load()).toEqual({ kind: "signed-out" });
    expect(f.calls).toEqual([]);
  });

  test("FR-APR-2 one query reads the feed applications with their jobs embedded", async () => {
    const f = fakeClient([
      {
        data: [
          { ...APPS[0], jobs: JOBS[0] },
          { id: "a2", job_id: "j2", status: "skipped", jobs: null },
        ],
        error: null,
      },
    ]);
    expect(await feedStore(f.client).load()).toEqual({
      kind: "ok",
      applications: [APPS[0], { id: "a2", job_id: "j2", status: "skipped" }],
      jobs: JOBS,
    });
    expect(f.calls).toEqual([
      ["from", "applications"],
      [
        "select",
        "id, job_id, status, jobs(id, title, employer, location, deadline, url, score, matched_terms, manual_reason)",
      ],
      ["in", "status", ["new_match", "skipped"]],
    ]);
  });

  test("FR-APR-2 no feed applications is an empty feed", async () => {
    const f = fakeClient([{ data: [], error: null }]);
    expect(await feedStore(f.client).load()).toEqual({
      kind: "ok",
      applications: [],
      jobs: [],
    });
    expect(f.calls.filter((c) => c[0] === "from")).toEqual([
      ["from", "applications"],
    ]);
  });

  test.each([
    [[{ data: null, error: { code: "500" } }]],
    [[{ data: { not: "a list" }, error: null }]],
  ])("FR-APR-2 a read error is reported", async (replies) => {
    const f = fakeClient(replies);
    expect(await feedStore(f.client).load()).toEqual({ kind: "error" });
  });
});

describe("FR-APR-2 feedStore.move", () => {
  test("FR-APR-2 updates only that row, and only from the expected status", async () => {
    const f = fakeClient([{ data: [{ id: "a1" }], error: null }]);
    expect(await feedStore(f.client).move("a1", "new_match", "tailoring")).toBe(
      "ok",
    );
    expect(f.calls).toEqual([
      ["from", "applications"],
      ["update", { status: "tailoring" }],
      ["eq", "id", "a1"],
      ["eq", "status", "new_match"],
      ["select", "id"],
    ]);
  });

  test("FR-APR-2 no row moved means refused (it changed in the meantime)", async () => {
    const f = fakeClient([{ data: [], error: null }]);
    expect(await feedStore(f.client).move("a1", "skipped", "new_match")).toBe(
      "refused",
    );
  });

  test("FR-APR-2 the status guard's refusal (23514) means refused", async () => {
    const f = fakeClient([{ data: null, error: { code: "23514" } }]);
    expect(await feedStore(f.client).move("a1", "skipped", "new_match")).toBe(
      "refused",
    );
  });

  test("FR-APR-2 any other error is an error", async () => {
    const f = fakeClient([{ data: null, error: { code: "500" } }]);
    expect(await feedStore(f.client).move("a1", "new_match", "skipped")).toBe(
      "error",
    );
  });

  test("FR-APR-2 signed out moves nothing", async () => {
    const f = fakeClient([], false);
    expect(await feedStore(f.client).move("a1", "new_match", "skipped")).toBe(
      "error",
    );
    expect(f.calls).toEqual([]);
  });
});

describe("FR-APR-2 browserFeedStore", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("FR-APR-2 without the public settings there is no store", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(browserFeedStore()).toBeNull();
  });

  test("FR-APR-2 with the public settings there is a store", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://demo.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "public-anon-key");
    expect(browserFeedStore()).not.toBeNull();
  });
});
