// FR-ONB-2 (#105): the demo seed must mark setup as finished in the value the
// app reads as finished, or the seeded student is sent to /setup and /feed keeps
// redirecting back.
import { describe, expect, test } from "vitest";
import { buildSeed } from "../../../supabase/seed/seed-data";
import { SETUP_DONE, parseProgress, startPath } from "../src/lib/setup";

describe("FR-ONB-2 demo seed setup step", () => {
  const seeded = buildSeed(new Date("2026-12-15T12:00:00Z")).user.setup_step;

  test("FR-ONB-2 the seeded setup step reads as setup finished", () => {
    expect(parseProgress(seeded)).toBe(SETUP_DONE);
  });

  test("FR-ONB-2 the signed-in demo student opens on the feed", () => {
    expect(startPath(true, parseProgress(seeded))).toBe("/feed");
  });
});
