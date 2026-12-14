"use client";

import type { FeedStore } from "@/lib/feed-store";
import type { ProgressStore } from "@/lib/setup-store";

type Props = {
  /** The feed's data, or null when Supabase isn't configured. */
  store: FeedStore | null;
  /** Setup progress, to send students with unfinished setup back to it. */
  progress: ProgressStore | null;
  navigate: (path: string) => void;
};

export function FeedView({ store, progress, navigate }: Props) {
  void store;
  void progress;
  void navigate;
  return <section aria-label="Feed" />;
}
