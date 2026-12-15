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
      update: (...a: unknown[]) => (calls.push(["update", ...a]), c),
      eq: (...a: unknown[]) => (calls.push(["eq", ...a]), c),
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
        "id, job_id, status, approved_at, submitted_at, failure_reason, outcome, jobs(id, title, employer, first_seen_at, deadline)",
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

describe("FR-ANL-2 applicationsStore.setOutcome", () => {
  const NOW = new Date("2026-12-15T12:00:00Z");

  test("FR-ANL-2 saves the outcome and its time, only on a submitted row", async () => {
    const f = fakeClient([{ data: [{ id: "a1" }], error: null }]);
    expect(
      await applicationsStore(f.client, () => NOW).setOutcome(
        "a1",
        "interview",
      ),
    ).toBe("ok");
    expect(f.calls).toEqual([
      ["from", "applications"],
      [
        "update",
        { outcome: "interview", outcome_at: "2026-12-15T12:00:00.000Z" },
      ],
      ["eq", "id", "a1"],
      ["eq", "status", "submitted"],
      ["select", "id"],
    ]);
  });

  test("FR-ANL-2 no row changed means refused (not submitted, or not yours)", async () => {
    const f = fakeClient([{ data: [], error: null }]);
    expect(
      await applicationsStore(f.client, () => NOW).setOutcome("a1", "reject"),
    ).toBe("refused");
  });

  test("FR-ANL-2 a write error is reported", async () => {
    const f = fakeClient([{ data: null, error: { code: "42501" } }]);
    expect(
      await applicationsStore(f.client, () => NOW).setOutcome("a1", "ghosted"),
    ).toBe("error");
  });

  test("FR-ANL-2 no session means signed out, and nothing is written", async () => {
    const f = fakeClient([], false);
    expect(
      await applicationsStore(f.client, () => NOW).setOutcome("a1", "ghosted"),
    ).toBe("signed-out");
    expect(f.calls).toEqual([]);
  });
});

describe("FR-APR-8 applicationsStore.retry", () => {
  test("FR-APR-8 moves a failed row to the target, only while it is still failed", async () => {
    const f = fakeClient([{ data: [{ id: "a1" }], error: null }]);
    expect(await applicationsStore(f.client).retry("a1", "approved")).toBe(
      "ok",
    );
    expect(f.calls).toEqual([
      ["from", "applications"],
      ["update", { status: "approved" }],
      ["eq", "id", "a1"],
      ["eq", "status", "failed"],
      ["select", "id"],
    ]);
  });

  test("FR-APR-8 no row changed means refused", async () => {
    const f = fakeClient([{ data: [], error: null }]);
    expect(await applicationsStore(f.client).retry("a1", "tailoring")).toBe(
      "refused",
    );
  });

  test("FR-APR-8 a refused move from the status guard (23514) is refused, other errors are errors", async () => {
    const guard = fakeClient([{ data: null, error: { code: "23514" } }]);
    expect(await applicationsStore(guard.client).retry("a1", "approved")).toBe(
      "refused",
    );
    const other = fakeClient([{ data: null, error: { code: "500" } }]);
    expect(await applicationsStore(other.client).retry("a1", "approved")).toBe(
      "error",
    );
  });

  test("FR-APR-8 no session means signed out, and nothing is written", async () => {
    const f = fakeClient([], false);
    expect(await applicationsStore(f.client).retry("a1", "approved")).toBe(
      "signed-out",
    );
    expect(f.calls).toEqual([]);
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
