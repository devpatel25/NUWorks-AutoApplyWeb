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
  noteTooLong: `Keep the note to ${MAX_NOTE} characters or fewer.`,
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

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function humanize(key: string): string {
  const text = key.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A list entry's name for labels: employer, school, title or name, else its number. */
function entryName(entry: Json, index: number): string {
  for (const key of ["employer", "school", "title", "name"]) {
    const v = entry[key];
    if (typeof v === "string" && v.trim() !== "") return v.trim();
  }
  return String(index + 1);
}

function walk(
  value: unknown,
  path: (string | number)[],
  labels: string[],
  out: EditableField[],
): void {
  const label = labels.join(" · ");
  if (typeof value === "string") {
    out.push({ path, label, kind: "text", value });
  } else if (Array.isArray(value)) {
    if (value.every((v) => typeof v === "string")) {
      // One item per line, unless an item has its own line break: then each
      // item is its own field, so saving can't split it.
      if (value.some((v) => v.includes("\n"))) {
        value.forEach((v, i) =>
          out.push({
            path: [...path, i],
            label: [...labels, String(i + 1)].join(" · "),
            kind: "text",
            value: v,
          }),
        );
      } else {
        out.push({ path, label, kind: "lines", value: value.join("\n") });
      }
      return;
    }
    value.forEach((entry, i) => {
      if (isObject(entry))
        walk(entry, [...path, i], [...labels, entryName(entry, i)], out);
    });
  } else if (isObject(value)) {
    for (const [key, v] of Object.entries(value))
      walk(v, [...path, key], [...labels, humanize(key)], out);
  }
}

/** Every editable piece of text in a document's content, in order. */
export function editableFields(content: unknown): EditableField[] {
  if (!isObject(content)) return [];
  const out: EditableField[] = [];
  walk(content, [], [], out);
  return out;
}

function setAt(target: unknown, path: FieldPath, value: unknown): void {
  let node: unknown = target;
  for (const step of path.slice(0, -1)) {
    node = (node as Record<string | number, unknown>)[step];
  }
  const last = path[path.length - 1];
  if (last !== undefined)
    (node as Record<string | number, unknown>)[last] = value;
}

/** The content with the edited values put back; the input is not changed. */
export function applyEdits(
  content: Json,
  values: Record<string, string>,
): Json {
  const copy = structuredClone(content);
  for (const field of editableFields(content)) {
    const raw = values[fieldKey(field.path)];
    // An untouched field stays exactly as it was, spaces and all.
    if (raw === undefined || raw === field.value) continue;
    setAt(
      copy,
      field.path,
      field.kind === "text"
        ? raw.trim()
        : raw
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line !== ""),
    );
  }
  return copy;
}

function allText(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (typeof value === "number") out.push(String(value));
  else if (Array.isArray(value)) value.forEach((v) => allText(v, out));
  else if (isObject(value))
    Object.values(value).forEach((v) => allText(v, out));
  return out;
}

const TOKEN = /[A-Za-z][A-Za-z0-9+#&.'-]*|\d[\d.,%]*/g;
const TRAILING = /[.,;:!?'-]+$/;

function tokens(text: string): { word: string; sentenceStart: boolean }[] {
  return [...text.matchAll(TOKEN)].flatMap((m) => {
    const word = m[0].replace(TRAILING, "");
    if (word === "") return [];
    const before = text.slice(0, m.index).trimEnd();
    return [{ word, sentenceStart: before === "" || /[.!?\n]$/.test(before) }];
  });
}

/**
 * Numbers and capitalized words in the edited text that appear in neither the
 * profile nor the original document: likely claims to double-check. The first
 * word of a sentence is skipped, since it is capitalized anyway.
 */
export function unsupportedClaims(
  original: unknown,
  edited: unknown,
  profile: unknown,
): string[] {
  const known = new Set(
    [...allText(profile), ...allText(original)].flatMap((t) =>
      tokens(t).map((x) => x.word.toLowerCase()),
    ),
  );
  const found: string[] = [];
  for (const text of allText(edited)) {
    for (const { word, sentenceStart } of tokens(text)) {
      // One-letter words ("I", "A") are never claims.
      const claim =
        /\d/.test(word) ||
        (!sentenceStart && word.length > 1 && /^[A-Z]/.test(word));
      if (claim && !known.has(word.toLowerCase()) && !found.includes(word))
        found.push(word);
    }
  }
  return found;
}

export type ParsedNote =
  { ok: true; note: string } | { ok: false; error: string };

export function parseRedoNote(text: string): ParsedNote {
  const note = text.trim();
  if (note === "") return { ok: false, error: CHANGE_MESSAGES.noteEmpty };
  if (note.length > MAX_NOTE)
    return { ok: false, error: CHANGE_MESSAGES.noteTooLong };
  return { ok: true, note };
}
