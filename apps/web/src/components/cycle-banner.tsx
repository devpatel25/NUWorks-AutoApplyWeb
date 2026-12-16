"use client";

import type { CycleStore } from "@/lib/cycle-store";

// FR-ONB-6 red-phase stub: shows nothing.
export function CycleBanner({
  store,
  now,
}: {
  store: CycleStore | null;
  now?: () => Date;
}) {
  void store;
  void now;
  return null;
}
