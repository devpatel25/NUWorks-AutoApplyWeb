// FR-ANL-4 where the analytics page reads from, as interfaces so the page can be
// tested with fakes. The browser versions are in lib/supabase.
export type AnalyticsLoaded =
  { kind: "signed-out" } | { kind: "error" } | { kind: "ok"; rows: unknown[] };

export type AnalyticsStore = {
  load(): Promise<AnalyticsLoaded>;
};

/** The minutes-per-manual-application estimate, kept on this device. */
export type MinutesStore = {
  load(): number | null;
  save(minutes: number): void;
};
