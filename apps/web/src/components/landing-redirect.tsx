"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { ResumeRedirect } from "@/components/resume-redirect";
import { browserProgressStore } from "@/lib/supabase/setup-progress";

// FR-ONB-2 wires the landing page's redirect to the real Supabase store.
export function LandingRedirect() {
  const router = useRouter();
  const [store] = useState(browserProgressStore);
  // Stable, so the wizard loads once instead of on every render.
  const navigate = useCallback(
    (path: string) => router.replace(path),
    [router],
  );
  return <ResumeRedirect store={store} navigate={navigate} />;
}
