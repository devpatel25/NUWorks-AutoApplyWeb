// FR-ANL-5 the breakdown rules: submitted applications grouped by employer,
// role type (from words in the title) and week (Monday start, Eastern time).
// Fictional employers and titles.
import { describe, expect, test } from "vitest";
import { breakdown, roleType } from "../src/lib/analytics-breakdown";

const row = (
  submitted_at: string,
  outcome: string | null,
  employer = "Acme Robotics",
  title = "Software Engineer Co-op",
) => ({
  status: "submitted",
  submitted_at,
  outcome,
  jobs: { first_seen_at: "2026-12-01T00:00:00Z", employer, title },
});

describe("FR-ANL-5 roleType", () => {
  test.each([
    ["Software Engineer Co-op", "Software"],
    ["Full-Stack Web Developer", "Software"],
    ["Data Analyst Co-op", "Data"],
    ["Machine Learning Intern", "Data"],
    ["Cybersecurity Co-op", "Security"],
    ["Embedded Hardware Co-op", "Hardware"],
    ["Mechanical Engineering Co-op", "Hardware"],
    ["UX Design Co-op", "Product and design"],
    ["Product Manager Co-op", "Product and design"],
    ["Research Assistant", "Research"],
    ["Marketing Co-op", "Other"],
    ["", "Other"],
  ])("FR-ANL-5 %j is %s", (title, type) => {
    expect(roleType(title)).toBe(type);
  });

  test("FR-ANL-5 the first matching type wins, and whole words only", () => {
    expect(roleType("Data Platform Software Engineer")).toBe("Software");
    expect(roleType("Webinar Coordinator")).toBe("Other");
    expect(roleType("SOFTWARE QA CO-OP")).toBe("Software");
  });
});

describe("FR-ANL-5 breakdown", () => {
  const rows = [
    row("2026-12-01T15:00:00Z", "interview", "Acme Robotics"),
    row("2026-12-02T15:00:00Z", "reject", "Acme Robotics"),
    row("2026-12-03T15:00:00Z", null, "Birch Health", "Data Analyst Co-op"),
    row("2026-12-09T15:00:00Z", "interview", "Cobalt Labs", "UX Design Co-op"),
  ];

  test("FR-ANL-5 by employer counts submitted and interviews, biggest first", () => {
    expect(breakdown(rows, "employer")).toEqual([
      { label: "Acme Robotics", submitted: 2, interviews: 1 },
      { label: "Birch Health", submitted: 1, interviews: 0 },
      { label: "Cobalt Labs", submitted: 1, interviews: 1 },
    ]);
  });

  test("FR-ANL-5 by role type uses the title rule", () => {
    expect(breakdown(rows, "role")).toEqual([
      { label: "Software", submitted: 2, interviews: 1 },
      { label: "Data", submitted: 1, interviews: 0 },
      { label: "Product and design", submitted: 1, interviews: 1 },
    ]);
  });

  test("FR-ANL-5 by week starts on Monday in Eastern time, newest first", () => {
    // Dec 7 2026 is a Monday. Sunday Dec 6 at 11 pm Eastern is still the
    // week of Nov 30, even though it is already Dec 7 in UTC.
    const weeks = [
      ...rows,
      row("2026-12-07T04:00:00Z", null), // Sun Dec 6, 11 pm Eastern
      row("2026-12-07T05:00:00Z", null), // Mon Dec 7, midnight Eastern
    ];
    expect(breakdown(weeks, "week")).toEqual([
      { label: "Week of Dec 7", submitted: 2, interviews: 1 },
      { label: "Week of Nov 30", submitted: 4, interviews: 1 },
    ]);
  });

  test("FR-ANL-5 a blank employer is grouped as unknown, names are trimmed", () => {
    expect(
      breakdown(
        [
          row("2026-12-01T15:00:00Z", null, "  "),
          row("2026-12-01T15:00:00Z", null, " Acme Robotics "),
          row("2026-12-01T15:00:00Z", null, "Acme Robotics"),
        ],
        "employer",
      ),
    ).toEqual([
      { label: "Acme Robotics", submitted: 2, interviews: 0 },
      { label: "Unknown employer", submitted: 1, interviews: 0 },
    ]);
  });

  test("FR-ANL-5 rows that don't parse or have a bad date are left out", () => {
    const bad = [
      row("not a date", "interview"),
      { ...row("2026-12-01T15:00:00Z", null), status: "approved" },
      { ...row("2026-12-01T15:00:00Z", null), jobs: null },
      null,
    ];
    for (const by of ["employer", "role", "week"] as const) {
      expect(breakdown(bad, by)).toEqual([]);
    }
  });

  test("FR-ANL-5 the same Monday date in two years stays two weeks", () => {
    // Jan 4 is a Monday in both 2027 and 2038.
    expect(
      breakdown(
        [row("2027-01-04T15:00:00Z", null), row("2038-01-04T15:00:00Z", null)],
        "week",
      ),
    ).toHaveLength(2);
  });

  test("FR-ANL-5 Other and Unknown employer go last on a tie", () => {
    const tie = [
      row("2026-12-01T15:00:00Z", null, " ", "Marketing Co-op"),
      row("2026-12-01T15:00:00Z", null, "Zinc Works", "Software Co-op"),
      row("2026-12-01T15:00:00Z", null, "Birch Health", "UX Design Co-op"),
    ];
    expect(breakdown(tie, "role").map((g) => g.label)).toEqual([
      "Product and design",
      "Software",
      "Other",
    ]);
    expect(breakdown(tie, "employer").map((g) => g.label)).toEqual([
      "Birch Health",
      "Zinc Works",
      "Unknown employer",
    ]);
  });
});
