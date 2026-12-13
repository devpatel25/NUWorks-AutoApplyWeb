"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  type Progress,
  SETUP_DONE,
  SETUP_STEPS,
  STEP_INFO,
  type SetupStep,
  advance,
  nextStep,
  canOpen,
  previousStep,
  startPath,
  stepNumber,
} from "@/lib/setup";
import type { ProgressStore } from "@/lib/setup-store";

type Props = {
  /** Where progress is saved, or null when Supabase isn't configured. */
  store: ProgressStore | null;
  navigate: (path: string) => void;
};

const MESSAGES = {
  notSetUp: "Sign-in isn't set up on this server yet, so setup can't load.",
  loadFailed: "Couldn't load your setup progress. Check your connection.",
  saveFailed:
    "Couldn't save your progress. Check your connection and try again.",
} as const;

type View =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; progress: Progress; step: SetupStep };

// FR-ONB-2: the step list and the open step. Rules live in lib/setup.ts.
export function SetupWizard({ store, navigate }: Props) {
  const [view, setView] = useState<View>(
    store ? { kind: "loading" } : { kind: "error", message: MESSAGES.notSetUp },
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!store) return;
    setView({ kind: "loading" });
    // A throw (for example blocked browser storage) counts as a failed load.
    const loaded = await store.load().catch(() => ({ kind: "error" }) as const);
    if (loaded.kind === "error") {
      setView({ kind: "error", message: MESSAGES.loadFailed });
      return;
    }
    if (loaded.kind === "signed-out") {
      navigate(startPath(false, SETUP_DONE));
      return;
    }
    const { progress } = loaded;
    if (progress === SETUP_DONE) {
      navigate(startPath(true, progress));
      return;
    }
    setView({ kind: "ready", progress, step: progress });
  }, [store, navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  if (view.kind === "loading") {
    return <p className="text-muted-foreground">Loading your setup…</p>;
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

  const { progress, step } = view;
  const info = STEP_INFO[step];
  const back = previousStep(step);
  const isLast = step === SETUP_STEPS[SETUP_STEPS.length - 1];

  function open(next: SetupStep) {
    setSaveError(null);
    setView({ kind: "ready", progress, step: next });
  }

  async function finishStep() {
    if (!store) return;
    const next = advance(progress, step);
    if (next !== progress) {
      setSaving(true);
      setSaveError(null);
      const saved = await store.save(next).catch(() => false);
      setSaving(false);
      if (!saved) {
        setSaveError(MESSAGES.saveFailed);
        return;
      }
    }
    if (next === SETUP_DONE) {
      navigate("/feed");
      return;
    }
    const after = nextStep(step) ?? step;
    setSaveError(null);
    setView({ kind: "ready", progress: next, step: after });
  }

  return (
    <div className="space-y-6">
      <ol className="flex flex-wrap gap-2" aria-label="Setup steps">
        {SETUP_STEPS.map((s, i) => (
          <li key={s}>
            <Button
              type="button"
              size="sm"
              variant={s === step ? "default" : "outline"}
              disabled={!canOpen(progress, s) || saving}
              aria-current={s === step ? "step" : undefined}
              onClick={() => open(s)}
            >
              {i + 1}. {STEP_INFO[s].title}
            </Button>
          </li>
        ))}
      </ol>

      <section className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Step {stepNumber(step)} of {SETUP_STEPS.length}
        </p>
        <h2 className="text-xl font-semibold">{info.title}</h2>
        <p className="text-muted-foreground">{info.body}</p>
        {info.link && (
          <Button asChild variant="outline">
            <Link href={info.link.href}>{info.link.label}</Link>
          </Button>
        )}
      </section>

      <div className="flex gap-2">
        {back && (
          <Button
            type="button"
            variant="ghost"
            disabled={saving}
            onClick={() => open(back)}
          >
            Back
          </Button>
        )}
        <Button
          type="button"
          disabled={saving}
          onClick={() => void finishStep()}
        >
          {saving ? "Saving…" : isLast ? "Finish setup" : "Continue"}
        </Button>
      </div>

      {saveError && (
        <p role="alert" className="text-sm text-destructive">
          {saveError}
        </p>
      )}
    </div>
  );
}
