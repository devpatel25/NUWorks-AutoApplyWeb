// FR-ONB-2 where setup progress is read and saved, as an interface so the
// wizard can be tested with a fake. The Supabase version is in lib/supabase.
import type { Progress } from "@/lib/setup";

export type Loaded =
  | { kind: "signed-out" }
  | { kind: "error" }
  | { kind: "ok"; progress: Progress };

export type ProgressStore = {
  load(): Promise<Loaded>;
  /** True once profiles.setup_step holds `progress`. */
  save(progress: Progress): Promise<boolean>;
};
