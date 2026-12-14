// FR-ANL-1 where the applications list is read, as an interface so the list can
// be tested with a fake. The Supabase version is in lib/supabase.
export type ApplicationsLoaded =
  | { kind: "signed-out" }
  | { kind: "error" }
  | { kind: "ok"; jobs: unknown[]; applications: unknown[] };

export type ApplicationsStore = {
  load(): Promise<ApplicationsLoaded>;
};
