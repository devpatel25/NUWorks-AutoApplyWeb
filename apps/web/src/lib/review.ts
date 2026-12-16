// FR-APR-2 / FR-APR-3 the review screen: the posting next to its documents,
// and when Approve and Skip are allowed. Pure functions, so the component only
// shows them. Status moves use the shared rules from @nuworks/contract;
// Postgres checks them again (#31), including the pending-request rule.
import { APPLICATION_STATUSES, canTransition } from "@nuworks/contract";
import { z } from "zod";
import { formatDay } from "@/lib/applications";

export const DOC_LABELS = {
  resume: "Resume",
  cover_letter: "Cover letter",
  work_sample: "Work sample",
} as const;

export const ReviewJobRow = z.object({
  id: z.string(),
  title: z.string(),
  employer: z.string(),
  location: z.string().nullable(),
  deadline: z.string().nullable(),
  description: z.string().nullable(),
  manual_reason: z.string().nullable(),
  // Which documents the posting asks for (doc_type values, incl. transcript).
  required_docs: z.array(z.string()).default([]),
});

export const ReviewApplicationRow = z.object({
  id: z.string(),
  job_id: z.string(),
  status: z.enum(APPLICATION_STATUSES),
  approved_at: z.string().nullable(),
});

export const ReviewDocumentRow = z.object({
  id: z.string(),
  doc_type: z.enum(["resume", "cover_letter", "work_sample"]),
  version: z.number().int(),
  pdf_path: z.string().nullable(),
  pending_request: z.enum(["none", "redo", "edit"]),
  content_json: z.unknown().optional(),
});

export type ReviewDocument = {
  id: string;
  label: string;
  version: number;
  /** A Redo or Edit is waiting for the laptop. */
  regenerating: boolean;
  pdfUrl: string | null;
  /** FR-TLR-7 the document's structured content, when it is an object. */
  content: Record<string, unknown> | null;
  /** FR-TLR-7 Redo and Edit: only while waiting for approval, one at a time. */
  canChange: boolean;
};

export type Review = {
  applicationId: string;
  title: string;
  employer: string;
  location: string | null;
  deadlineText: string;
  /** Posting text from NUworks: untrusted, shown as plain text only. */
  description: string | null;
  documents: ReviewDocument[];
  /** doc_type -> version, exactly as on screen; what Approve approves. */
  versions: Record<string, number>;
  canApprove: boolean;
  canSkip: boolean;
  /**
   * FR-TLR-7 a Redo or Edit was saved but never reached the laptop: the
   * application still waits for approval. Offer to send it again.
   */
  canResend: boolean;
  /** Why Approve is off, in plain words; null when it's on. */
  blocker: string | null;
  /**
   * FR-TLR-9: the posting asks for a transcript and the student has added
   * theirs (added) or not (missing); null when it doesn't ask.
   */
  transcript: "added" | "missing" | null;
};

export const REVIEW_MESSAGES = {
  notSetUp:
    "Sign-in isn't set up on this server yet, so this application can't load.",
  loadFailed: "Couldn't load this application. Check your connection.",
  notFound: "This application wasn't found.",
  approved:
    "Approved. Your laptop will submit it on NUworks and the status will update.",
  skipped: "Skipped. You can restore it from the Skipped tab on your feed.",
  changed:
    "A document changed since you opened this page, so it was reloaded. Check it again before approving.",
  refused: "This application changed in the meantime, so it was reloaded.",
  actionFailed: "Couldn't save that. Check your connection and try again.",
  notPending: "There's nothing to approve right now.",
  deadlinePassed: "The deadline has passed, so this can't be approved.",
  noDocuments: "No documents yet.",
  // Only shown while the application still waits for approval: the request
  // was saved but the application never went back to the laptop.
  regenerating:
    "A change you asked for didn't reach your laptop yet. Tap Send to laptop again.",
  missingPdf: "A document has no PDF yet.",
  missingRequired: "This posting asks for a document that isn't ready yet.",
  unreadable: "A document couldn't be read, so this can't be approved yet.",
  transcriptMissing:
    'This posting asks for your transcript. Turn on "My transcript is ready" on your profile page first.',
  noPdf: "PDF not available",
  resent: "Sent to your laptop again. Approve turns on when it's ready.",
} as const;

export type ReviewInput = {
  job: unknown;
  application: unknown;
  documents: readonly unknown[];
  pdfUrls: Record<string, string>;
  /** FR-TLR-9: profiles.transcript_added; missing counts as not added. */
  transcriptAdded?: boolean;
};

const DOC_ORDER = Object.keys(DOC_LABELS);

// Only the fields Approve rechecks right before saving.
const VersionRow = ReviewDocumentRow.pick({
  doc_type: true,
  version: true,
  pending_request: true,
});

const isContent = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function parseAll<T>(schema: z.ZodType<T>, rows: readonly unknown[]): T[] {
  return rows.flatMap((row) => {
    const parsed = schema.safeParse(row);
    return parsed.success ? [parsed.data] : [];
  });
}

/** The review, or null when the rows don't parse or don't belong together. */
export function buildReview(input: ReviewInput, now: Date): Review | null {
  const job = ReviewJobRow.safeParse(input.job);
  const application = ReviewApplicationRow.safeParse(input.application);
  if (!job.success || !application.success) return null;
  if (application.data.job_id !== job.data.id) return null;
  const { status, approved_at } = application.data;
  const { deadline, manual_reason } = job.data;

  const parsedRows = parseAll(ReviewDocumentRow, input.documents);
  // A row we can't read must block Approve, not vanish (sameVersions fails closed).
  const unreadable = parsedRows.length !== input.documents.length;
  const rows = parsedRows.sort(
    (a, b) => DOC_ORDER.indexOf(a.doc_type) - DOC_ORDER.indexOf(b.doc_type),
  );
  const due = deadline === null ? null : Date.parse(deadline);
  // Same rule as the status guard: the deadline itself still counts as in time.
  const deadlinePassed =
    due !== null && !Number.isNaN(due) && due < now.getTime();
  const documents: ReviewDocument[] = rows.map((d) => ({
    id: d.id,
    label: DOC_LABELS[d.doc_type],
    version: d.version,
    regenerating: d.pending_request !== "none",
    pdfUrl: d.pdf_path === null ? null : (input.pdfUrls[d.id] ?? null),
    content: isContent(d.content_json) ? d.content_json : null,
    // Not after the deadline: the result could never be approved.
    canChange:
      status === "pending_approval" &&
      d.pending_request === "none" &&
      !deadlinePassed,
  }));

  const ctx = {
    approvedAt: approved_at,
    deadlinePassed,
    manualReason: manual_reason,
  };
  const pending = status === "pending_approval";
  // FR-TLR-9: the transcript is the student's own file on the laptop, never a
  // generated document; the app only knows whether it has been added.
  const transcript = !job.data.required_docs.includes("transcript")
    ? null
    : input.transcriptAdded === true
      ? "added"
      : "missing";

  const blocker = !pending
    ? REVIEW_MESSAGES.notPending
    : !canTransition("web", status, "approved", ctx)
      ? REVIEW_MESSAGES.deadlinePassed
      : unreadable
        ? REVIEW_MESSAGES.unreadable
        : documents.length === 0
          ? REVIEW_MESSAGES.noDocuments
          : job.data.required_docs.some(
                (t) => t in DOC_LABELS && !rows.some((d) => d.doc_type === t),
              )
            ? REVIEW_MESSAGES.missingRequired
            : // A stuck request first: it explains the Send to laptop again
              // button, and the transcript row says it's missing anyway.
              documents.some((d) => d.regenerating)
              ? REVIEW_MESSAGES.regenerating
              : transcript === "missing"
                ? REVIEW_MESSAGES.transcriptMissing
                : documents.some((d) => d.pdfUrl === null)
                  ? REVIEW_MESSAGES.missingPdf
                  : null;

  const day = formatDay(deadline);
  return {
    applicationId: application.data.id,
    title: job.data.title,
    employer: job.data.employer,
    location: job.data.location,
    deadlineText: day === null ? "No deadline" : `Deadline ${day}`,
    description: job.data.description,
    documents,
    versions: Object.fromEntries(rows.map((d) => [d.doc_type, d.version])),
    canApprove: blocker === null,
    canResend: pending && documents.some((d) => d.regenerating),
    canSkip: pending && canTransition("web", status, "skipped", ctx),
    blocker,
    transcript,
  };
}

/**
 * True when the documents now are exactly the ones approved on screen: same
 * types, same versions, none waiting for a Redo or Edit (FR-APR-3).
 */
export function sameVersions(
  shown: Record<string, number>,
  current: readonly unknown[],
): boolean {
  const rows = parseAll(VersionRow, current);
  if (rows.length === 0 || rows.length !== current.length) return false;
  if (rows.length !== Object.keys(shown).length) return false;
  return rows.every(
    (d) => d.pending_request === "none" && shown[d.doc_type] === d.version,
  );
}
