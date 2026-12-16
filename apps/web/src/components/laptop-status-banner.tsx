"use client";

import type { LaptopStore } from "@/lib/laptop-store";

// FR-AGT-6 red-phase stub: shows nothing.
export function LaptopStatusBanner({
  store,
  now,
}: {
  store: LaptopStore | null;
  now?: () => Date;
}) {
  void store;
  void now;
  return null;
}
