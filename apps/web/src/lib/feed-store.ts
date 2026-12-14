// FR-APR-2 where the feed is read and status moves are saved, as an interface
// so the feed can be tested with a fake. The Supabase version is in lib/supabase.
import type { ApplicationStatus } from "@nuworks/contract";

export type FeedLoaded =
  | { kind: "signed-out" }
  | { kind: "error" }
  | { kind: "ok"; jobs: unknown[]; applications: unknown[] };

/** ok: moved. refused: the row was no longer in `from`, or Postgres said no. */
export type MoveResult = "ok" | "refused" | "error";

export type FeedStore = {
  load(): Promise<FeedLoaded>;
  move(
    applicationId: string,
    from: ApplicationStatus,
    to: ApplicationStatus,
  ): Promise<MoveResult>;
};
