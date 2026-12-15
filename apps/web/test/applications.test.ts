// FR-ANL-1 the applications list rules: which rows show, their order, plain
// status words, dates in Boston time, and the status filter.
import { describe, expect, test } from "vitest";
import {
  LIST_STATUSES,
  STATUS_LABELS,
  buildApplications,
  filterApplications,
  type OutcomeFilter,
  type StatusFilter,
  formatDay,
  isOutcomeFilter,
  isStatusFilter,
  outcomeOptions,
  statusOptions,
} from "../src/lib/applications";
import { app, job } from "./applications-fixtures";

const J1 = job("j1", { title: "Robotics Co-op" });
const J2 = job("j2", {
  title: "Data Co-op",
  employer: "Fictional Data LLC",
});
const J3 = job("j3", { title: "Web Co-op" });
const J4 = job("j4", { title: "Feed Only" });

describe("FR-ANL-1 buildApplications", () => {
  test("FR-ANL-1 shows applications past the feed, newest activity first", () => {
    const items = buildApplications([
      app("a1", J1, "submitted", { submitted_at: "2026-12-06T15:00:00Z" }),
      app("a2", J2, "approved", { approved_at: "2026-12-07T15:00:00Z" }),
      // Only found (Dec 3 in the fixture), so it sorts last.
      app("a3", J3, "tailoring"),
      app("a4", J4, "new_match"),
      app("a5", J4, "skipped"),
    ]);
    expect(items.map((i) => i.title)).toEqual([
      "Data Co-op",
      "Robotics Co-op",
      "Web Co-op",
    ]);
    expect(items[0]).toMatchObject({
      applicationId: "a2",
      status: "approved",
      statusLabel: "Approved, waiting to submit",
      employer: "Fictional Data LLC",
    });
  });

  test("FR-ANL-1 order ignores updated_at, which status moves never bump", () => {
    const items = buildApplications([
      app("a1", J1, "submitted", {
        submitted_at: "2026-12-09T15:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      }),
      app("a2", J2, "tailoring", { updated_at: "2026-12-10T00:00:00Z" }),
    ]);
    expect(items.map((i) => i.title)).toEqual(["Robotics Co-op", "Data Co-op"]);
  });

  test("FR-ANL-1 same activity time is sorted by title", () => {
    const items = buildApplications([
      app("a3", J3, "failed", { failure_reason: "x" }),
      app("a1", J1, "expired"),
    ]);
    expect(items.map((i) => i.title)).toEqual(["Robotics Co-op", "Web Co-op"]);
  });

  test("FR-ANL-1 lists the dates that happened, in Boston time", () => {
    const [item] = buildApplications([
      app("a1", J1, "submitted", {
        approved_at: "2026-12-05T15:00:00Z",
        submitted_at: "2026-12-06T15:00:00Z",
      }),
    ]);
    expect(item?.dates).toEqual([
      "Found Dec 3",
      "Approved Dec 5",
      "Submitted Dec 6",
    ]);
    const [fresh] = buildApplications([app("a3", J3, "tailoring")]);
    expect(fresh?.dates).toEqual(["Found Dec 3"]);
  });

  test("FR-ANL-1 the failure reason shows only on failed applications", () => {
    const items = buildApplications([
      app("a1", J1, "failed", { failure_reason: "NUworks session expired" }),
      app("a2", J2, "approved", { failure_reason: "old reason" }),
    ]);
    const byId = new Map(items.map((i) => [i.applicationId, i]));
    expect(byId.get("a1")?.failureReason).toBe("NUworks session expired");
    expect(byId.get("a2")?.failureReason).toBeNull();
  });

  test.each([
    ["interview", "Interview"],
    ["reject", "Rejected"],
    ["ghosted", "No reply"],
    [null, null],
  ])("FR-ANL-1 outcome %s shows as %s", (outcome, label) => {
    const [item] = buildApplications([
      app("a1", J1, "submitted", { outcome }),
    ]);
    expect(item?.outcome).toBe(label);
  });

  test("FR-ANL-1 rows that don't parse or have no job are left out, silently", () => {
    const items = buildApplications([
      app("a1", J1, "submitted"),
      app("a2", null, "submitted"),
      app("a3", { id: "bad" }, "submitted"),
      { id: "a4", status: "submitted" },
      app("a5", J2, "not_a_status"),
    ]);
    expect(items.map((i) => i.applicationId)).toEqual(["a1"]);
    // The count the filter shows matches what is listed.
    expect(statusOptions(items)[0]).toEqual({ value: "all", label: "All (1)" });
  });

  test("FR-ANL-1 every list status has a plain label", () => {
    for (const s of LIST_STATUSES) expect(STATUS_LABELS[s]).toBeTruthy();
    expect(LIST_STATUSES).not.toContain("new_match");
    expect(LIST_STATUSES).not.toContain("skipped");
  });
});

describe("FR-ANL-1 filter", () => {
  const items = buildApplications([
    app("a1", J1, "submitted", {
      submitted_at: "2026-12-06T15:00:00Z",
      outcome: "interview",
    }),
    app("a2", J2, "submitted", {
      submitted_at: "2026-12-07T15:00:00Z",
      outcome: "ghosted",
    }),
    app("a3", J3, "failed", { failure_reason: "x" }),
  ]);

  test("FR-ANL-1 all shows everything; a status shows only that status", () => {
    expect(filterApplications(items, "all")).toHaveLength(3);
    expect(
      filterApplications(items, "submitted").map((i) => i.applicationId),
    ).toEqual(["a2", "a1"]);
    expect(filterApplications(items, "expired")).toEqual([]);
  });

  test("FR-ANL-1 the outcome filter combines with the status filter", () => {
    const ids = (status: StatusFilter, outcome: OutcomeFilter) =>
      filterApplications(items, status, outcome).map((i) => i.applicationId);
    expect(ids("all", "interview")).toEqual(["a1"]);
    expect(ids("submitted", "ghosted")).toEqual(["a2"]);
    expect(ids("failed", "interview")).toEqual([]);
    expect(ids("all", "all")).toHaveLength(3);
    expect(ids("submitted", "all")).toEqual(["a2", "a1"]);
  });

  test("FR-ANL-1 the outcome options count each outcome", () => {
    expect(outcomeOptions(items)).toEqual([
      { value: "all", label: "All outcomes" },
      { value: "interview", label: "Interview (1)" },
      { value: "reject", label: "Rejected (0)" },
      { value: "ghosted", label: "No reply (1)" },
    ]);
  });

  test("FR-ANL-1 only real statuses and outcomes pass the guards", () => {
    expect(isStatusFilter("all")).toBe(true);
    expect(isStatusFilter("failed")).toBe(true);
    expect(isStatusFilter("new_match")).toBe(false);
    expect(isOutcomeFilter("reject")).toBe(true);
    expect(isOutcomeFilter("all")).toBe(true);
    expect(isOutcomeFilter("nope")).toBe(false);
  });

  test("FR-ANL-1 the filter options count each status, in list order", () => {
    expect(statusOptions(items)).toEqual([
      { value: "all", label: "All (3)" },
      { value: "pending_approval", label: "Waiting for your approval (0)" },
      { value: "tailoring", label: "Preparing documents (0)" },
      { value: "approved", label: "Approved, waiting to submit (0)" },
      { value: "submitting", label: "Submitting (0)" },
      { value: "submitted", label: "Submitted (2)" },
      { value: "failed", label: "Failed (1)" },
      { value: "expired", label: "Expired (0)" },
    ]);
  });
});

describe("FR-ANL-1 formatDay", () => {
  test("FR-ANL-1 a day in Boston time, or null", () => {
    expect(formatDay("2026-12-04T03:00:00Z")).toBe("Dec 3");
    expect(formatDay("not a date")).toBeNull();
    expect(formatDay(null)).toBeNull();
  });
});
