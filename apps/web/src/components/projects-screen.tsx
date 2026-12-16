"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { ProjectsView } from "@/components/projects-view";
import { browserProjectsStore } from "@/lib/supabase/projects-store";

// FR-TLR-8 wires the projects page to the real Supabase store and the router.
export function ProjectsScreen() {
  const router = useRouter();
  const [store] = useState(browserProjectsStore);
  // Stable, so the page loads once instead of on every render.
  const navigate = useCallback(
    (path: string) => router.replace(path),
    [router],
  );
  return <ProjectsView store={store} navigate={navigate} />;
}
