"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { ApplicationsView } from "@/components/applications-view";
import { browserApplicationsStore } from "@/lib/supabase/applications-store";
import { browserProgressStore } from "@/lib/supabase/setup-progress";

// FR-ANL-1 wires the applications list to the real Supabase stores and the router.
export function ApplicationsScreen() {
  const router = useRouter();
  const [store] = useState(browserApplicationsStore);
  const [progress] = useState(browserProgressStore);
  // Stable, so the list loads once instead of on every render.
  const navigate = useCallback(
    (path: string) => router.replace(path),
    [router],
  );
  return (
    <ApplicationsView store={store} progress={progress} navigate={navigate} />
  );
}
