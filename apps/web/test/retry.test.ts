// FR-APR-8 Retry on a failed application: a failed submit (it was approved)
// goes back to approved until the deadline; a failed generation goes back to
// tailoring. Fictional jobs.
import { describe, expect, test } from "vitest";
import {
  LIST_STATUSES,
  STATUS_LABELS,
  buildApplications,
  withRetry,
} from "../src/lib/applications";
import { app, job } from "./applications-fixtures";

const NOW = new Date("2026-12-15T12:00:00Z");
const APPROVED = { approved_at: "2026-12-10T15:00:00Z" };
const retryTo = (row: Record<string, unknown>) =>
  buildApplications([row], NOW)[0]?.retryTo;

describe("FR-APR-8 retryTo", () => {
  test("FR-APR-8 a failed submit retries into approved", () => {
    expect(retryTo(app("a1", job("j1"), "failed", APPROVED))).toBe("approved");
  });

  test("FR-APR-8 a failed generation retries into tailoring", () => {
    expect(retryTo(app("a1", job("j1"), "failed"))).toBe("tailoring");
  });

  test("FR-APR-8 after the deadline a failed submit can't be retried", () => {
    expect(
      retryTo(
        app(
          "a1",
          job("j1", { deadline: "2026-12-15T11:59:59Z" }),
          "failed",
          APPROVED,
        ),
      ),
    ).toBeNull();
    // The deadline itself still counts as in time, like the status guard.
    expect(
      retryTo(
        app(
          "a1",
          job("j1", { deadline: "2026-12-15T12:00:00Z" }),
          "failed",
          APPROVED,
        ),
      ),
    ).toBe("approved");
  });

  test("FR-APR-8 a failed generation can be retried after the deadline (as the guard allows)", () => {
    expect(
      retryTo(
        app("a1", job("j1", { deadline: "2026-12-01T00:00:00Z" }), "failed"),
      ),
    ).toBe("tailoring");
  });

  test("FR-APR-8 only failed applications get Retry", () => {
    const items = buildApplications(
      LIST_STATUSES.map((status, i) =>
        app(`a${i}`, job(`j${i}`), status, APPROVED),
      ),
      NOW,
    );
    expect(Object.fromEntries(items.map((i) => [i.status, i.retryTo]))).toEqual(
      {
        pending_approval: null,
        tailoring: null,
        approved: null,
        submitting: null,
        submitted: null,
        failed: "approved",
        expired: null,
      },
    );
  });
});

describe("FR-APR-8 withRetry", () => {
  const items = buildApplications(
    [
      app("a1", job("j1"), "failed", {
        ...APPROVED,
        failure_reason: "NUworks session expired",
      }),
      app("a2", job("j2"), "failed", { failure_reason: "Fabrication check" }),
    ],
    NOW,
  );

  test("FR-APR-8 moves only that row on and clears its reason and Retry", () => {
    const after = withRetry(items, "a1", "approved");
    expect(after.find((i) => i.applicationId === "a1")).toMatchObject({
      status: "approved",
      statusLabel: STATUS_LABELS.approved,
      failureReason: null,
      retryTo: null,
    });
    expect(after.find((i) => i.applicationId === "a2")).toEqual(
      items.find((i) => i.applicationId === "a2"),
    );
    expect(withRetry(items, "a2", "tailoring")[1]).toMatchObject({
      status: "tailoring",
      statusLabel: STATUS_LABELS.tailoring,
    });
  });

  test("FR-APR-8 an unknown application changes nothing", () => {
    expect(withRetry(items, "nope", "approved")).toEqual(items);
  });
});
