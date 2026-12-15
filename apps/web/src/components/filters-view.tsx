"use client";

import type { FiltersStore } from "@/lib/filters-store";

type Props = {
  /** The filters, or null when Supabase isn't configured. */
  store: FiltersStore | null;
  navigate: (path: string) => void;
};

// FR-ONB-4: the student's own filters. Rules live in lib/filters.ts.
export function FiltersView(props: Props) {
  void props;
  return null;
}
