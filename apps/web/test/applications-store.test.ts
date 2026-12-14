// FR-ANL-1 the applications list through Supabase, with a fake client standing
// in for supabase-js.
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  applicationsStore,
  browserApplicationsStore,
} from "../src/lib/supabase/applications-store";

type Reply = { data: unknown; error: unknown };

function fakeClient(replies: Reply[], session = true) {
  const calls: unknown[][] = [];
  const queue = [...replies];
  const chain = () => {
    const reply = queue.shift() ?? { data: null, error: { code: "none" } };
    const c = {
      select: (...a: unknown[]) => (calls.push(["select", ...a]), c),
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

const APPS = [{ id: "a1", job_id: "j1", status: "submitted" }];
const JOBS = [{ id: "j1", title: "T" }];

describe("FR-ANL-1 applicationsStore.load", () => {
  test("FR-ANL-1 no session means signed out, and nothing is read", async () => {
    const f = fakeClient([], false);
    expect(await applicationsStore(f.client).load()).toEqual({
      kind: "signed-out",
    });
    expect(f.calls).toEqual([]);
  });

  test("FR-ANL-1 reads list applications, then the student's jobs", async () => {
    const f = fakeClient([
      { data: APPS, error: null },
      { data: JOBS, error: null },
    ]);
    expect(await applicationsStore(f.client).load()).toEqual({
      kind: "ok",
      applications: APPS,
      jobs: JOBS,
    });
    expect(f.calls).toEqual([
      ["from", "applications"],
      [
        "select",
        "id, job_id, status, approved_at, submitted_at, failure_reason, outcome, updated_at",
      ],
      [
        "in",
        "status",
        [
          "pending_approval",
          "tailoring",
          "approved",
          "submitting",
          "submitted",
          "failed",
          "expired",
        ],
      ],
      ["from", "jobs"],
      ["select", "id, title, employer, first_seen_at"],
    ]);
  });

  test("FR-ANL-1 no applications means no jobs query", async () => {
    const f = fakeClient([{ data: [], error: null }]);
    expect(await applicationsStore(f.client).load()).toEqual({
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
    [
      [
        { data: APPS, error: null },
        { data: null, error: { code: "500" } },
      ],
    ],
  ])("FR-ANL-1 a read error is reported", async (replies) => {
    const f = fakeClient(replies);
    expect(await applicationsStore(f.client).load()).toEqual({
      kind: "error",
    });
  });
});

describe("FR-ANL-1 browserApplicationsStore", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("FR-ANL-1 null when Supabase isn't configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(browserApplicationsStore()).toBeNull();
  });
});
