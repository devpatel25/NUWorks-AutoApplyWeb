// FR-TLR-9 where the transcript flag is read and saved, as an interface so the
// switch can be tested with a fake. The Supabase version is in lib/supabase.
// The app stores only this flag, never the transcript itself.
export type TranscriptLoaded =
  { kind: "signed-out" } | { kind: "error" } | { kind: "ok"; added: boolean };

/** no-profile: the student has no profile row to save the switch on yet. */
export type TranscriptSaved = "ok" | "signed-out" | "no-profile" | "error";

export type TranscriptStore = {
  load(): Promise<TranscriptLoaded>;
  save(added: boolean): Promise<TranscriptSaved>;
};
