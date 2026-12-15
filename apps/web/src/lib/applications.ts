// FR-ANL-1 the applications list: which applications show, in what order, with
// plain status words and dates. Pure functions, so the list component only
// shows them.
import {
  APPLICATION_STATUSES,
  type ApplicationStatus,
  canTransition,
} from "@nuworks/contract";
import { z } from "zod";

/** Statuses the list shows. new_match and skipped live on the feed. */
export const LIST_STATUSES = [
  "pending_approval",
  "tailoring",
  "approved",
  "submitting",
  "submitted",
  "failed",
  "expired",
] as const;
export type ListStatus = (typeof LIST_STATUSES)[number];
export type StatusFilter = "all" | ListStatus;
export const OUTCOMES = ["interview", "reject", "ghosted"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export type OutcomeFilter = "all" | Outcome;
/** FR-APR-8 where Retry sends a failed application. */
export type RetryTarget = "approved" | "tailoring";

export const STATUS_LABELS: Record<ListStatus, string> = {
  pending_approval: "Waiting for your approval",
  tailoring: "Preparing documents",
  approved: "Approved, waiting to submit",
  submitting: "Submitting",
  submitted: "Submitted",
  failed: "Failed",
  expired: "Expired",
};

export const APPLICATION_MESSAGES = {
  notSetUp:
    "Sign-in isn't set up on this server yet, so your applications can't load.",
  loadFailed: "Couldn't load your applications. Check your connection.",
  empty: "No applications yet. Tap Tailor on a job in your feed to start one.",
  emptyFilter: "No applications with this status.",
} as const;

// FR-APR-8 what Retry says. A failed submit goes back to approved, a failed
// generation goes back to tailoring.
export const RETRY_MESSAGES = {
  approved: "Retrying. Your laptop will try to submit it again.",
  tailoring: "Retrying. Your laptop will prepare the documents again.",
  refused: "This can't be retried any more. The deadline may have passed.",
  failed: "Couldn't retry. Check your connection and try again.",
} as const;

// FR-ANL-2 what the outcome buttons say when a save doesn't go through.
export const OUTCOME_MESSAGES = {
  saveFailed: "Couldn't save the outcome. Check your connection and try again.",
  refused: "Only submitted applications can get an outcome.",
} as const;

export const ListJobRow = z.object({
  id: z.string(),
  title: z.string(),
  employer: z.string(),
  first_seen_at: z.string(),
  deadline: z.string().nullish(),
});

// The job comes embedded in the application row (PostgREST many-to-one).
// A missing or malformed job fails the parse, so the row is left out.
export const ListApplicationRow = z.object({
  id: z.string(),
  jobs: ListJobRow,
  status: z.enum(APPLICATION_STATUSES),
  approved_at: z.string().nullable(),
  submitted_at: z.string().nullable(),
  failure_reason: z.string().nullable(),
  outcome: z.enum(OUTCOMES).nullable(),
});

export type ListItem = {
  applicationId: string;
  status: ListStatus;
  statusLabel: string;
  title: string;
  employer: string;
  /** "Found Dec 3", "Approved Dec 5", "Submitted Dec 6": only the ones that happened. */
  dates: string[];
  /** Only for failed applications. */
  failureReason: string | null;
  /** "Interview", "Rejected" or "No reply", once the student marked it. */
  outcome: string | null;
  /** The raw outcome, for filtering. */
  outcomeValue: Outcome | null;
  /** FR-ANL-2 only submitted applications can be marked. */
  canMarkOutcome: boolean;
  /** FR-APR-8 where Retry goes, or null when the row can't be retried. */
  retryTo: RetryTarget | null;
};

export type StatusOption = { value: StatusFilter; label: string };
export type OutcomeOption = { value: OutcomeFilter; label: string };

const OUTCOME_LABELS = {
  interview: "Interview",
  reject: "Rejected",
  ghosted: "No reply",
} as const;

/** FR-ANL-2 the one-tap outcome buttons, in order. */
export const OUTCOME_CHOICES: readonly { value: Outcome; label: string }[] =
  OUTCOMES.map((value) => ({ value, label: OUTCOME_LABELS[value] }));

const DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "America/New_York",
});

function time(iso: string | null): number | null {
  if (iso === null) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

function parseAll<T>(schema: z.ZodType<T>, rows: readonly unknown[]): T[] {
  return rows.flatMap((row) => {
    const parsed = schema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
}

function isListStatus(status: ApplicationStatus): status is ListStatus {
  return (LIST_STATUSES as readonly string[]).includes(status);
}

/**
 * FR-APR-8 where Retry sends a failed application, or null. Same rule as the
 * contract and the status guard: a failed submit (it was approved) goes back to
 * approved until the deadline; a failed generation goes back to tailoring.
 */
function retryTarget(
  status: ListStatus,
  approvedAt: string | null,
  deadline: string | null,
  now: Date,
): RetryTarget | null {
  if (status !== "failed") return null;
  const to: RetryTarget = approvedAt === null ? "tailoring" : "approved";
  const due = time(deadline);
  const ctx = {
    approvedAt,
    deadlinePassed: due !== null && due < now.getTime(),
    manualReason: null,
  };
  return canTransition("web", "failed", to, ctx) ? to : null;
}

/** "Dec 3" in Boston time, or null for a missing or bad date. */
export function formatDay(iso: string | null): string | null {
  const t = time(iso);
  return t === null ? null : DAY.format(t);
}

function dated(label: string, iso: string | null): string[] {
  const day = formatDay(iso);
  return day === null ? [] : [`${label} ${day}`];
}

/**
 * The list, newest activity first (then by title). Activity is the latest of
 * submitted, approved or found: applications.updated_at is not bumped on status
 * moves, so it can't order anything. Rows that fail to parse, or whose job is
 * missing, are left out, never shown half-filled.
 */
export function buildApplications(
  applications: readonly unknown[],
  now: Date = new Date(),
): ListItem[] {
  return parseAll(ListApplicationRow, applications)
    .flatMap((a) => {
      const { jobs: job, status } = a;
      if (!isListStatus(status)) return [];
      const item: ListItem = {
        applicationId: a.id,
        status,
        statusLabel: STATUS_LABELS[status],
        title: job.title,
        employer: job.employer,
        dates: [
          ...dated("Found", job.first_seen_at),
          ...dated("Approved", a.approved_at),
          ...dated("Submitted", a.submitted_at),
        ],
        failureReason: status === "failed" ? a.failure_reason : null,
        outcome: a.outcome === null ? null : OUTCOME_LABELS[a.outcome],
        outcomeValue: a.outcome,
        canMarkOutcome: status === "submitted",
        retryTo: retryTarget(status, a.approved_at, job.deadline ?? null, now),
      };
      const activity =
        time(a.submitted_at) ??
        time(a.approved_at) ??
        time(job.first_seen_at) ??
        0;
      return [{ item, activity }];
    })
    .sort(
      (x, y) =>
        y.activity - x.activity || x.item.title.localeCompare(y.item.title),
    )
    .map(({ item }) => item);
}

/** Items matching both filters; "all" matches everything. */
export function filterApplications(
  items: readonly ListItem[],
  status: StatusFilter,
  outcome: OutcomeFilter = "all",
): ListItem[] {
  return items.filter(
    (item) =>
      (status === "all" || item.status === status) &&
      (outcome === "all" || item.outcomeValue === outcome),
  );
}

export function isStatusFilter(value: string): value is StatusFilter {
  return (
    value === "all" || (LIST_STATUSES as readonly string[]).includes(value)
  );
}

export function isOutcomeFilter(value: string): value is OutcomeFilter {
  return value === "all" || (OUTCOMES as readonly string[]).includes(value);
}

/** "All (n)", then every list status with its count, in list order. */
export function statusOptions(items: readonly ListItem[]): StatusOption[] {
  return [
    { value: "all", label: `All (${items.length})` },
    ...LIST_STATUSES.map((status) => ({
      value: status,
      label: `${STATUS_LABELS[status]} (${
        items.filter((item) => item.status === status).length
      })`,
    })),
  ];
}

/** "All outcomes", then every outcome with its count. */
export function outcomeOptions(items: readonly ListItem[]): OutcomeOption[] {
  return [
    { value: "all", label: "All outcomes" },
    ...OUTCOMES.map((outcome) => ({
      value: outcome,
      label: `${OUTCOME_LABELS[outcome]} (${
        items.filter((item) => item.outcomeValue === outcome).length
      })`,
    })),
  ];
}

/** FR-ANL-2 the list after one application's outcome was saved. */
export function withOutcome(
  items: readonly ListItem[],
  applicationId: string,
  outcome: Outcome,
): ListItem[] {
  return items.map((item) =>
    item.applicationId === applicationId
      ? { ...item, outcome: OUTCOME_LABELS[outcome], outcomeValue: outcome }
      : item,
  );
}

/** FR-APR-8 the list after Retry moved one failed application on. */
export function withRetry(
  items: readonly ListItem[],
  applicationId: string,
  to: RetryTarget,
): ListItem[] {
  return items.map((item) =>
    item.applicationId === applicationId
      ? {
          ...item,
          status: to,
          statusLabel: STATUS_LABELS[to],
          failureReason: null,
          retryTo: null,
        }
      : item,
  );
}
