"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { TRANSCRIPT_MESSAGES } from "@/lib/transcript";
import type { TranscriptStore } from "@/lib/transcript-store";

type View =
  | { kind: "loading" }
  | { kind: "signed-out" }
  | { kind: "error" }
  | { kind: "ready"; added: boolean };
type Note = { role: "alert" | "status"; text: string } | null;

// FR-TLR-9: one switch for "my transcript is ready". No file picker on
// purpose: the transcript stays on the laptop and NUworks.
export function TranscriptSetting({
  store,
}: {
  /** The flag, or null when Supabase isn't configured. */
  store: TranscriptStore | null;
}) {
  const id = useId();
  const [view, setView] = useState<View>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);

  const load = useCallback(async () => {
    if (!store) return;
    setView({ kind: "loading" });
    const loaded = await store.load().catch(() => ({ kind: "error" }) as const);
    setView(
      loaded.kind === "ok" ? { kind: "ready", added: loaded.added } : loaded,
    );
  }, [store]);

  useEffect(() => {
    void load();
  }, [load]);

  async function change(added: boolean) {
    if (!store) return;
    setBusy(true);
    setNote(null);
    const result = await store.save(added).catch(() => "error" as const);
    setBusy(false);
    if (result === "signed-out") {
      setView({ kind: "signed-out" });
      return;
    }
    if (result === "error" || result === "no-profile") {
      setNote({
        role: "alert",
        text:
          result === "error"
            ? TRANSCRIPT_MESSAGES.saveFailed
            : TRANSCRIPT_MESSAGES.noProfile,
      });
      return;
    }
    setView({ kind: "ready", added });
    setNote({
      role: "status",
      text: added ? TRANSCRIPT_MESSAGES.savedOn : TRANSCRIPT_MESSAGES.savedOff,
    });
  }

  const body = !store ? (
    <p className="text-sm text-muted-foreground">
      {TRANSCRIPT_MESSAGES.notSetUp}
    </p>
  ) : view.kind === "loading" ? (
    <p className="text-sm text-muted-foreground">Loading…</p>
  ) : view.kind === "signed-out" ? (
    <p className="text-sm text-muted-foreground">
      {TRANSCRIPT_MESSAGES.signedOut}
    </p>
  ) : view.kind === "error" ? (
    <div className="space-y-2">
      <p role="alert" className="text-sm text-destructive">
        {TRANSCRIPT_MESSAGES.loadFailed}
      </p>
      <Button variant="outline" size="sm" onClick={() => void load()}>
        Try again
      </Button>
    </div>
  ) : (
    <div className="space-y-2">
      <label
        htmlFor={`${id}-ready`}
        className="flex items-center gap-2 text-sm font-medium"
      >
        <input
          id={`${id}-ready`}
          type="checkbox"
          checked={view.added}
          disabled={busy}
          onChange={(e) => void change(e.target.checked)}
        />
        My transcript is ready on my laptop
      </label>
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
    </div>
  );

  return (
    <section className="space-y-2 rounded-lg border p-4">
      <h2 className="text-xl font-semibold">Your transcript</h2>
      <p className="text-sm text-muted-foreground">
        {TRANSCRIPT_MESSAGES.explain}
      </p>
      {body}
    </section>
  );
}
