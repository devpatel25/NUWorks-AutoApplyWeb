"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { AnalyticsView } from "@/components/analytics-view";
import {
  browserAnalyticsStore,
  localMinutesStore,
} from "@/lib/supabase/analytics-store";
import { browserProgressStore } from "@/lib/supabase/setup-progress";

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

const now = () => new Date();

// FR-ANL-4 wires the analytics page to Supabase, localStorage and the router.
export function AnalyticsScreen() {
  const router = useRouter();
  const [store] = useState(browserAnalyticsStore);
  const [progress] = useState(browserProgressStore);
  const [minutes] = useState(() => localMinutesStore(browserStorage()));
  // Stable, so the page loads once instead of on every render.
  const navigate = useCallback(
    (path: string) => router.replace(path),
    [router],
  );
  return (
    <AnalyticsView
      store={store}
      progress={progress}
      minutes={minutes}
      navigate={navigate}
      now={now}
    />
  );
}
