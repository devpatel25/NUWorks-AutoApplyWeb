"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  APPLICATION_MESSAGES,
  type ListItem,
  OUTCOME_CHOICES,
  OUTCOME_MESSAGES,
  type Outcome,
  RETRY_MESSAGES,
  type RetryTarget,
  type OutcomeFilter,
  type StatusFilter,
  buildApplications,
  filterApplications,
  isOutcomeFilter,
  isStatusFilter,
  outcomeOptions,
  statusOptions,
  withOutcome,
  withRetry,
} from "@/lib/applications";
import type { ApplicationsStore } from "@/lib/applications-store";
import { SETUP_DONE, startPath } from "@/lib/setup";
import type { ProgressStore } from "@/lib/setup-store";

type Props = {
  /** The list's data, or null when Supabase isn't configured. */
  store: ApplicationsStore | null;
  /** Setup progress, to send students with unfinished setup back to it. */
  progress: ProgressStore | null;
  navigate: (path: string) => void;
};

type View =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; items: ListItem[] };

type RowNote = {
  applicationId: string;
  message: string;
  /** "error" is announced as an alert, "info" as a polite status. */
  tone: "error" | "info";
};

// FR-ANL-1: the student's applications with status and dates, filterable by
// status. FR-ANL-2: one tap marks a submitted application's outcome, and it can
// be changed later. FR-APR-8: Retry moves a failed application on again.
// Rules live in lib/applications.ts.
export function ApplicationsView({ store, progress, navigate }: Props) {
  const [view, setView] = useState<View>(
    store
      ? { kind: "loading" }
      : { kind: "error", message: APPLICATION_MESSAGES.notSetUp },
  );
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>("all");
  const [saving, setSaving] = useState<string | null>(null);
  const [rowNote, setRowNote] = useState<RowNote | null>(null);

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
      setView({ kind: "error", message: APPLICATION_MESSAGES.loadFailed });
      return;
    }
    setView({
      kind: "ready",
      items: buildApplications(loaded.applications),
    });
  }, [store, progress, navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  // The row updates in place on success, so filters and scroll stay put.
  const markOutcome = async (applicationId: string, outcome: Outcome) => {
    if (!store) return;
    setSaving(applicationId);
    setRowNote(null);
    const result = await store
      .setOutcome(applicationId, outcome)
      .catch(() => "error" as const);
    setSaving(null);
    if (result === "signed-out") {
      navigate(startPath(false, SETUP_DONE));
      return;
    }
    if (result === "ok") {
      setView((v) =>
        v.kind === "ready"
          ? {
              kind: "ready",
              items: withOutcome(v.items, applicationId, outcome),
            }
          : v,
      );
      return;
    }
    setRowNote({
      applicationId,
      tone: "error",
      message:
        result === "refused"
          ? OUTCOME_MESSAGES.refused
          : OUTCOME_MESSAGES.saveFailed,
    });
  };

  const retry = async (applicationId: string, to: RetryTarget) => {
    if (!store) return;
    setSaving(applicationId);
    setRowNote(null);
    const result = await store
      .retry(applicationId, to)
      .catch(() => "error" as const);
    setSaving(null);
    if (result === "signed-out") {
      navigate(startPath(false, SETUP_DONE));
      return;
    }
    if (result === "ok") {
      setView((v) =>
        v.kind === "ready"
          ? { kind: "ready", items: withRetry(v.items, applicationId, to) }
          : v,
      );
      setRowNote({ applicationId, tone: "info", message: RETRY_MESSAGES[to] });
      return;
    }
    setRowNote({
      applicationId,
      tone: "error",
      message:
        result === "refused" ? RETRY_MESSAGES.refused : RETRY_MESSAGES.failed,
    });
  };

  if (view.kind === "loading") {
    return <p className="text-muted-foreground">Loading your applications…</p>;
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

  if (view.items.length === 0) {
    return (
      <div className="space-y-2">
        <p className="text-muted-foreground">{APPLICATION_MESSAGES.empty}</p>
        <Link href="/feed" className="text-sm underline underline-offset-4">
          Go to your feed
        </Link>
      </div>
    );
  }

  const shown = filterApplications(view.items, filter, outcomeFilter);
  return (
    <div className="space-y-4">
      <label className="flex flex-col gap-1 text-sm font-medium">
        Status
        <select
          className="h-9 rounded-md border bg-background px-2 font-normal"
          value={filter}
          onChange={(e) => {
            if (isStatusFilter(e.target.value)) setFilter(e.target.value);
          }}
        >
          {statusOptions(view.items).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1 text-sm font-medium">
        Outcome
        <select
          className="h-9 rounded-md border bg-background px-2 font-normal"
          value={outcomeFilter}
          onChange={(e) => {
            if (isOutcomeFilter(e.target.value))
              setOutcomeFilter(e.target.value);
          }}
        >
          {outcomeOptions(view.items).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>

      {shown.length === 0 ? (
        <p className="text-muted-foreground">
          {APPLICATION_MESSAGES.emptyFilter}
        </p>
      ) : (
        <ul className="space-y-3">
          {shown.map((item) => (
            <li key={item.applicationId}>
              <ApplicationRow
                item={item}
                saving={saving === item.applicationId}
                note={
                  rowNote?.applicationId === item.applicationId ? rowNote : null
                }
                onMark={(outcome) =>
                  void markOutcome(item.applicationId, outcome)
                }
                onRetry={(to) => void retry(item.applicationId, to)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type RowProps = {
  item: ListItem;
  saving: boolean;
  note: RowNote | null;
  onMark: (outcome: Outcome) => void;
  onRetry: (to: RetryTarget) => void;
};

function ApplicationRow({ item, saving, note, onMark, onRetry }: RowProps) {
  return (
    <article className="space-y-1 rounded-lg border p-4">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-semibold">{item.title}</h3>
        <span className="shrink-0 rounded-full border px-2 py-0.5 text-xs">
          {item.statusLabel}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">{item.employer}</p>
      <p className="text-sm text-muted-foreground">{item.dates.join(" · ")}</p>
      {item.failureReason && (
        <p className="text-sm text-destructive">Reason: {item.failureReason}</p>
      )}
      {item.outcome && <p className="text-sm">Outcome: {item.outcome}</p>}
      {item.canMarkOutcome && (
        <div
          role="group"
          aria-label={`Outcome for ${item.title}`}
          className="flex flex-wrap gap-2 pt-1"
        >
          {OUTCOME_CHOICES.map((choice) => {
            const current = item.outcomeValue === choice.value;
            return (
              <Button
                key={choice.value}
                size="sm"
                variant={current ? "default" : "outline"}
                aria-pressed={current}
                disabled={saving}
                onClick={() => onMark(choice.value)}
              >
                {choice.label}
              </Button>
            );
          })}
        </div>
      )}
      {item.retryTo && (
        <Button
          size="sm"
          variant="outline"
          disabled={saving}
          onClick={() => item.retryTo && onRetry(item.retryTo)}
        >
          Retry
        </Button>
      )}
      {note &&
        (note.tone === "error" ? (
          <p role="alert" className="text-sm text-destructive">
            {note.message}
          </p>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {note.message}
          </p>
        ))}
      {item.status === "pending_approval" && (
        <Link
          href={`/review/${item.applicationId}`}
          className="inline-block text-sm font-medium underline underline-offset-4"
        >
          Review and approve
        </Link>
      )}
    </article>
  );
}
