"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { ReviewView } from "@/components/review-view";
import { browserReviewStore } from "@/lib/supabase/review-store";
import { browserProgressStore } from "@/lib/supabase/setup-progress";

// FR-APR-3 wires the review screen to the real Supabase stores and the router.
export function ReviewScreen({ applicationId }: { applicationId: string }) {
  const router = useRouter();
  const [store] = useState(browserReviewStore);
  const [progress] = useState(browserProgressStore);
  // Stable, so the review loads once instead of on every render.
  const navigate = useCallback(
    (path: string) => router.replace(path),
    [router],
  );
  return (
    <ReviewView
      applicationId={applicationId}
      store={store}
      progress={progress}
      navigate={navigate}
    />
  );
}
