"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { REVIEW_MESSAGES, type Review, buildReview } from "@/lib/review";
import type { ReviewResult, ReviewStore } from "@/lib/review-store";
import { SETUP_DONE, startPath } from "@/lib/setup";
import type { ProgressStore } from "@/lib/setup-store";

type Props = {
  applicationId: string;
  /** The review's data, or null when Supabase isn't configured. */
  store: ReviewStore | null;
  /** Setup progress, to send students with unfinished setup back to it. */
  progress: ProgressStore | null;
  navigate: (path: string) => void;
};

type View =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "not-found" }
  | { kind: "ready"; review: Review };
type Note = { role: "alert" | "status"; text: string };

const isUuid = (id: string) => z.uuid().safeParse(id).success;

// FR-APR-2 / FR-APR-3: the posting next to every generated document, with
// Approve and Skip. Rules live in lib/review.ts.
export function ReviewView({
  applicationId,
  store,
  progress,
  navigate,
}: Props) {
  const [view, setView] = useState<View>(
    store
      ? { kind: "loading" }
      : { kind: "error", message: REVIEW_MESSAGES.notSetUp },
  );
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);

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
    if (!isUuid(applicationId)) {
      setView({ kind: "not-found" });
      return;
    }
    const loaded = await store
      .load(applicationId)
      .catch(() => ({ kind: "error" }) as const);
    if (loaded.kind === "signed-out") {
      navigate(startPath(false, SETUP_DONE));
      return;
    }
    if (loaded.kind === "error") {
      setView({ kind: "error", message: REVIEW_MESSAGES.loadFailed });
      return;
    }
    const review =
      loaded.kind === "ok" ? buildReview(loaded, new Date()) : null;
    setView(review ? { kind: "ready", review } : { kind: "not-found" });
  }, [applicationId, store, progress, navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  if (view.kind === "loading") {
    return <p className="text-muted-foreground">Loading this application…</p>;
  }
  if (view.kind === "not-found") {
    return (
      <div className="space-y-2">
        <p className="text-muted-foreground">{REVIEW_MESSAGES.notFound}</p>
        <Link
          href="/applications"
          className="text-sm underline underline-offset-4"
        >
          Back to your applications
        </Link>
      </div>
    );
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

  const { review } = view;

  async function act(action: "approve" | "skip") {
    if (!store) return;
    setBusy(true);
    setNote(null);
    const result: ReviewResult = await (
      action === "approve"
        ? store.approve(review.applicationId, review.versions)
        : store.skip(review.applicationId)
    ).catch(() => "error" as const);
    setBusy(false);
    if (result === "error") {
      setNote({ role: "alert", text: REVIEW_MESSAGES.actionFailed });
      return;
    }
    await load();
    const text =
      result === "ok"
        ? action === "approve"
          ? REVIEW_MESSAGES.approved
          : REVIEW_MESSAGES.skipped
        : result === "changed"
          ? REVIEW_MESSAGES.changed
          : REVIEW_MESSAGES.refused;
    setNote({ role: "status", text });
  }

  const place = [review.employer, review.location].filter(Boolean).join(" · ");
  return (
    <div className="space-y-6">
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

      <div className="grid gap-6 md:grid-cols-2">
        <section className="space-y-2 rounded-lg border p-4">
          <h2 className="text-xl font-semibold">{review.title}</h2>
          <p className="text-sm text-muted-foreground">{place}</p>
          <p className="text-sm text-muted-foreground">{review.deadlineText}</p>
          {/* NUworks text is untrusted: plain text only, never HTML. */}
          {review.description && (
            <p className="max-h-96 overflow-y-auto text-sm whitespace-pre-wrap">
              {review.description}
            </p>
          )}
        </section>

        <section className="space-y-3 rounded-lg border p-4">
          <h2 className="text-xl font-semibold">Your documents</h2>
          <ul aria-label="Documents" className="space-y-2">
            {review.documents.map((d) => (
              <li
                key={d.id}
                className="flex items-center justify-between gap-2 text-sm"
              >
                <span>
                  {d.label} · version {d.version}
                  {d.regenerating && (
                    <span className="text-muted-foreground">
                      {" "}
                      (being redone)
                    </span>
                  )}
                </span>
                {d.pdfUrl ? (
                  <a
                    href={d.pdfUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-4"
                  >
                    Open PDF
                  </a>
                ) : (
                  <span className="text-muted-foreground">
                    {REVIEW_MESSAGES.noPdf}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {review.blocker && (
        <p className="text-sm text-muted-foreground">{review.blocker}</p>
      )}
      <div className="flex gap-2">
        <Button
          disabled={busy || !review.canApprove}
          onClick={() => void act("approve")}
        >
          Approve
        </Button>
        <Button
          variant="outline"
          disabled={busy || !review.canSkip}
          onClick={() => void act("skip")}
        >
          Skip
        </Button>
      </div>
    </div>
  );
}
