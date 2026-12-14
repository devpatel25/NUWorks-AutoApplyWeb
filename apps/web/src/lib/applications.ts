// FR-ANL-1 the applications list: which applications show, in what order, with
// plain status words and dates. Pure functions, so the list component only
// shows them.
import {
  APPLICATION_STATUSES,
  type ApplicationStatus,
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

export const ListJobRow = z.object({
  id: z.string(),
  title: z.string(),
  employer: z.string(),
  first_seen_at: z.string(),
});

export const ListApplicationRow = z.object({
  id: z.string(),
  job_id: z.string(),
  status: z.enum(APPLICATION_STATUSES),
  approved_at: z.string().nullable(),
  submitted_at: z.string().nullable(),
  failure_reason: z.string().nullable(),
  outcome: z.enum(["interview", "reject", "ghosted"]).nullable(),
  updated_at: z.string(),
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
};

export type StatusOption = { value: StatusFilter; label: string };

const OUTCOME_LABELS = {
  interview: "Interview",
  reject: "Rejected",
  ghosted: "No reply",
} as const;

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
 * The list, newest change first (then by title). Rows that fail to parse, or
 * whose job is missing, are left out, never shown half-filled.
 */
export function buildApplications(
  jobs: readonly unknown[],
  applications: readonly unknown[],
): ListItem[] {
  const jobsById = new Map(
    parseAll(ListJobRow, jobs).map((job) => [job.id, job]),
  );
  return parseAll(ListApplicationRow, applications)
    .flatMap((a) => {
      const job = jobsById.get(a.job_id);
      const { status } = a;
      if (!job || !isListStatus(status)) return [];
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
      };
      return [{ item, changed: time(a.updated_at) ?? 0 }];
    })
    .sort(
      (x, y) =>
        y.changed - x.changed || x.item.title.localeCompare(y.item.title),
    )
    .map(({ item }) => item);
}

/** Everything for "all", otherwise only that status. */
export function filterApplications(
  items: readonly ListItem[],
  filter: StatusFilter,
): ListItem[] {
  return filter === "all"
    ? [...items]
    : items.filter((item) => item.status === filter);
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
