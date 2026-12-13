"use client";

import type { ProgressStore } from "@/lib/setup-store";

type Props = {
  /** Where progress is saved, or null when Supabase isn't configured. */
  store: ProgressStore | null;
  navigate: (path: string) => void;
};

export function SetupWizard({ store, navigate }: Props) {
  void store;
  void navigate;
  return <section aria-label="Setup" />;
}
