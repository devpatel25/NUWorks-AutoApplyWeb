// FR-TLR-7 Redo and Edit on the review screen, and the FR-TLR-5 warning for
// edits. Pure functions, so the screen only shows them.
// - Redo: a one-line note; the laptop regenerates the document with it.
// - Edit: the student changes the document's text; the laptop re-renders it.
//   Fields come from the document's own JSON, so any document type works.
// - Warning: words in an edit that are in neither the profile nor the
//   original document. Student edits are never blocked, only warned about.

export const MAX_NOTE = 500;

export const CHANGE_MESSAGES = {
  noteEmpty: "Say what should change.",
  noteTooLong: `Keep the note under ${MAX_NOTE} characters.`,
  sentRedo:
    "Sent. Your laptop will redo this document. Approve turns on when it's ready.",
  sentEdit:
    "Sent. Your laptop will make a new PDF from your text. Approve turns on when it's ready.",
  nothingChanged: "Nothing changed yet. Edit the text, then send it.",
  warning: (words: readonly string[]) =>
    `These aren't in your profile: ${words.join(", ")}. Make sure they're true, then tap Send edit again.`,
} as const;

export type FieldPath = readonly (string | number)[];

export type EditableField = {
  path: FieldPath;
  /** Plain label, e.g. "Experience · Fictional Robotics · Bullets". */
  label: string;
  /** text: one string. lines: a list of strings, one per line. */
  kind: "text" | "lines";
  value: string;
};

/** A stable key for a field, for form state. */
export function fieldKey(path: FieldPath): string {
  return JSON.stringify(path);
}

/** Every editable piece of text in a document's content, in order. */
export function editableFields(content: unknown): EditableField[] {
  void content;
  return [];
}

/** The content with the edited values put back; the input is not changed. */
export function applyEdits(
  content: Record<string, unknown>,
  values: Record<string, string>,
): Record<string, unknown> {
  void values;
  return content;
}

/**
 * Numbers and capitalized words in the edited text that appear in neither the
 * profile nor the original document: likely claims to double-check.
 */
export function unsupportedClaims(
  original: unknown,
  edited: unknown,
  profile: unknown,
): string[] {
  void original;
  void edited;
  void profile;
  return [];
}

export type ParsedNote =
  { ok: true; note: string } | { ok: false; error: string };

export function parseRedoNote(text: string): ParsedNote {
  void text;
  return { ok: true, note: "" };
}
