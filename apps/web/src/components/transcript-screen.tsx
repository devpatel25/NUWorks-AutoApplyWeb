"use client";

import { useState } from "react";
import { TranscriptSetting } from "@/components/transcript-setting";
import { browserTranscriptStore } from "@/lib/supabase/transcript-store";

// FR-TLR-9 wires the transcript switch to the student's Supabase account.
export function TranscriptScreen() {
  const [store] = useState(browserTranscriptStore);
  return <TranscriptSetting store={store} />;
}
