// FR-APR-2 / FR-APR-3 the review screen. Red-test stub: every function returns
// a wrong value until the implementation lands.
import { APPLICATION_STATUSES } from "@nuworks/contract";
import { z } from "zod";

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
});

export type ReviewDocument = {
  id: string;
  label: string;
  version: number;
  /** A Redo or Edit is waiting for the laptop. */
  regenerating: boolean;
  pdfUrl: string | null;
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
  /** Why Approve is off, in plain words; null when it's on. */
  blocker: string | null;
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
  regenerating: "A document is being redone. Approve turns on when it's ready.",
  missingPdf: "A document has no PDF yet.",
  noPdf: "PDF not available",
} as const;

export type ReviewInput = {
  job: unknown;
  application: unknown;
  documents: readonly unknown[];
  pdfUrls: Record<string, string>;
};

export function buildReview(input: ReviewInput, now: Date): Review | null {
  void input;
  void now;
  return null;
}

export function sameVersions(
  shown: Record<string, number>,
  current: readonly unknown[],
): boolean {
  void shown;
  void current;
  return true;
}
