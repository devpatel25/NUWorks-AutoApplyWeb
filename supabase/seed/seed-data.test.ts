// FR-ONB-2 (demo data for the deployed app): seed content is fictional and covers every
// application status and outcome. Pure data, no database.
import { JobsUploadRequest, Profile } from "@nuworks/contract";
import { describe, expect, it } from "vitest";
import { buildSeed } from "./seed-data.ts";

const NOW = new Date("2026-12-13T15:00:00Z");
const STATUSES = [
  "new_match",
  "tailoring",
  "pending_approval",
  "approved",
  "submitting",
  "submitted",
  "failed",
  "skipped",
  "expired",
];
const OUTCOMES = ["interview", "reject", "ghosted"];

describe("buildSeed", () => {
  const seed = buildSeed(NOW);

  it("covers every application status", () => {
    expect(new Set(seed.applications.map((a) => a.status))).toEqual(
      new Set(STATUSES),
    );
  });

  it("covers every outcome, on submitted applications only", () => {
    const withOutcome = seed.applications.filter((a) => a.outcome);
    expect(new Set(withOutcome.map((a) => a.outcome))).toEqual(
      new Set(OUTCOMES),
    );
    expect(withOutcome.every((a) => a.status === "submitted")).toBe(true);
  });

  it("includes a submitted application with no outcome yet", () => {
    expect(
      seed.applications.some((a) => a.status === "submitted" && !a.outcome),
    ).toBe(true);
  });

  it("has one application per job and unique NUworks ids", () => {
    const jobIds = seed.jobs.map((j) => j.id);
    expect(new Set(jobIds).size).toBe(jobIds.length);
    expect(seed.applications.map((a) => a.job_id).sort()).toEqual(
      [...jobIds].sort(),
    );
    const nw = seed.jobs.map((j) => j.nuworks_job_id);
    expect(new Set(nw).size).toBe(nw.length);
  });

  it("jobs pass the agent contract (hex id, NUworks https url)", () => {
    for (let i = 0; i < seed.jobs.length; i += 5) {
      const jobs = seed.jobs.slice(i, i + 5).map((j) => {
        const { id, ...rest } = j;
        void id;
        return rest;
      });
      expect(() =>
        JobsUploadRequest.parse({ jobs, silent: true }),
      ).not.toThrow();
    }
  });

  it("profile passes the shared Profile schema and uses the demo email", () => {
    expect(() => Profile.parse(seed.profile)).not.toThrow();
    expect(seed.user.email).toMatch(/@northeastern\.edu$/);
    expect(seed.profile.contact.email).toBe(seed.user.email);
  });

  it("keeps status columns consistent with the status machine", () => {
    for (const a of seed.applications) {
      const approved = ["approved", "submitting", "submitted"].includes(
        a.status,
      );
      if (approved) {
        expect(a.approved_at).not.toBeNull();
        expect(a.approved_versions).not.toBeNull();
      }
      expect(a.submitted_at === null).toBe(a.status !== "submitted");
      expect(a.failure_reason === null).toBe(a.status !== "failed");
    }
  });

  it("marks every employer and the student as fictional (no real names)", () => {
    expect(seed.jobs.every((j) => /\(fictional\)$/.test(j.employer))).toBe(
      true,
    );
    expect(seed.user.email).toMatch(/^demo\./);
  });

  it("uses an email override everywhere and keeps the fixed user id", () => {
    const o = buildSeed(NOW, "pat.el@northeastern.edu");
    expect(o.user.id).toBe(seed.user.id);
    expect(o.user.email).toBe("pat.el@northeastern.edu");
    expect(o.profile.contact.email).toBe("pat.el@northeastern.edu");
    const json = JSON.stringify(o);
    expect(json).not.toContain("demo.student@northeastern.edu");
  });

  it("is deterministic for a given clock", () => {
    expect(buildSeed(NOW)).toEqual(seed);
  });

  it("puts expired and overdue deadlines in the past, open ones in the future", () => {
    for (const a of seed.applications) {
      const job = seed.jobs.find((j) => j.id === a.job_id)!;
      if (a.status === "expired")
        expect(new Date(job.deadline!).getTime()).toBeLessThan(NOW.getTime());
      if (["new_match", "tailoring", "pending_approval"].includes(a.status))
        expect(new Date(job.deadline!).getTime()).toBeGreaterThan(
          NOW.getTime(),
        );
    }
  });
});
