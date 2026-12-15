"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { FeedView } from "@/components/feed-view";
import { browserFeedStore } from "@/lib/supabase/feed-store";
import { browserProgressStore } from "@/lib/supabase/setup-progress";

// FR-APR-2 wires the feed to the real Supabase stores and the router.
export function FeedScreen() {
  const router = useRouter();
  const [store] = useState(browserFeedStore);
  const [progress] = useState(browserProgressStore);
  // Stable, so the feed loads once instead of on every render.
  const navigate = useCallback(
    (path: string) => router.replace(path),
    [router],
  );
  return <FeedView store={store} progress={progress} navigate={navigate} />;
}
