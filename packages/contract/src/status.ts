// FR-APR-5 application status machine (FR-APR-7 deadline guard included).
// Mirrors the foundation plan's Global Constraints table; Task 5 enforces the same table in Postgres.

export const APPLICATION_STATUSES = [
  "new_match",
  "tailoring",
  "pending_approval",
  "approved",
  "submitting",
  "submitted",
  "failed",
  "skipped",
  "expired",
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
export type Actor = "web" | "agent" | "system";

export interface Transition {
  actor: Actor;
  from: ApplicationStatus;
  to: ApplicationStatus;
}

export interface TransitionContext {
  approvedAt: string | null;
  deadlinePassed: boolean;
  manualReason: string | null;
}

// Statuses the daily cron may expire once the deadline passed: not yet approved,
// or a failed run that can no longer be retried into approved (FR-APR-7).
const EXPIRABLE = [
  "new_match",
  "tailoring",
  "pending_approval",
  "failed",
] as const;

export const TRANSITIONS = [
  // web: Tailor, Skip, Restore, Redo/Edit, Approve, Retry
  { actor: "web", from: "new_match", to: "tailoring" },
  { actor: "web", from: "new_match", to: "skipped" },
  { actor: "web", from: "pending_approval", to: "tailoring" },
  { actor: "web", from: "pending_approval", to: "approved" },
  { actor: "web", from: "pending_approval", to: "skipped" },
  { actor: "web", from: "failed", to: "approved" },
  { actor: "web", from: "failed", to: "tailoring" },
  { actor: "web", from: "skipped", to: "new_match" },
  // agent
  { actor: "agent", from: "tailoring", to: "pending_approval" },
  { actor: "agent", from: "tailoring", to: "failed" },
  { actor: "agent", from: "approved", to: "submitting" },
  { actor: "agent", from: "submitting", to: "submitted" },
  { actor: "agent", from: "submitting", to: "failed" },
  // system: daily cron expiry
  ...EXPIRABLE.map(
    (from) => ({ actor: "system", from, to: "expired" }) as const,
  ),
] as const satisfies readonly Transition[];

/** Pure check: is `actor` allowed to move an application from `from` to `to` given `ctx`? */
export function canTransition(
  actor: Actor,
  from: ApplicationStatus,
  to: ApplicationStatus,
  ctx: TransitionContext,
): boolean {
  const inTable = TRANSITIONS.some(
    (t) => t.actor === actor && t.from === from && t.to === to,
  );
  if (!inTable) return false;

  // FR-APR-7: nothing moves into approved after the deadline (includes Retry).
  // Only web rows target approved, so no actor check is needed.
  if (to === "approved" && ctx.deadlinePassed) return false;
  if (to === "expired") return ctx.deadlinePassed;
  // FR-APR-2: a skipped job can be restored until the deadline.
  if (from === "skipped" && to === "new_match") return !ctx.deadlinePassed;
  // Manual-only postings show "Open on NUworks" instead of Tailor (FR-TLR-10).
  if (from === "new_match" && to === "tailoring")
    return ctx.manualReason === null;
  // Retry: a failed submit (was approved) goes back to approved; a failed generation goes to tailoring.
  if (from === "failed" && to === "approved") return ctx.approvedAt !== null;
  if (from === "failed" && to === "tailoring") return ctx.approvedAt === null;
  return true;
}
