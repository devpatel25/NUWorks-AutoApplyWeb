// FR-APR-5 status transition rules (with the FR-APR-7 deadline guard).
// Source: foundation plan Task 2, Global Constraints transition table, Review Focus 2 and 4.
import { expect, test } from "vitest";
import fc from "fast-check";
import {
  APPLICATION_STATUSES,
  canTransition,
  TRANSITIONS,
  type Actor,
  type ApplicationStatus,
} from "../src/status";

const ctx = { approvedAt: null, deadlinePassed: false, manualReason: null };
const ACTORS: readonly Actor[] = ["web", "agent", "system"];

const EXPECTED: readonly string[] = [
  "web:new_match->tailoring",
  "web:new_match->skipped",
  "web:pending_approval->tailoring",
  "web:pending_approval->approved",
  "web:pending_approval->skipped",
  "web:failed->approved",
  "web:failed->tailoring",
  "web:skipped->new_match",
  "agent:tailoring->pending_approval",
  "agent:tailoring->failed",
  "agent:approved->submitting",
  "agent:submitting->submitted",
  "agent:submitting->failed",
  "system:new_match->expired",
  "system:tailoring->expired",
  "system:pending_approval->expired",
  "system:failed->expired",
];
const key = (t: {
  actor: Actor;
  from: ApplicationStatus;
  to: ApplicationStatus;
}): string => `${t.actor}:${t.from}->${t.to}`;

const arbCtx = fc.record({
  approvedAt: fc.option(fc.constant("2026-12-10T00:00:00Z"), { nil: null }),
  deadlinePassed: fc.boolean(),
  manualReason: fc.option(fc.string(), { nil: null }),
});

// --- enum ---
test("FR-APR-5 APPLICATION_STATUSES has the 9 plan values", () =>
  expect([...APPLICATION_STATUSES].sort()).toEqual(
    [
      "new_match",
      "tailoring",
      "pending_approval",
      "approved",
      "submitting",
      "submitted",
      "failed",
      "skipped",
      "expired",
    ].sort(),
  ));

// --- table (Review Focus 4) ---
test("FR-APR-5 table has exactly 17 transitions", () =>
  expect(TRANSITIONS).toHaveLength(17));
test("FR-APR-5 table equals the Global Constraints set exactly", () => {
  const actual = TRANSITIONS.map(key);
  expect(new Set(actual).size).toBe(actual.length); // no duplicates
  expect([...actual].sort()).toEqual([...EXPECTED].sort());
});

// Every allowed row must pass with a context that satisfies its guard, so dropping any row fails here.
test("FR-APR-5 every TRANSITIONS row is allowed with a valid context", () => {
  for (const t of TRANSITIONS) {
    const valid = {
      ...ctx,
      deadlinePassed: t.to === "expired",
      approvedAt:
        t.from === "failed" && t.to === "approved"
          ? "2026-12-10T00:00:00Z"
          : null,
    };
    expect(canTransition(t.actor, t.from, t.to, valid), key(t)).toBe(true);
  }
});

// --- plan Task 2 Step 1 examples ---
test("FR-APR-5 web can Tailor a new match", () =>
  expect(canTransition("web", "new_match", "tailoring", ctx)).toBe(true));
test("FR-APR-5 web cannot Tailor a manual-only job", () =>
  expect(
    canTransition("web", "new_match", "tailoring", {
      ...ctx,
      manualReason: "needs references",
    }),
  ).toBe(false));
test("FR-APR-5 web cannot mark submitted", () =>
  expect(canTransition("web", "submitting", "submitted", ctx)).toBe(false));
test("FR-APR-5 agent cannot approve", () =>
  expect(canTransition("agent", "pending_approval", "approved", ctx)).toBe(
    false,
  ));
test("FR-APR-5 Retry after submit failure goes to approved", () =>
  expect(
    canTransition("web", "failed", "approved", {
      ...ctx,
      approvedAt: "2026-12-10T00:00:00Z",
    }),
  ).toBe(true));
test("FR-APR-5 Review Focus 2: Retry after tailoring failure cannot go to approved", () =>
  expect(canTransition("web", "failed", "approved", ctx)).toBe(false));
test("FR-APR-5 Retry after tailoring failure goes to tailoring", () =>
  expect(canTransition("web", "failed", "tailoring", ctx)).toBe(true));
test("FR-APR-5 Retry after submit failure cannot go back to tailoring", () =>
  expect(
    canTransition("web", "failed", "tailoring", {
      ...ctx,
      approvedAt: "2026-12-10T00:00:00Z",
    }),
  ).toBe(false));
test("FR-APR-7 cannot approve past deadline", () =>
  expect(
    canTransition("web", "pending_approval", "approved", {
      ...ctx,
      deadlinePassed: true,
    }),
  ).toBe(false));
test("FR-APR-7 Retry into approved is blocked past deadline", () =>
  expect(
    canTransition("web", "failed", "approved", {
      ...ctx,
      approvedAt: "2026-12-10T00:00:00Z",
      deadlinePassed: true,
    }),
  ).toBe(false));
test("FR-APR-7 system cannot expire an approved job", () =>
  expect(
    canTransition("system", "approved", "expired", {
      ...ctx,
      deadlinePassed: true,
    }),
  ).toBe(false));
test("FR-APR-7 system expires pending_approval only once the deadline passed", () => {
  expect(
    canTransition("system", "pending_approval", "expired", {
      ...ctx,
      deadlinePassed: true,
    }),
  ).toBe(true);
  expect(canTransition("system", "pending_approval", "expired", ctx)).toBe(
    false,
  );
});
test("FR-APR-2 web restores a skipped job before the deadline", () =>
  expect(canTransition("web", "skipped", "new_match", ctx)).toBe(true));
test("FR-APR-2 web cannot restore a skipped job past the deadline", () =>
  expect(
    canTransition("web", "skipped", "new_match", {
      ...ctx,
      deadlinePassed: true,
    }),
  ).toBe(false));
test("FR-APR-5 only web can restore a skipped job", () => {
  expect(canTransition("agent", "skipped", "new_match", ctx)).toBe(false);
  expect(canTransition("system", "skipped", "new_match", ctx)).toBe(false);
});
test("FR-APR-7 system expires a failed job once the deadline passed, whatever approvedAt", () => {
  for (const approvedAt of [null, "2026-12-10T00:00:00Z"]) {
    expect(
      canTransition("system", "failed", "expired", {
        ...ctx,
        approvedAt,
        deadlinePassed: true,
      }),
    ).toBe(true);
    expect(
      canTransition("system", "failed", "expired", { ...ctx, approvedAt }),
    ).toBe(false);
  }
});
test("FR-APR-5 agent moves need no ctx", () => {
  expect(canTransition("agent", "tailoring", "pending_approval", ctx)).toBe(
    true,
  );
  expect(
    canTransition("agent", "submitting", "failed", {
      ...ctx,
      deadlinePassed: true,
    }),
  ).toBe(true);
});

// --- properties ---
const arbActor = fc.constantFrom(...ACTORS);
const arbStatus = fc.constantFrom(...APPLICATION_STATUSES);

test("FR-APR-5 property: submitted and expired are terminal", () =>
  fc.assert(
    fc.property(
      arbActor,
      fc.constantFrom<ApplicationStatus>("submitted", "expired"),
      arbStatus,
      arbCtx,
      (actor, from, to, c) => !canTransition(actor, from, to, c),
    ),
  ));

test("FR-APR-2 property: skipped only leaves via web restore to new_match", () =>
  fc.assert(
    fc.property(arbActor, arbStatus, arbCtx, (actor, to, c) =>
      canTransition(actor, "skipped", to, c)
        ? actor === "web" && to === "new_match" && !c.deadlinePassed
        : true,
    ),
  ));

test("FR-APR-5 property: allowed implies a matching TRANSITIONS entry", () =>
  fc.assert(
    fc.property(
      arbActor,
      arbStatus,
      arbStatus,
      arbCtx,
      (actor, from, to, c) => {
        if (!canTransition(actor, from, to, c)) return true;
        return TRANSITIONS.some(
          (t) => t.actor === actor && t.from === from && t.to === to,
        );
      },
    ),
  ));

test("FR-APR-7 property: no non-system move into approved once deadline passed", () =>
  fc.assert(
    fc.property(arbActor, arbStatus, arbCtx, (actor, from, c) =>
      actor === "system"
        ? true
        : !canTransition(actor, from, "approved", {
            ...c,
            deadlinePassed: true,
          }),
    ),
  ));
