"use client";

import type { TranscriptStore } from "@/lib/transcript-store";

// FR-TLR-9 red-phase stub: shows nothing.
export function TranscriptSetting({
  store,
}: {
  store: TranscriptStore | null;
}) {
  void store;
  return null;
}
