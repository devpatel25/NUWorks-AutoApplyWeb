"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { DocumentChange } from "@/components/document-change";
import { Button } from "@/components/ui/button";
import { CHANGE_MESSAGES } from "@/lib/document-edit";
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
type Changing = { docId: string; mode: "redo" | "edit" };

// After Approve or Skip the status note says it all; "nothing to approve" would contradict it.
const actionDone = (n: Note | null) =>
  n?.text.startsWith(REVIEW_MESSAGES.approved) ||
  n?.text.startsWith(REVIEW_MESSAGES.skipped);

const isUuid = (id: string) => z.uuid().safeParse(id).success;

// FR-APR-2 / FR-APR-3 / FR-TLR-7: the posting next to every generated
// document, with Redo, Edit text, Approve and Skip. Rules live in lib/review.ts.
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
  const [changing, setChanging] = useState<Changing | null>(null);

  // quiet: refresh in place after an action, so the screen doesn't remount.
  // Returns false when a quiet refresh failed and the old view was kept.
  const load = useCallback(
    async (quiet = false) => {
      if (!store) return true;
      if (!quiet) setView({ kind: "loading" });
      if (progress) {
        const p = await progress
          .load()
          .catch(() => ({ kind: "error" }) as const);
        if (p.kind === "signed-out") {
          navigate(startPath(false, SETUP_DONE));
          return true;
        }
        if (p.kind === "ok" && p.progress !== SETUP_DONE) {
          navigate(startPath(true, p.progress));
          return true;
        }
      }
      if (!isUuid(applicationId)) {
        setView({ kind: "not-found" });
        return true;
      }
      const loaded = await store
        .load(applicationId)
        .catch(() => ({ kind: "error" }) as const);
      if (loaded.kind === "signed-out") {
        navigate(startPath(false, SETUP_DONE));
        return true;
      }
      if (loaded.kind === "error") {
        if (quiet) return false;
        setView({ kind: "error", message: REVIEW_MESSAGES.loadFailed });
        return true;
      }
      const review =
        loaded.kind === "ok" ? buildReview(loaded, new Date()) : null;
      setView(review ? { kind: "ready", review } : { kind: "not-found" });
      return true;
    },
    [applicationId, store, progress, navigate],
  );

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
        ? store.approve(
            review.applicationId,
            review.versions,
            review.transcript !== null,
          )
        : store.skip(review.applicationId)
    ).catch(() => "error" as const);
    setBusy(false);
    if (result === "error") {
      setNote({ role: "alert", text: REVIEW_MESSAGES.actionFailed });
      return;
    }
    const refreshed = await load(true);
    const text =
      result === "ok"
        ? action === "approve"
          ? REVIEW_MESSAGES.approved
          : REVIEW_MESSAGES.skipped
        : result === "changed"
          ? REVIEW_MESSAGES.changed
          : REVIEW_MESSAGES.refused;
    setNote({
      role: "status",
      text: refreshed ? text : `${text} ${REVIEW_MESSAGES.loadFailed}`,
    });
  }

  // FR-TLR-7: a Redo or Edit was saved but never reached the laptop.
  async function resend() {
    if (!store) return;
    setBusy(true);
    setNote(null);
    const result = await store
      .resend(review.applicationId)
      .catch(() => "error" as const);
    setBusy(false);
    if (result === "error") {
      setNote({ role: "alert", text: REVIEW_MESSAGES.actionFailed });
      return;
    }
    const refreshed = await load(true);
    const text =
      result === "ok" ? REVIEW_MESSAGES.resent : REVIEW_MESSAGES.refused;
    setNote({
      role: "status",
      text: refreshed ? text : `${text} ${REVIEW_MESSAGES.loadFailed}`,
    });
  }

  // FR-TLR-7: send a Redo or an Edit. Returns false when saving failed, so the
  // form stays open; otherwise the form closes and the screen reloads.
  async function change(
    mode: Changing["mode"],
    send: (s: ReviewStore) => Promise<ReviewResult>,
  ): Promise<boolean> {
    if (!store) return false;
    setBusy(true);
    setNote(null);
    const result = await send(store).catch(() => "error" as const);
    setBusy(false);
    if (result === "error") return false;
    setChanging(null);
    const refreshed = await load(true);
    const text =
      result === "ok"
        ? mode === "redo"
          ? CHANGE_MESSAGES.sentRedo
          : CHANGE_MESSAGES.sentEdit
        : REVIEW_MESSAGES.refused;
    setNote({
      role: "status",
      text: refreshed ? text : `${text} ${REVIEW_MESSAGES.loadFailed}`,
    });
    return true;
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
              <li key={d.id} className="space-y-2 text-sm">
                <div className="flex items-center justify-between gap-2">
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
                </div>
                {d.canChange && changing?.docId !== d.id && (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        setNote(null);
                        setChanging({ docId: d.id, mode: "redo" });
                      }}
                    >
                      Redo
                    </Button>
                    {d.content && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          setNote(null);
                          setChanging({ docId: d.id, mode: "edit" });
                        }}
                      >
                        Edit text
                      </Button>
                    )}
                  </div>
                )}
                {d.canChange && changing?.docId === d.id && (
                  <DocumentChange
                    key={changing.mode}
                    mode={changing.mode}
                    content={d.content}
                    busy={busy}
                    loadProfile={() =>
                      store ? store.loadProfile() : Promise.resolve(null)
                    }
                    onRedo={(text) =>
                      change("redo", (s) =>
                        s.requestRedo(
                          review.applicationId,
                          d.id,
                          d.version,
                          text,
                        ),
                      )
                    }
                    onEdit={(edited, original) =>
                      change("edit", (s) =>
                        s.requestEdit(
                          review.applicationId,
                          d.id,
                          d.version,
                          edited,
                          original,
                        ),
                      )
                    }
                    onCancel={() => setChanging(null)}
                  />
                )}
              </li>
            ))}
            {/* FR-TLR-9: the student's own file; the app never has it. */}
            {review.transcript === "added" && (
              <li className="text-sm">Transcript · your file</li>
            )}
            {review.transcript === "missing" && (
              <li className="flex items-center justify-between gap-2 text-sm">
                <span>Transcript · not added yet</span>
                <Link href="/profile" className="underline underline-offset-4">
                  Add it on your profile
                </Link>
              </li>
            )}
          </ul>
        </section>
      </div>

      {review.blocker && !actionDone(note) && (
        <p className="text-sm text-muted-foreground">{review.blocker}</p>
      )}
      <div className="flex gap-2">
        {review.canResend && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void resend()}
          >
            Send to laptop again
          </Button>
        )}
        <Button
          // Not while a Redo or Edit form is open: its text isn't sent yet.
          disabled={busy || !review.canApprove || changing !== null}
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
