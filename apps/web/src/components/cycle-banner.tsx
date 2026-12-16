"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { staleCycle } from "@/lib/coop-cycle";
import type { CycleStore } from "@/lib/cycle-store";

// FR-ONB-6: once the saved co-op cycle has started, the feed asks the student
// to pick the next one, so the feed doesn't go quietly empty. Rules live in
// lib/coop-cycle.ts. Anything else (no cycle, a failed read, signed out)
// shows nothing: the banner only helps, it never blocks.
export function CycleBanner({
  store,
  now = () => new Date(),
}: {
  /** The saved cycle, or null when Supabase isn't configured. */
  store: CycleStore | null;
  /** The clock, so tests can fix it. */
  now?: () => Date;
}) {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!store) return;
    let live = true;
    void store
      .load()
      .catch(() => ({ kind: "error" }) as const)
      .then((loaded) => {
        if (live && loaded.kind === "ok")
          setMessage(staleCycle(loaded.coopCycle, now()));
      });
    return () => {
      live = false;
    };
    // now is left out on purpose: the default makes a new function each
    // render, and a clock change alone shouldn't reload.
  }, [store]);

  if (message === null) return null;
  return (
    <section
      aria-label="Co-op cycle"
      className="space-y-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm"
    >
      <p>{message}</p>
      <Link href="/filters" className="underline underline-offset-4">
        Update your filters
      </Link>
    </section>
  );
}
