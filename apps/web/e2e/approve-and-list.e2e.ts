import { test } from "@playwright/test";

// Blocked on Kunal's screens. Un-skip each one when its PR merges, and fill it in
// against the I2 seed data (#53: one application per status).
const blocked = (issue: string) => ({
  type: "blocked",
  description: `needs ${issue} merged`,
});

test.skip(
  "approve: open a pending_approval application and tap Approve (FR-APR-3)",
  { annotation: blocked("W4 #58 review screen with Approve") },
  async () => {},
);

test.skip(
  "feed: seeded matches show with title, employer and score (FR-APR-2)",
  { annotation: blocked("W3 #57 feed") },
  async () => {},
);

test.skip(
  "list: the approved application shows in the applications list (FR-ANL-1)",
  { annotation: blocked("W5 #59 applications list") },
  async () => {},
);
