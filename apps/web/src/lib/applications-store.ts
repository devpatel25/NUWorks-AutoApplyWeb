import type { Outcome, RetryTarget } from "@/lib/applications";

// FR-ANL-1 where the applications list is read, as an interface so the list can
// be tested with a fake. The Supabase version is in lib/supabase.
export type ApplicationsLoaded =
  | { kind: "signed-out" }
  | { kind: "error" }
  | { kind: "ok"; applications: unknown[] };

/** FR-ANL-2 refused: the application isn't submitted (or isn't the student's). */
export type OutcomeResult = "ok" | "refused" | "signed-out" | "error";

export type ApplicationsStore = {
  load(): Promise<ApplicationsLoaded>;
  setOutcome(applicationId: string, outcome: Outcome): Promise<OutcomeResult>;
  /** FR-APR-8 refused: no longer failed, or the deadline passed. */
  retry(applicationId: string, to: RetryTarget): Promise<OutcomeResult>;
};
