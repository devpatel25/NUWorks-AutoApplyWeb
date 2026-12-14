// FR-ANL-1 the applications list. Red-test stub: every function returns a wrong
// value until the implementation lands.
import { APPLICATION_STATUSES } from "@nuworks/contract";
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

export function formatDay(iso: string | null): string | null {
  void iso;
  return "stub";
}

export function buildApplications(
  jobs: readonly unknown[],
  applications: readonly unknown[],
): ListItem[] {
  void jobs;
  void applications;
  return [];
}

export function filterApplications(
  items: readonly ListItem[],
  filter: StatusFilter,
): ListItem[] {
  void items;
  void filter;
  return [];
}

export function statusOptions(items: readonly ListItem[]): StatusOption[] {
  void items;
  return [];
}
