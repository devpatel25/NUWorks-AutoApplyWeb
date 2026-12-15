// FR-ANL-4 the four success metrics from PRD section 1, as pure functions so
// the analytics page only shows them:
// - speed: median hours from a posting first seen to submitted;
// - interview rate: interviews per submitted application;
// - time saved: submitted count x minutes per manual application, per week;
// - tracking: share of submitted applications with an outcome marked.
import { z } from "zod";

export const DEFAULT_MINUTES = 30;
export const MIN_MINUTES = 1;
export const MAX_MINUTES = 600;

const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;

export const ANALYTICS_MESSAGES = {
  notSetUp:
    "Sign-in isn't set up on this server yet, so your analytics can't load.",
  loadFailed: "Couldn't load your analytics. Check your connection.",
  none: "No submitted applications yet",
  badMinutes: `Enter whole minutes from ${MIN_MINUTES} to ${MAX_MINUTES}.`,
} as const;

// A submitted application with its job embedded (PostgREST many-to-one).
export const AnalyticsRow = z.object({
  status: z.literal("submitted"),
  submitted_at: z.string(),
  outcome: z.enum(["interview", "reject", "ghosted"]).nullable(),
  jobs: z.object({ first_seen_at: z.string() }),
});

export type Metrics = {
  submitted: number;
  interviews: number;
  withOutcome: number;
  /** null with nothing submitted. */
  medianHours: number | null;
  interviewRate: number | null;
  hoursSavedPerWeek: number | null;
  trackedShare: number | null;
};

export type Tile = { label: string; value: string; detail: string };

function time(iso: string): number | null {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? null)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/**
 * Metrics over submitted applications only. Rows that don't parse, or whose
 * dates are bad, are left out. Hours saved are spread over the weeks since the
 * first submission, counting at least one week.
 */
export function computeMetrics(
  rows: readonly unknown[],
  opts: { now: Date; minutesPerApplication: number },
): Metrics {
  const submitted = rows.flatMap((row) => {
    const parsed = AnalyticsRow.safeParse(row);
    if (!parsed.success) return [];
    const sent = time(parsed.data.submitted_at);
    const seen = time(parsed.data.jobs.first_seen_at);
    if (sent === null || seen === null) return [];
    return [{ sent, hours: Math.max(0, sent - seen) / HOUR, ...parsed.data }];
  });
  const n = submitted.length;
  if (n === 0) {
    return {
      submitted: 0,
      interviews: 0,
      withOutcome: 0,
      medianHours: null,
      interviewRate: null,
      hoursSavedPerWeek: null,
      trackedShare: null,
    };
  }
  const interviews = submitted.filter((a) => a.outcome === "interview").length;
  const withOutcome = submitted.filter((a) => a.outcome !== null).length;
  const first = Math.min(...submitted.map((a) => a.sent));
  const weeks = Math.max(1, (opts.now.getTime() - first) / WEEK);
  return {
    submitted: n,
    interviews,
    withOutcome,
    medianHours: median(submitted.map((a) => a.hours)),
    interviewRate: interviews / n,
    hoursSavedPerWeek: (n * opts.minutesPerApplication) / 60 / weeks,
    trackedShare: withOutcome / n,
  };
}

const hours = (h: number) => `${h.toFixed(1)} h`;
const percent = (r: number) => `${Math.round(r * 100)}%`;

/** The four tiles, in PRD order. A missing value shows a dash and why. */
export function metricTiles(m: Metrics, minutesPerApplication: number): Tile[] {
  const none = (label: string): Tile => ({
    label,
    value: "—",
    detail: ANALYTICS_MESSAGES.none,
  });
  const of = (count: number) => `${count} of ${m.submitted} submitted`;
  return [
    m.medianHours === null
      ? none("Posting to submitted")
      : {
          label: "Posting to submitted",
          value: hours(m.medianHours),
          detail: `Median over ${m.submitted} submitted`,
        },
    m.interviewRate === null
      ? none("Interview rate")
      : {
          label: "Interview rate",
          value: percent(m.interviewRate),
          detail: of(m.interviews),
        },
    m.hoursSavedPerWeek === null
      ? none("Hours saved per week")
      : {
          label: "Hours saved per week",
          value: hours(m.hoursSavedPerWeek),
          detail: `At ${minutesPerApplication} min per manual application`,
        },
    m.trackedShare === null
      ? none("Outcome marked")
      : {
          label: "Outcome marked",
          value: percent(m.trackedShare),
          detail: of(m.withOutcome),
        },
  ];
}

/** Whole minutes in range, or null. */
export function parseMinutes(value: string): number | null {
  const text = value.trim();
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n >= MIN_MINUTES && n <= MAX_MINUTES ? n : null;
}
