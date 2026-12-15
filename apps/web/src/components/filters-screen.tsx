"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { FiltersView } from "@/components/filters-view";
import { browserFiltersStore } from "@/lib/supabase/filters-store";

// FR-ONB-4 wires the filters page to the real Supabase store and the router.
export function FiltersScreen() {
  const router = useRouter();
  const [store] = useState(browserFiltersStore);
  // Stable, so the page loads once instead of on every render.
  const navigate = useCallback(
    (path: string) => router.replace(path),
    [router],
  );
  return <FiltersView store={store} navigate={navigate} />;
}
