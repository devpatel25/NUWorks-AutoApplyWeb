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

describe("FR-ANL-1 applicationsStore.load", () => {
  test("FR-ANL-1 no session means signed out, and nothing is read", async () => {
    const f = fakeClient([], false);
    expect(await applicationsStore(f.client).load()).toEqual({
      kind: "signed-out",
    });
    expect(f.calls).toEqual([]);
  });

  test("FR-ANL-1 one query reads the applications with their job embedded", async () => {
    const f = fakeClient([{ data: APPS, error: null }]);
    expect(await applicationsStore(f.client).load()).toEqual({
      kind: "ok",
      applications: APPS,
    });
    expect(f.calls).toEqual([
      ["from", "applications"],
      [
        "select",
        "id, job_id, status, approved_at, submitted_at, failure_reason, outcome, jobs(id, title, employer, first_seen_at)",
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
    ]);
  });

  test("FR-ANL-1 a read error is reported", async () => {
    const f = fakeClient([{ data: null, error: { code: "500" } }]);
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
