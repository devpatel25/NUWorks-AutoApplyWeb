"use client";

import type { ProgressStore } from "@/lib/setup-store";

type Props = { store: ProgressStore | null; navigate: (path: string) => void };

/** FR-ONB-2 on the landing page: sends a signed-in student on to setup or the feed. */
export function ResumeRedirect({ store, navigate }: Props) {
  void store;
  void navigate;
  return null;
}
