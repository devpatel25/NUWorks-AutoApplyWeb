// FR-ONB-6 where the feed reads the saved co-op cycle, as an interface so the
// banner can be tested with a fake. The Supabase version is in lib/supabase.
export type CycleLoaded =
  | { kind: "signed-out" }
  | { kind: "error" }
  /** coopCycle is search_configs.coop_cycle, or null when none is saved. */
  | { kind: "ok"; coopCycle: unknown };

export type CycleStore = {
  load(): Promise<CycleLoaded>;
};
