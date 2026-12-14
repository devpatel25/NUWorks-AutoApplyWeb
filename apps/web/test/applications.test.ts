// FR-ANL-1 the applications list rules: which rows show, their order, plain
// status words, dates in Boston time, and the status filter.
import { describe, expect, test } from "vitest";
import {
  LIST_STATUSES,
  STATUS_LABELS,
  buildApplications,
  filterApplications,
  formatDay,
  statusOptions,
} from "../src/lib/applications";
import { app, job } from "./applications-fixtures";

const JOBS = [
  job("j1", { title: "Robotics Co-op" }),
  job("j2", { title: "Data Co-op", employer: "Fictional Data LLC" }),
  job("j3", { title: "Web Co-op" }),
  job("j4", { title: "Feed Only" }),
];

describe("FR-ANL-1 buildApplications", () => {
  test("FR-ANL-1 shows applications past the feed, newest change first", () => {
    const items = buildApplications(JOBS, [
      app("a1", "j1", "submitted", { updated_at: "2026-12-06T15:00:00Z" }),
      app("a2", "j2", "pending_approval", {
        updated_at: "2026-12-07T15:00:00Z",
      }),
      app("a3", "j3", "tailoring", { updated_at: "2026-12-05T15:00:00Z" }),
      app("a4", "j4", "new_match"),
      app("a5", "j4", "skipped"),
    ]);
    expect(items.map((i) => i.title)).toEqual([
      "Data Co-op",
      "Robotics Co-op",
      "Web Co-op",
    ]);
    expect(items[0]).toMatchObject({
      applicationId: "a2",
      status: "pending_approval",
      statusLabel: "Waiting for your approval",
      employer: "Fictional Data LLC",
    });
  });

  test("FR-ANL-1 same change time is sorted by title", () => {
    const items = buildApplications(JOBS, [
      app("a3", "j3", "failed", { failure_reason: "x" }),
      app("a1", "j1", "expired"),
    ]);
    expect(items.map((i) => i.title)).toEqual(["Robotics Co-op", "Web Co-op"]);
  });

  test("FR-ANL-1 lists the dates that happened, in Boston time", () => {
    const [item] = buildApplications(JOBS, [
      app("a1", "j1", "submitted", {
        approved_at: "2026-12-05T15:00:00Z",
        submitted_at: "2026-12-06T15:00:00Z",
      }),
    ]);
    expect(item?.dates).toEqual([
      "Found Dec 3",
      "Approved Dec 5",
      "Submitted Dec 6",
    ]);
    const [fresh] = buildApplications(JOBS, [app("a3", "j3", "tailoring")]);
    expect(fresh?.dates).toEqual(["Found Dec 3"]);
  });

  test("FR-ANL-1 the failure reason shows only on failed applications", () => {
    const items = buildApplications(JOBS, [
      app("a1", "j1", "failed", { failure_reason: "NUworks session expired" }),
      app("a2", "j2", "approved", { failure_reason: "old reason" }),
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
    const [item] = buildApplications(JOBS, [
      app("a1", "j1", "submitted", { outcome }),
    ]);
    expect(item?.outcome).toBe(label);
  });

  test("FR-ANL-1 rows that don't parse or have no job are left out", () => {
    const items = buildApplications(
      [...JOBS, { id: "bad" }],
      [
        app("a1", "j1", "submitted"),
        app("a2", "missing-job", "submitted"),
        app("a3", "bad", "submitted"),
        { id: "a4", status: "submitted" },
        app("a5", "j2", "not_a_status"),
      ],
    );
    expect(items.map((i) => i.applicationId)).toEqual(["a1"]);
  });

  test("FR-ANL-1 every list status has a plain label", () => {
    for (const s of LIST_STATUSES) expect(STATUS_LABELS[s]).toBeTruthy();
    expect(LIST_STATUSES).not.toContain("new_match");
    expect(LIST_STATUSES).not.toContain("skipped");
  });
});

describe("FR-ANL-1 filter", () => {
  const items = buildApplications(JOBS, [
    app("a1", "j1", "submitted"),
    app("a2", "j2", "submitted"),
    app("a3", "j3", "failed", { failure_reason: "x" }),
  ]);

  test("FR-ANL-1 all shows everything; a status shows only that status", () => {
    expect(filterApplications(items, "all")).toHaveLength(3);
    expect(
      filterApplications(items, "submitted").map((i) => i.applicationId),
    ).toEqual(["a2", "a1"]);
    expect(filterApplications(items, "expired")).toEqual([]);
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
