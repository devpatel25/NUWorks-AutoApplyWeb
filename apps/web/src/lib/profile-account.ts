// FR-TLR-1 where the profile form reads the saved profile and gets the
// student's access token, as an interface so the form can be tested with a
// fake. The Supabase version is in lib/supabase.
import type { Profile } from "@nuworks/contract";

export type AccountProfile =
  | { kind: "signed-out" }
  | { kind: "error" }
  /** profile is null when nothing valid is saved yet. */
  | { kind: "ok"; profile: Profile | null };

export type ProfileAccount = {
  load(): Promise<AccountProfile>;
  /** The signed-in student's access token, for POST /api/profile. */
  accessToken(): Promise<string | null>;
};
