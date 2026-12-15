"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  FEED_MESSAGES,
  type FeedAction,
  type FeedCard,
  actionMove,
  applyMove,
  buildFeed,
  formatDeadline,
} from "@/lib/feed";
import type { FeedStore } from "@/lib/feed-store";
import { SETUP_DONE, startPath } from "@/lib/setup";
import type { ProgressStore } from "@/lib/setup-store";

type Props = {
  /** The feed's data, or null when Supabase isn't configured. */
  store: FeedStore | null;
  /** Setup progress, to send students with unfinished setup back to it. */
  progress: ProgressStore | null;
  navigate: (path: string) => void;
};

type Rows = { jobs: unknown[]; applications: unknown[] };
type View =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; rows: Rows };
type Note = { role: "alert" | "status"; text: string };

// FR-APR-2: New and Skipped tabs of job cards. Rules live in lib/feed.ts.
export function FeedView({ store, progress, navigate }: Props) {
  const [view, setView] = useState<View>(
    store
      ? { kind: "loading" }
      : { kind: "error", message: FEED_MESSAGES.notSetUp },
  );
  const [tab, setTab] = useState<"fresh" | "skipped">("fresh");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);

  // Reads the feed rows only, so a refused move doesn't re-check setup.
  const loadRows = useCallback(async () => {
    if (!store) return;
    setView({ kind: "loading" });
    const loaded = await store.load().catch(() => ({ kind: "error" }) as const);
    if (loaded.kind === "signed-out") {
      navigate(startPath(false, SETUP_DONE));
      return;
    }
    if (loaded.kind === "error") {
      setView({ kind: "error", message: FEED_MESSAGES.loadFailed });
      return;
    }
    setView({
      kind: "ready",
      rows: { jobs: loaded.jobs, applications: loaded.applications },
    });
  }, [store, navigate]);

  // First load, and "Try again": send students with unfinished setup back to it.
  const load = useCallback(async () => {
    if (!store) return;
    if (progress) {
      setView({ kind: "loading" });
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
    await loadRows();
  }, [store, progress, navigate, loadRows]);

  useEffect(() => {
    void load();
  }, [load]);

  if (view.kind === "loading") {
    return <p className="text-muted-foreground">Loading your feed…</p>;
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

  const rows = view.rows;
  const feed = buildFeed(rows.jobs, rows.applications, new Date());
  const cards = tab === "fresh" ? feed.fresh : feed.skipped;

  async function act(card: FeedCard, action: FeedAction) {
    if (!store) return;
    const { from, to } = actionMove(action);
    setBusy(card.applicationId);
    setNote(null);
    const result = await store
      .move(card.applicationId, from, to)
      .catch(() => "error" as const);
    setBusy(null);
    if (result === "error") {
      setNote({ role: "alert", text: FEED_MESSAGES.moveFailed });
      return;
    }
    if (result === "refused") {
      await loadRows();
      setNote({ role: "status", text: FEED_MESSAGES.refused });
      return;
    }
    // Moved: update that one row here instead of reloading everything.
    setView((v) =>
      v.kind === "ready"
        ? {
            kind: "ready",
            rows: {
              ...v.rows,
              applications: applyMove(
                v.rows.applications,
                card.applicationId,
                to,
              ),
            },
          }
        : v,
    );
    if (action === "tailor") {
      setNote({ role: "status", text: FEED_MESSAGES.tailoring });
    }
  }

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Feed" className="flex gap-2">
        <Button
          aria-pressed={tab === "fresh"}
          variant={tab === "fresh" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("fresh")}
        >
          New ({feed.fresh.length})
        </Button>
        <Button
          aria-pressed={tab === "skipped"}
          variant={tab === "skipped" ? "default" : "outline"}
          size="sm"
          onClick={() => setTab("skipped")}
        >
          Skipped ({feed.skipped.length})
        </Button>
      </div>

      {note && (
        <p
          role={note.role}
          className={
            note.role === "alert"
              ? "text-sm text-destructive"
              : "text-sm text-muted-foreground"
          }
        >
          {note.text}
        </p>
      )}

      {cards.length === 0 ? (
        <p className="text-muted-foreground">
          {tab === "fresh"
            ? FEED_MESSAGES.emptyFresh
            : FEED_MESSAGES.emptySkipped}
        </p>
      ) : (
        <ul className="space-y-3">
          {cards.map((card) => (
            <li key={card.applicationId}>
              <JobCard
                card={card}
                locked={busy !== null}
                onAction={(action) => void act(card, action)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function JobCard({
  card,
  locked,
  onAction,
}: {
  card: FeedCard;
  locked: boolean;
  onAction: (action: FeedAction) => void;
}) {
  const place = [card.employer, card.location].filter(Boolean).join(" · ");
  const matches =
    card.matchedTerms.length > 0
      ? ` · matches: ${card.matchedTerms.join(", ")}`
      : "";
  return (
    <article className="space-y-2 rounded-lg border p-4">
      <h3 className="font-semibold">{card.title}</h3>
      <p className="text-sm">{place}</p>
      <p className="text-sm text-muted-foreground">
        {`Score ${card.score}${matches}`}
      </p>
      <p className="text-sm text-muted-foreground">
        {formatDeadline(card.deadline)}
      </p>
      {card.blockedReason && <p className="text-sm">{card.blockedReason}</p>}
      {card.manualReason && card.status === "new_match" && (
        <p className="text-sm">{card.manualReason}</p>
      )}
      <div className="flex flex-wrap gap-2 pt-1">
        {card.status === "new_match" ? (
          <>
            {card.canTailor ? (
              <Button
                size="sm"
                disabled={locked}
                onClick={() => onAction("tailor")}
              >
                Tailor resume
              </Button>
            ) : (
              card.nuworksUrl &&
              !card.deadlinePassed && (
                <Button size="sm" asChild>
                  <a
                    href={card.nuworksUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open on NUworks
                  </a>
                </Button>
              )
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={locked || !card.canSkip}
              onClick={() => onAction("skip")}
            >
              Skip
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={locked || !card.canRestore}
            onClick={() => onAction("restore")}
          >
            Restore
          </Button>
        )}
      </div>
    </article>
  );
}
