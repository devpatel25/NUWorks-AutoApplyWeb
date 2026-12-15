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

export function computeMetrics(
  rows: readonly unknown[],
  opts: { now: Date; minutesPerApplication: number },
): Metrics {
  void rows;
  void opts;
  void HOUR;
  void WEEK;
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

export function metricTiles(m: Metrics, minutesPerApplication: number): Tile[] {
  void m;
  void minutesPerApplication;
  return [];
}

/** Whole minutes in range, or null. */
export function parseMinutes(value: string): number | null {
  void value;
  return null;
}
