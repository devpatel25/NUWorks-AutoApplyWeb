// FR-TLR-8 where the projects page reads and saves, as an interface so the
// page can be tested with a fake. The Supabase version is in lib/supabase.

/** A manual project's summary jsonb (ManualProject without the title). */
export type ManualSummary = {
  what_built: string;
  tech: string[];
  role: string | null;
  links: string[];
};

export type ProjectsLoaded =
  | { kind: "signed-out" }
  | { kind: "error" }
  /** rows are project_sources rows, checked by lib/projects.ts. */
  | { kind: "ok"; username: string | null; rows: unknown[] };

export type ProjectsSaved = "ok" | "signed-out" | "error";

export type ProjectsStore = {
  load(): Promise<ProjectsLoaded>;
  saveUsername(username: string | null): Promise<ProjectsSaved>;
  setTicked(id: string, ticked: boolean): Promise<ProjectsSaved>;
  addManual(title: string, summary: ManualSummary): Promise<ProjectsSaved>;
  updateManual(
    id: string,
    title: string,
    summary: ManualSummary,
  ): Promise<ProjectsSaved>;
};
