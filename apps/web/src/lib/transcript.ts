// FR-TLR-9 the transcript switch: the student's transcript stays on their
// laptop and NUworks. This app keeps only whether it's ready
// (profiles.transcript_added), never the file.
export const TRANSCRIPT_MESSAGES = {
  notSetUp: "Sign-in isn't set up on this server yet, so this can't be saved.",
  loadFailed: "Couldn't load your transcript setting. Check your connection.",
  saveFailed: "Couldn't save that. Check your connection and try again.",
  signedOut: "Sign in to save your transcript setting.",
  savedOn:
    "Saved. Postings that ask for a transcript can now be approved, and your laptop adds your file.",
  savedOff:
    "Saved. Postings that ask for a transcript will wait until you turn this on again.",
  explain:
    "Your laptop uploads your transcript to NUworks once, as your own document, and reuses it. The file never comes to this app; it only remembers this switch.",
} as const;
