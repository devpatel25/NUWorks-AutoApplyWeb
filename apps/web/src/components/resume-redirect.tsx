"use client";

import { useEffect } from "react";
import { startPath } from "@/lib/setup";
import type { ProgressStore } from "@/lib/setup-store";

type Props = { store: ProgressStore | null; navigate: (path: string) => void };

/** FR-ONB-2 on the landing page: sends a signed-in student on to setup or the feed. */
export function ResumeRedirect({ store, navigate }: Props) {
  useEffect(() => {
    if (!store) return;
    let live = true;
    // Signed out, offline or a throw: stay on the landing page and its Sign in button.
    void store.load().then(
      (loaded) => {
        if (live && loaded.kind === "ok") {
          navigate(startPath(true, loaded.progress));
        }
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [store, navigate]);
  return null;
}
