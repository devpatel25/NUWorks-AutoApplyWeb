"use client";

import type { AnalyticsStore, MinutesStore } from "@/lib/analytics-store";
import type { ProgressStore } from "@/lib/setup-store";

type Props = {
  /** The page's data, or null when Supabase isn't configured. */
  store: AnalyticsStore | null;
  /** Setup progress, to send students with unfinished setup back to it. */
  progress: ProgressStore | null;
  /** The minutes-per-application estimate on this device. */
  minutes: MinutesStore;
  navigate: (path: string) => void;
  now: () => Date;
};

// FR-ANL-4: the four success metrics. Rules live in lib/analytics.ts.
export function AnalyticsView(props: Props) {
  void props;
  return null;
}
