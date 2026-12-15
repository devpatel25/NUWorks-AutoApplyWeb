"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  ANALYTICS_MESSAGES,
  DEFAULT_MINUTES,
  MAX_MINUTES,
  MIN_MINUTES,
  computeMetrics,
  metricTiles,
  parseMinutes,
} from "@/lib/analytics";
import type { AnalyticsStore, MinutesStore } from "@/lib/analytics-store";
import { SETUP_DONE, startPath } from "@/lib/setup";
import type { ProgressStore } from "@/lib/setup-store";

type Props = {
  /** The page's data, or null when Supabase isn't configured. */
  store: AnalyticsStore | null;
  /** Setup progress, to send students with unfinished setup back to it. */
  progress: ProgressStore | null;
  /** The minutes-per-application estimate on this device. */
  minutes: MinutesStore;
  navigate: (path: string) => void;
  now: () => Date;
};

type View =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; rows: unknown[] };

// FR-ANL-4: the four success metrics. Rules live in lib/analytics.ts.
export function AnalyticsView({
  store,
  progress,
  minutes,
  navigate,
  now,
}: Props) {
  const [view, setView] = useState<View>(
    store
      ? { kind: "loading" }
      : { kind: "error", message: ANALYTICS_MESSAGES.notSetUp },
  );
  // The last good estimate drives the numbers; the text box may hold a typo.
  const [perApplication, setPerApplication] = useState(
    () => minutes.load() ?? DEFAULT_MINUTES,
  );
  const [minutesText, setMinutesText] = useState(String(perApplication));

  const load = useCallback(async () => {
    if (!store) return;
    setView({ kind: "loading" });
    if (progress) {
      const p = await progress.load().catch(() => ({ kind: "error" }) as const);
      if (p.kind === "signed-out") {
        navigate(startPath(false, SETUP_DONE));
        return;
      }
      if (p.kind === "ok" && p.progress !== SETUP_DONE) {
        navigate(startPath(true, p.progress));
        return;
      }
    }
    const loaded = await store.load().catch(() => ({ kind: "error" }) as const);
    if (loaded.kind === "signed-out") {
      navigate(startPath(false, SETUP_DONE));
      return;
    }
    if (loaded.kind === "error") {
      setView({ kind: "error", message: ANALYTICS_MESSAGES.loadFailed });
      return;
    }
    setView({ kind: "ready", rows: loaded.rows });
  }, [store, progress, navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  if (view.kind === "loading") {
    return <p className="text-muted-foreground">Loading your analytics…</p>;
  }
  if (view.kind === "error") {
    return (
      <div className="space-y-4">
        <p role="alert" className="text-sm text-destructive">
          {view.message}
        </p>
        {store && (
          <Button variant="outline" onClick={() => void load()}>
            Try again
          </Button>
        )}
      </div>
    );
  }

  const tiles = metricTiles(
    computeMetrics(view.rows, {
      now: now(),
      minutesPerApplication: perApplication,
    }),
    perApplication,
  );
  const minutesValid = parseMinutes(minutesText) !== null;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3">
        {tiles.map((t) => (
          <section
            key={t.label}
            aria-label={t.label}
            className="space-y-1 rounded-lg border p-4"
          >
            <h2 className="text-sm text-muted-foreground">{t.label}</h2>
            <p className="text-2xl font-semibold">{t.value}</p>
            <p className="text-xs text-muted-foreground">{t.detail}</p>
          </section>
        ))}
      </div>

      <label className="flex flex-col gap-1 text-sm font-medium">
        Minutes one manual application takes
        <input
          type="number"
          inputMode="numeric"
          min={MIN_MINUTES}
          max={MAX_MINUTES}
          step={1}
          className="h-9 w-32 rounded-md border bg-background px-2 font-normal"
          value={minutesText}
          aria-invalid={!minutesValid}
          onChange={(e) => {
            setMinutesText(e.target.value);
            const parsed = parseMinutes(e.target.value);
            if (parsed === null) return;
            setPerApplication(parsed);
            minutes.save(parsed);
          }}
        />
      </label>
      {!minutesValid && (
        <p role="alert" className="text-sm text-destructive">
          {ANALYTICS_MESSAGES.badMinutes}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Hours saved is an estimate: submitted applications times the minutes
        above, spread over the weeks since your first submission.
      </p>
    </div>
  );
}
