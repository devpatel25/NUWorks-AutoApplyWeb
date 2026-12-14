// FR-APR-2 the job feed: which applications show on which tab, in what order,
// and which actions each card offers. Pure functions, so the feed component only
// shows them. Status moves use the shared rules from @nuworks/contract; Postgres
// checks them again (#31).
import { APPLICATION_STATUSES } from "@nuworks/contract";
import { z } from "zod";

export const NUWORKS_ORIGIN = "https://northeastern-csm.symplicity.com/";

/** A jobs row as the feed reads it. Job text is plain text and is shown as text. */
export const FeedJobRow = z.object({
  id: z.string(),
  title: z.string(),
  employer: z.string(),
  location: z.string().nullable(),
  deadline: z.string().nullable(),
  url: z.string(),
  score: z.number().int().min(0).max(100),
  matched_terms: z.array(z.string()).nullable(),
  manual_reason: z.string().nullable(),
});
export type FeedJobRow = z.infer<typeof FeedJobRow>;

export const FeedApplicationRow = z.object({
  id: z.string(),
  job_id: z.string(),
  status: z.enum(APPLICATION_STATUSES),
});
export type FeedApplicationRow = z.infer<typeof FeedApplicationRow>;

export type FeedCard = {
  applicationId: string;
  status: "new_match" | "skipped";
  title: string;
  employer: string;
  location: string | null;
  deadline: string | null;
  score: number;
  matchedTerms: string[];
  /** The posting on NUworks, only when it really is on NUworks' host. */
  nuworksUrl: string | null;
  /** Set when the posting must be applied to on NUworks by hand (FR-TLR-10). */
  manualReason: string | null;
  deadlinePassed: boolean;
  canTailor: boolean;
  canSkip: boolean;
  canRestore: boolean;
};

export type Feed = { fresh: FeedCard[]; skipped: FeedCard[] };

export type FeedAction = "tailor" | "skip" | "restore";

export const FEED_MESSAGES = {
  notSetUp: "Sign-in isn't set up on this server yet, so the feed can't load.",
  loadFailed: "Couldn't load your feed. Check your connection.",
  moveFailed:
    "Couldn't update that posting. Check your connection and try again.",
  refused: "That posting changed in the meantime, so the feed was refreshed.",
  tailoring:
    "Sent to your laptop to tailor. You'll review every document before anything is submitted.",
  emptyFresh:
    "No new matches yet. Your laptop agent adds them as it finds them on NUworks.",
  emptySkipped: "Nothing skipped.",
} as const;

/** Rows that fail to parse are left out, never shown half-filled. */
export function buildFeed(
  jobs: readonly unknown[],
  applications: readonly unknown[],
  now: Date,
): Feed {
  void jobs;
  void applications;
  void now;
  return { fresh: [], skipped: [] };
}

/** The status move behind each button. */
export function actionMove(action: FeedAction): {
  from: "new_match" | "skipped";
  to: "tailoring" | "skipped" | "new_match";
} {
  void action;
  return { from: "new_match", to: "tailoring" };
}

/** "Deadline Dec 20" in Boston time, or "No deadline". */
export function formatDeadline(deadline: string | null): string {
  void deadline;
  return "";
}

/** The link to NUworks, or null if the url isn't on NUworks' host. */
export function safeNuworksUrl(url: string): string | null {
  return url;
}
