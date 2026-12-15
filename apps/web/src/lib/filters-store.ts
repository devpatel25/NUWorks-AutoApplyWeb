import type { FiltersRow } from "@/lib/filters";

// FR-ONB-4 where the filters are read and saved, as an interface so the form
// can be tested with a fake. The Supabase version is in lib/supabase.
export type FiltersLoaded =
  | { kind: "signed-out" }
  | { kind: "error" }
  /** row is null before the student saved any filters. */
  | { kind: "ok"; row: unknown };

export type FiltersSaved = "ok" | "signed-out" | "error";

export type FiltersStore = {
  load(): Promise<FiltersLoaded>;
  save(row: FiltersRow): Promise<FiltersSaved>;
};
