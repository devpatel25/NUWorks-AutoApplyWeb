"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { SetupWizard } from "@/components/setup-wizard";
import { browserProgressStore } from "@/lib/supabase/setup-progress";

// FR-ONB-2 wires the wizard to the real Supabase store and the router.
export function SetupScreen() {
  const router = useRouter();
  const [store] = useState(browserProgressStore);
  // Stable, so the wizard loads once instead of on every render.
  const navigate = useCallback(
    (path: string) => router.replace(path),
    [router],
  );
  return <SetupWizard store={store} navigate={navigate} />;
}
