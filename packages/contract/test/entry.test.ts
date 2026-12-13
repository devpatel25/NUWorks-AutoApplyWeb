// The package entry point resolves by name, as another workspace package would import it.
import { expect, test } from "vitest";
import {
  APPLICATION_STATUSES,
  canTransition,
  TRANSITIONS,
} from "@nuworks/contract";

test("FR-APR-5 @nuworks/contract re-exports the status rules", () => {
  expect(APPLICATION_STATUSES).toContain("new_match");
  expect(TRANSITIONS.length).toBeGreaterThan(0);
  expect(
    canTransition("web", "new_match", "tailoring", {
      approvedAt: null,
      deadlinePassed: false,
      manualReason: null,
    }),
  ).toBe(true);
});

test("FR-AGT-3 @nuworks/contract re-exports the agent v1 schemas", async () => {
  const contract: Record<string, unknown> = await import("@nuworks/contract");
  expect(contract).toHaveProperty("PairRequest");
  expect(contract).toHaveProperty("JobsUploadRequest");
});

test("FR-TLR-1 @nuworks/contract re-exports the profile schemas", async () => {
  const contract: Record<string, unknown> = await import("@nuworks/contract");
  expect(contract).toHaveProperty("Profile");
  expect(contract).toHaveProperty("ManualProject");
  const { Profile } = await import("@nuworks/contract");
  expect(Profile.safeParse({}).success).toBe(false);
});
