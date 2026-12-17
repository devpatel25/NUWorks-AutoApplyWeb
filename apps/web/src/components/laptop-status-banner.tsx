"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  LAPTOP_MESSAGES,
  type LaptopStatus,
  laptopStatus,
} from "@/lib/laptop-status";
import type { LaptopStore } from "@/lib/laptop-store";

type View =
  | { kind: "hidden" }
  | { kind: "error" }
  | { kind: "ready"; status: LaptopStatus };

// FR-AGT-6 / FR-AGT-2: one line on the feed about the student's laptop. Rules
// live in lib/laptop-status.ts. Signed out or not set up shows nothing: the
// feed itself says so.
export function LaptopStatusBanner({
  store,
  now = () => new Date(),
}: {
  /** The laptop's status data, or null when Supabase isn't configured. */
  store: LaptopStore | null;
  /** The clock, so tests can fix it. */
  now?: () => Date;
}) {
  const [view, setView] = useState<View>({ kind: "hidden" });

  const load = useCallback(async () => {
    if (!store) return;
    const loaded = await store.load().catch(() => ({ kind: "error" }) as const);
    if (loaded.kind === "signed-out") setView({ kind: "hidden" });
    else if (loaded.kind === "error") setView({ kind: "error" });
    else setView({ kind: "ready", status: laptopStatus(loaded, now()) });
    // now is left out on purpose: the default makes a new function each
    // render, and a clock change alone shouldn't reload.
  }, [store]);

  useEffect(() => {
    void load();
  }, [load]);

  if (view.kind === "hidden") return null;

  const warn = view.kind === "error" || view.status.tone === "warn";
  return (
    <section
      aria-label="Your laptop"
      className={
        warn
          ? "space-y-2 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm"
          : "rounded-lg border p-3 text-sm text-muted-foreground"
      }
    >
      {view.kind === "error" ? (
        <div className="flex items-center justify-between gap-2">
          <p>{LAPTOP_MESSAGES.loadFailed}</p>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            Check again
          </Button>
        </div>
      ) : (
        <>
          <p>{view.status.text}</p>
          {view.status.command && (
            <pre className="overflow-x-auto rounded bg-muted px-2 py-1">
              <code>{view.status.command}</code>
            </pre>
          )}
          {view.status.link && (
            <Link
              href={view.status.link.href}
              className="underline underline-offset-4"
            >
              {view.status.link.label}
            </Link>
          )}
        </>
      )}
    </section>
  );
}
