// FR-TLR-8 projects page rules. Red-phase stub: wrong values on purpose.
import type { ManualSummary } from "@/lib/projects-store";

export const PROJECTS_MESSAGES = {
  notSetUp: "",
  loadFailed: "",
  saveFailed: "",
  badUsername: "",
  usernameSaved: "",
  projectSaved: "",
  noRepos: "",
} as const;

export type ManualField = "title" | "what_built" | "tech" | "role" | "links";
export type ManualForm = Record<ManualField, string>;

export type GithubItem = {
  id: string;
  title: string;
  repo: string;
  description: string | null;
  ticked: boolean;
};
export type ManualItem = {
  id: string;
  title: string;
  ticked: boolean;
  form: ManualForm;
};

export function emptyManualForm(): ManualForm {
  return { title: "x", what_built: "", tech: "", role: "", links: "" };
}

export function parseGithubUsername(
  raw: string,
): { ok: true; username: string | null } | { ok: false; error: string } {
  void raw;
  return { ok: false, error: "" };
}

export function buildProjects(rows: unknown): {
  github: GithubItem[];
  manual: ManualItem[];
} {
  void rows;
  return { github: [], manual: [] };
}

export type ParsedManual =
  | { ok: true; title: string; summary: ManualSummary }
  | { ok: false; errors: Partial<Record<ManualField, string>> };

export function parseManual(form: ManualForm): ParsedManual {
  void form;
  return { ok: false, errors: {} };
}
