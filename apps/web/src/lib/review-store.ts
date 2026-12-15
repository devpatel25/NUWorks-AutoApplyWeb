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
  ): Promise<ReviewResult>;
  skip(applicationId: string): Promise<ReviewResult>;
};
