// FR-ANL-2 one-tap outcome marking: which applications can be marked, the
// three choices, and the list after a save. Fictional jobs.
import { describe, expect, test } from "vitest";
import {
  LIST_STATUSES,
  OUTCOME_CHOICES,
  buildApplications,
  withOutcome,
} from "../src/lib/applications";
import { app, job } from "./applications-fixtures";

describe("FR-ANL-2 outcome marking rules", () => {
  test("FR-ANL-2 the three choices are Interview, Rejected and No reply", () => {
    expect(OUTCOME_CHOICES).toEqual([
      { value: "interview", label: "Interview" },
      { value: "reject", label: "Rejected" },
      { value: "ghosted", label: "No reply" },
    ]);
  });

  test("FR-ANL-2 only submitted applications can be marked", () => {
    const items = buildApplications(
      LIST_STATUSES.map((status, i) =>
        app(`a${i}`, job(`j${i}`, { title: `Job ${status}` }), status),
      ),
    );
    expect(
      Object.fromEntries(items.map((i) => [i.status, i.canMarkOutcome])),
    ).toEqual({
      pending_approval: false,
      tailoring: false,
      approved: false,
      submitting: false,
      submitted: true,
      failed: false,
      expired: false,
    });
  });

  test("FR-ANL-2 withOutcome changes only that application, and can change it again", () => {
    const items = buildApplications([
      app("a1", job("j1"), "submitted", {
        submitted_at: "2026-12-06T15:00:00Z",
      }),
      app("a2", job("j2"), "submitted", {
        submitted_at: "2026-12-05T15:00:00Z",
        outcome: "reject",
      }),
    ]);
    const once = withOutcome(items, "a1", "interview");
    expect(
      once.map((i) => [i.applicationId, i.outcome, i.outcomeValue]),
    ).toEqual([
      ["a1", "Interview", "interview"],
      ["a2", "Rejected", "reject"],
    ]);
    const again = withOutcome(once, "a1", "ghosted");
    expect(again[0]).toMatchObject({
      outcome: "No reply",
      outcomeValue: "ghosted",
    });
    // The input list is left as it was.
    expect(items[0]?.outcomeValue).toBeNull();
  });

  test("FR-ANL-2 withOutcome ignores an unknown application", () => {
    const items = buildApplications([app("a1", job("j1"), "submitted")]);
    expect(withOutcome(items, "nope", "interview")).toEqual(items);
  });
});
