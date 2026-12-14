"use client";

import type { ApplicationsStore } from "@/lib/applications-store";
import type { ProgressStore } from "@/lib/setup-store";

type Props = {
  store: ApplicationsStore | null;
  progress: ProgressStore | null;
  navigate: (path: string) => void;
};

// FR-ANL-1 red-test stub.
export function ApplicationsView({ store, progress, navigate }: Props) {
  void store;
  void progress;
  void navigate;
  return <p>Loading…</p>;
}
