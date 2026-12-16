// FR-APR-3 where the review screen reads one application and saves Approve or
// Skip, as an interface so the screen can be tested with a fake. The Supabase
// version is in lib/supabase.
export type ReviewLoaded =
  | { kind: "signed-out" }
  | { kind: "error" }
  | { kind: "not-found" }
  | {
      kind: "ok";
      job: unknown;
      application: unknown;
      documents: unknown[];
      /** Short-lived signed links to each document's PDF, by document id. */
      pdfUrls: Record<string, string>;
      /** FR-TLR-9: profiles.transcript_added (false when not asked for). */
      transcriptAdded: boolean;
    };

/**
 * ok: saved. changed: the documents are no longer the ones on screen.
 * refused: the application moved on, or Postgres said no.
 */
export type ReviewResult = "ok" | "changed" | "refused" | "error";

export type ReviewStore = {
  load(applicationId: string): Promise<ReviewLoaded>;
  /** Approve exactly these document versions (doc_type -> version). */
  approve(
    applicationId: string,
    versions: Record<string, number>,
    /** FR-TLR-9 the posting asks for a transcript: recheck the flag first. */
    needsTranscript?: boolean,
  ): Promise<ReviewResult>;
  skip(applicationId: string): Promise<ReviewResult>;
  /** FR-TLR-7 ask the laptop to regenerate one document with a note. */
  requestRedo(
    applicationId: string,
    documentId: string,
    /** The version on screen, so a stale page can't change a newer one. */
    version: number,
    note: string,
  ): Promise<ReviewResult>;
  /** FR-TLR-7 send the student's edited content for the laptop to re-render. */
  requestEdit(
    applicationId: string,
    documentId: string,
    /** The version on screen, so a stale page can't overwrite a newer one. */
    version: number,
    content: Record<string, unknown>,
    /** What the document held before, put back if the request can't finish. */
    original: Record<string, unknown>,
  ): Promise<ReviewResult>;
  /**
   * FR-TLR-7 send the application back to the laptop when a Redo or Edit was
   * saved but the application never left pending_approval.
   */
  resend(applicationId: string): Promise<ReviewResult>;
  /** FR-TLR-5 the student's profile, for the edit warning; null if unreadable. */
  loadProfile(): Promise<unknown>;
};
