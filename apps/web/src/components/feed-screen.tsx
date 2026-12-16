"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { CycleBanner } from "@/components/cycle-banner";
import { FeedView } from "@/components/feed-view";
import { browserCycleStore } from "@/lib/supabase/cycle-store";
import { browserFeedStore } from "@/lib/supabase/feed-store";
import { browserProgressStore } from "@/lib/supabase/setup-progress";

// FR-APR-2 wires the feed to the real Supabase stores and the router, with the
// FR-ONB-6 co-op cycle banner above it.
export function FeedScreen() {
  const router = useRouter();
  const [store] = useState(browserFeedStore);
  const [progress] = useState(browserProgressStore);
  const [cycle] = useState(browserCycleStore);
  // Stable, so the feed loads once instead of on every render.
  const navigate = useCallback(
    (path: string) => router.replace(path),
    [router],
  );
  return (
    <>
      <CycleBanner store={cycle} />
      <FeedView store={store} progress={progress} navigate={navigate} />
    </>
  );
}
