// The web app consumes the status rules by package name, as the foundation plan intends.
import { expect, test } from "vitest";
import { canTransition } from "@nuworks/contract";

test("FR-APR-5 apps/web imports @nuworks/contract by name", () => {
  expect(
    canTransition("web", "pending_approval", "approved", {
      approvedAt: null,
      deadlinePassed: false,
      manualReason: null,
    }),
  ).toBe(true);
});
