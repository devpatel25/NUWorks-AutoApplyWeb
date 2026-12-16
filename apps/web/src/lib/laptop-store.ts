// FR-AGT-6 where the feed reads the laptop's status, as an interface so the
// banner can be tested with a fake. The Supabase version is in lib/supabase.
export type LaptopLoaded =
  | { kind: "signed-out" }
  | { kind: "error" }
  | {
      kind: "ok";
      /** devices rows: id and revoked_at. */
      devices: unknown[];
      /** The newest heartbeat agent_events row of an active laptop, or null. */
      heartbeat: unknown;
      /** search_configs.check_interval_min, or null before filters are saved. */
      checkIntervalMin: unknown;
    };

export type LaptopStore = {
  load(): Promise<LaptopLoaded>;
};
