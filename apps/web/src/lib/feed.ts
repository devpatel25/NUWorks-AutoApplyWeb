// FR-APR-2 the job feed: which applications show on which tab, in what order,
// and which actions each card offers. Pure functions, so the feed component only
// shows them. Status moves use the shared rules from @nuworks/contract; Postgres
// checks them again (#31).
import { APPLICATION_STATUSES, canTransition } from "@nuworks/contract";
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
  /** Why the card has no way forward, or null when it has one. */
  blockedReason: string | null;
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

const NUWORKS_HOST = new URL(NUWORKS_ORIGIN).hostname;
const DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "America/New_York",
});

function time(deadline: string | null): number | null {
  if (deadline === null) return null;
  const t = Date.parse(deadline);
  return Number.isNaN(t) ? null : t;
}

function parseAll<T>(schema: z.ZodType<T>, rows: readonly unknown[]): T[] {
  return rows.flatMap((row) => {
    const parsed = schema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
}

function toCard(
  application: FeedApplicationRow & { status: "new_match" | "skipped" },
  job: FeedJobRow,
  now: Date,
): FeedCard {
  const due = time(job.deadline);
  // Same rule as the status guard: the deadline itself still counts as in time.
  const deadlinePassed = due !== null && due < now.getTime();
  const ctx = {
    approvedAt: null,
    deadlinePassed,
    manualReason: job.manual_reason,
  };
  const { status } = application;
  // A posting past its deadline can never be approved (FR-APR-7), so tailoring
  // it would only spend the student's Claude time. The shared status rules still
  // allow the move; this is the feed's own choice.
  const canTailor =
    !deadlinePassed && canTransition("web", status, "tailoring", ctx);
  const nuworksUrl = safeNuworksUrl(job.url);
  const canRestore = canTransition("web", status, "new_match", ctx);
  return {
    applicationId: application.id,
    status,
    title: job.title,
    employer: job.employer,
    location: job.location,
    deadline: job.deadline,
    score: job.score,
    matchedTerms: job.matched_terms ?? [],
    nuworksUrl,
    manualReason: job.manual_reason,
    deadlinePassed,
    blockedReason: blockedReason(status, deadlinePassed, canTailor, nuworksUrl),
    canTailor,
    canSkip: canTransition("web", status, "skipped", ctx),
    canRestore,
  };
}

function blockedReason(
  status: "new_match" | "skipped",
  deadlinePassed: boolean,
  canTailor: boolean,
  nuworksUrl: string | null,
): string | null {
  if (status === "skipped") {
    return deadlinePassed
      ? "Deadline passed. This posting can't be restored."
      : null;
  }
  if (deadlinePassed) {
    return "Deadline passed. This posting can't be applied to any more.";
  }
  if (!canTailor && !nuworksUrl) {
    return "This posting has no valid link, so it can't be opened from here. Skip it or find it on NUworks.";
  }
  return null;
}

/** Highest score first, then the nearest deadline (none last), then title. */
function byScore(a: FeedCard, b: FeedCard): number {
  if (a.score !== b.score) return b.score - a.score;
  const da = time(a.deadline) ?? Number.POSITIVE_INFINITY;
  const db = time(b.deadline) ?? Number.POSITIVE_INFINITY;
  if (da !== db) return da < db ? -1 : 1;
  return a.title.localeCompare(b.title);
}

/** Rows that fail to parse are left out, never shown half-filled. */
export function buildFeed(
  jobs: readonly unknown[],
  applications: readonly unknown[],
  now: Date,
): Feed {
  const jobsById = new Map(
    parseAll(FeedJobRow, jobs).map((job) => [job.id, job]),
  );
  const cards = parseAll(FeedApplicationRow, applications).flatMap((a) => {
    const job = jobsById.get(a.job_id);
    if (!job || (a.status !== "new_match" && a.status !== "skipped")) return [];
    return [toCard({ ...a, status: a.status }, job, now)];
  });
  return {
    fresh: cards.filter((c) => c.status === "new_match").sort(byScore),
    skipped: cards.filter((c) => c.status === "skipped").sort(byScore),
  };
}

const MOVES = {
  tailor: { from: "new_match", to: "tailoring" },
  skip: { from: "new_match", to: "skipped" },
  restore: { from: "skipped", to: "new_match" },
} as const;

/** The status move behind each button. */
export function actionMove(action: FeedAction): {
  from: "new_match" | "skipped";
  to: "tailoring" | "skipped" | "new_match";
} {
  return MOVES[action];
}

/** The rows after one application moved to `to`; the input is not changed. */
export function applyMove(
  applications: readonly unknown[],
  applicationId: string,
  to: string,
): unknown[] {
  return applications.map((a) =>
    typeof a === "object" && a !== null && "id" in a && a.id === applicationId
      ? { ...a, status: to }
      : a,
  );
}

/** "Deadline Dec 20" in Boston time, or "No deadline". */
export function formatDeadline(deadline: string | null): string {
  const due = time(deadline);
  return due === null ? "No deadline" : `Deadline ${DAY.format(due)}`;
}

/** The link to NUworks, or null if the url isn't on NUworks' host. */
export function safeNuworksUrl(url: string): string | null {
  try {
    const u = new URL(url);
    const ok =
      u.protocol === "https:" &&
      u.hostname === NUWORKS_HOST &&
      u.port === "" &&
      u.username === "" &&
      u.password === "";
    return ok ? url : null;
  } catch {
    return null;
  }
}
