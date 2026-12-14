"use client";

import type { ReviewStore } from "@/lib/review-store";
import type { ProgressStore } from "@/lib/setup-store";

type Props = {
  applicationId: string;
  store: ReviewStore | null;
  progress: ProgressStore | null;
  navigate: (path: string) => void;
};

// FR-APR-3 red-test stub.
export function ReviewView({
  applicationId,
  store,
  progress,
  navigate,
}: Props) {
  void applicationId;
  void store;
  void progress;
  void navigate;
  return <p>Loading…</p>;
}
