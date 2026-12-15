// FR-ANL-4 the four success metrics: median hours posting-to-submitted,
// interview rate, hours saved per week, and share with an outcome marked.
import { describe, expect, test } from "vitest";
import {
  ANALYTICS_MESSAGES,
  computeMetrics,
  metricTiles,
  parseMinutes,
} from "../src/lib/analytics";

const SEEN = "2026-12-01T00:00:00Z";
const at = (hoursAfterSeen: number) =>
  new Date(Date.parse(SEEN) + hoursAfterSeen * 3_600_000).toISOString();

function row(
  submittedAt: string,
  outcome: string | null = null,
  over: Record<string, unknown> = {},
) {
  return {
    status: "submitted",
    submitted_at: submittedAt,
    outcome,
    jobs: { first_seen_at: SEEN },
    ...over,
  };
}

// Two weeks after the first submission below, unless a test says otherwise.
const NOW = new Date(Date.parse(SEEN) + 14 * 24 * 3_600_000);
const opts = { now: NOW, minutesPerApplication: 30 };

describe("FR-ANL-4 computeMetrics", () => {
  test("FR-ANL-4 median hours from first seen to submitted (odd and even counts)", () => {
    expect(
      computeMetrics([row(at(2)), row(at(10)), row(at(4))], opts).medianHours,
    ).toBe(4);
    expect(computeMetrics([row(at(2)), row(at(4))], opts).medianHours).toBe(3);
  });

  test("FR-ANL-4 interview rate and outcome share are per submitted application", () => {
    const m = computeMetrics(
      [
        row(at(1), "interview"),
        row(at(1), "reject"),
        row(at(1), null),
        row(at(1), "interview"),
      ],
      opts,
    );
    expect(m).toMatchObject({
      submitted: 4,
      interviews: 2,
      withOutcome: 3,
      interviewRate: 0.5,
      trackedShare: 0.75,
    });
  });

  test("FR-ANL-4 hours saved per week spread over the weeks since the first submission", () => {
    const six = Array.from({ length: 6 }, () => row(at(0)));
    // 6 x 30 min = 3 h, over 2 weeks.
    expect(computeMetrics(six, opts).hoursSavedPerWeek).toBe(1.5);
    // Less than a week in still counts as one week.
    const early = new Date(Date.parse(SEEN) + 2 * 24 * 3_600_000);
    expect(
      computeMetrics(six, { now: early, minutesPerApplication: 30 })
        .hoursSavedPerWeek,
    ).toBe(3);
    expect(
      computeMetrics(six, { now: NOW, minutesPerApplication: 60 })
        .hoursSavedPerWeek,
    ).toBe(3);
  });

  test("FR-ANL-4 nothing submitted gives zero counts and no rates", () => {
    expect(computeMetrics([], opts)).toEqual({
      submitted: 0,
      interviews: 0,
      withOutcome: 0,
      medianHours: null,
      interviewRate: null,
      hoursSavedPerWeek: null,
      trackedShare: null,
    });
  });

  test("FR-ANL-4 rows that aren't submitted or don't parse are left out", () => {
    const m = computeMetrics(
      [
        row(at(6), "interview"),
        row(at(1), null, { status: "approved" }),
        row(at(1), null, { jobs: null }),
        row("not a date"),
        row(at(1), null, { jobs: { first_seen_at: "bad" } }),
        "junk",
      ],
      opts,
    );
    expect(m).toMatchObject({ submitted: 1, interviews: 1, medianHours: 6 });
  });

  test("FR-ANL-4 a submit time before first seen (clock skew) counts as zero hours", () => {
    expect(computeMetrics([row(at(-3))], opts).medianHours).toBe(0);
  });
});

describe("FR-ANL-4 metricTiles", () => {
  test("FR-ANL-4 four tiles with plain values and what they're based on", () => {
    expect(
      metricTiles(
        {
          submitted: 4,
          interviews: 2,
          withOutcome: 3,
          medianHours: 4,
          interviewRate: 0.5,
          hoursSavedPerWeek: 1.5,
          trackedShare: 0.75,
        },
        30,
      ),
    ).toEqual([
      {
        label: "Posting to submitted",
        value: "4.0 h",
        detail: "Median over 4 submitted",
      },
      { label: "Interview rate", value: "50%", detail: "2 of 4 submitted" },
      {
        label: "Hours saved per week",
        value: "1.5 h",
        detail: "At 30 min per manual application",
      },
      { label: "Outcome marked", value: "75%", detail: "3 of 4 submitted" },
    ]);
  });

  test("FR-ANL-4 rates round to whole percents", () => {
    const tiles = metricTiles(
      {
        submitted: 3,
        interviews: 1,
        withOutcome: 2,
        medianHours: 0.25,
        interviewRate: 1 / 3,
        hoursSavedPerWeek: 0.04,
        trackedShare: 2 / 3,
      },
      45,
    );
    expect(tiles.map((t) => t.value)).toEqual(["0.3 h", "33%", "0.0 h", "67%"]);
  });

  test("FR-ANL-4 with nothing submitted every tile says so", () => {
    const tiles = metricTiles(computeMetrics([], opts), 30);
    expect(tiles.map((t) => [t.value, t.detail])).toEqual([
      ["—", ANALYTICS_MESSAGES.none],
      ["—", ANALYTICS_MESSAGES.none],
      ["—", ANALYTICS_MESSAGES.none],
      ["—", ANALYTICS_MESSAGES.none],
    ]);
  });
});

describe("FR-ANL-4 parseMinutes", () => {
  test.each([
    ["45", 45],
    [" 20 ", 20],
    ["1", 1],
    ["600", 600],
    ["0", null],
    ["601", null],
    ["12.5", null],
    ["-5", null],
    ["abc", null],
    ["", null],
  ])("FR-ANL-4 %j reads as %j", (input, expected) => {
    expect(parseMinutes(input)).toBe(expected);
  });
});
