"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  CHANGE_MESSAGES,
  applyEdits,
  editableFields,
  fieldKey,
  parseRedoNote,
  unsupportedClaims,
} from "@/lib/document-edit";
import { REVIEW_MESSAGES } from "@/lib/review";

type Content = Record<string, unknown>;

type Props = {
  mode: "redo" | "edit";
  /** The document's structured content; needed for Edit. */
  content: Content | null;
  busy: boolean;
  loadProfile: () => Promise<unknown>;
  /** Each returns false when saving failed, so the form stays open. */
  onRedo: (note: string) => Promise<boolean>;
  onEdit: (content: Content, original: Content) => Promise<boolean>;
  onCancel: () => void;
};

const FIELD_CLASS =
  "w-full rounded-md border bg-background px-3 py-2 text-sm focus-visible:outline-2";

// FR-TLR-7: the Redo note or the Edit text form for one document. Rules live
// in lib/document-edit.ts; FR-TLR-5 edits are warned about, never blocked.
export function DocumentChange({
  mode,
  content,
  busy,
  loadProfile,
  onRedo,
  onEdit,
  onCancel,
}: Props) {
  const id = useId();
  const fields = mode === "edit" ? editableFields(content) : [];
  const [note, setNote] = useState("");
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [fieldKey(f.path), f.value])),
  );
  const [message, setMessage] = useState<{
    role: "alert" | "status";
    text: string;
  } | null>(null);
  // The edit the student already saw a warning for; sending it again goes ahead.
  const [warnedFor, setWarnedFor] = useState<string | null>(null);

  async function sendRedo() {
    const parsed = parseRedoNote(note);
    if (!parsed.ok) {
      setMessage({ role: "alert", text: parsed.error });
      return;
    }
    setMessage(null);
    if (!(await onRedo(parsed.note)))
      setMessage({ role: "alert", text: REVIEW_MESSAGES.actionFailed });
  }

  async function sendEdit() {
    if (!content) return;
    const edited = applyEdits(content, values);
    const key = JSON.stringify(edited);
    if (key === JSON.stringify(content)) {
      setMessage({ role: "status", text: CHANGE_MESSAGES.nothingChanged });
      return;
    }
    if (warnedFor !== key) {
      const profile = await loadProfile().catch(() => null);
      const claims = unsupportedClaims(content, edited, profile);
      if (claims.length > 0) {
        setWarnedFor(key);
        setMessage({ role: "status", text: CHANGE_MESSAGES.warning(claims) });
        return;
      }
    }
    setMessage(null);
    if (!(await onEdit(edited, content)))
      setMessage({ role: "alert", text: REVIEW_MESSAGES.actionFailed });
  }

  return (
    <form
      className="space-y-3 rounded-md border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        void (mode === "redo" ? sendRedo() : sendEdit());
      }}
    >
      {mode === "redo" ? (
        <div className="space-y-1">
          <label htmlFor={`${id}-note`} className="text-sm font-medium">
            What should change?
          </label>
          <textarea
            id={`${id}-note`}
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={FIELD_CLASS}
          />
        </div>
      ) : (
        fields.map((f, i) => {
          const key = fieldKey(f.path);
          const value = values[key] ?? "";
          return (
            <div key={key} className="space-y-1">
              <label htmlFor={`${id}-${i}`} className="text-sm font-medium">
                {f.label}
              </label>
              <textarea
                id={`${id}-${i}`}
                rows={Math.max(2, value.split("\n").length)}
                value={value}
                onChange={(e) =>
                  setValues((v) => ({ ...v, [key]: e.target.value }))
                }
                className={FIELD_CLASS}
              />
              {f.kind === "lines" && (
                <p className="text-xs text-muted-foreground">One per line.</p>
              )}
            </div>
          );
        })
      )}
      {message && (
        <p
          role={message.role}
          className={
            message.role === "alert"
              ? "text-sm text-destructive"
              : "text-sm text-muted-foreground"
          }
        >
          {message.text}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {mode === "redo" ? "Send redo" : "Send edit"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
