// FR-TLR-8 projects page rules: the GitHub username, the GitHub and manual
// projects from project_sources, and the form for a project not on GitHub.
// Pure functions, so the page only shows them.
import { ManualProject } from "@nuworks/contract";
import { z } from "zod";
import type { ManualSummary } from "@/lib/projects-store";

export const PROJECTS_MESSAGES = {
  notSetUp:
    "Sign-in isn't set up on this server yet, so your projects can't load.",
  loadFailed: "Couldn't load your projects. Check your connection.",
  saveFailed: "Couldn't save that. Check your connection and try again.",
  badUsername:
    "That isn't a GitHub username. Use letters, numbers and single dashes, up to 39 characters.",
  usernameSaved: "Saved. Your laptop reads your public repos with this name.",
  projectSaved: "Project saved.",
  noRepos:
    "No GitHub projects yet. Your laptop reads your public repos once it's paired and your username is saved.",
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
  return { title: "", what_built: "", tech: "", role: "", links: "" };
}

// GitHub's own rule: letters, digits and single dashes, not at either end.
const GITHUB_USERNAME = /^[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}$/;

export function parseGithubUsername(
  raw: string,
): { ok: true; username: string | null } | { ok: false; error: string } {
  const username = raw.trim();
  if (username === "") return { ok: true, username: null };
  return GITHUB_USERNAME.test(username) && username.length <= 39
    ? { ok: true, username }
    : { ok: false, error: PROJECTS_MESSAGES.badUsername };
}

const Row = z.object({
  id: z.uuid(),
  source: z.enum(["github", "manual"]),
  repo_full_name: z.string().nullish(),
  title: z.string(),
  summary: z.unknown(),
  ticked: z.boolean(),
});

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const strings = (v: unknown) =>
  Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
const byTitle = (a: { title: string }, b: { title: string }) =>
  a.title.localeCompare(b.title, undefined, { sensitivity: "base" });

function formFrom(title: string, summary: unknown): ManualForm {
  const s = isObject(summary) ? summary : {};
  return {
    title,
    what_built: str(s.what_built),
    tech: strings(s.tech).join(", "),
    role: str(s.role),
    links: strings(s.links).join("\n"),
  };
}

/** project_sources rows split into GitHub and manual projects. Unreadable rows are left out. */
export function buildProjects(rows: unknown): {
  github: GithubItem[];
  manual: ManualItem[];
} {
  const github: GithubItem[] = [];
  const manual: ManualItem[] = [];
  for (const raw of Array.isArray(rows) ? rows : []) {
    const parsed = Row.safeParse(raw);
    if (!parsed.success) continue;
    const r = parsed.data;
    if (r.source === "github") {
      const description = isObject(r.summary) ? str(r.summary.description) : "";
      github.push({
        id: r.id,
        title: r.title,
        repo: r.repo_full_name ?? r.title,
        description: description || null,
        ticked: r.ticked,
      });
    } else {
      manual.push({
        id: r.id,
        title: r.title,
        ticked: r.ticked,
        form: formFrom(r.title, r.summary),
      });
    }
  }
  return { github: github.sort(byTitle), manual: manual.sort(byTitle) };
}

/** Split, trim, and drop blanks and repeats (any case). */
function list(text: string, split: RegExp): string[] {
  const seen = new Set<string>();
  return text
    .split(split)
    .map((s) => s.trim())
    .filter((s) => {
      const key = s.toLowerCase();
      if (s === "" || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export type ParsedManual =
  | { ok: true; title: string; summary: ManualSummary }
  | { ok: false; errors: Partial<Record<ManualField, string>> };

/** The form, checked with the contract's ManualProject schema. */
export function parseManual(form: ManualForm): ParsedManual {
  const role = form.role.trim();
  const parsed = ManualProject.safeParse({
    title: form.title.trim(),
    what_built: form.what_built.trim(),
    tech: list(form.tech, /[,\n]/),
    role: role === "" ? null : role,
    links: list(form.links, /\s+/),
  });
  if (!parsed.success) {
    const errors: Partial<Record<ManualField, string>> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as ManualField;
      errors[key] ??= issue.message;
    }
    return { ok: false, errors };
  }
  const { title, what_built, tech, role: savedRole, links } = parsed.data;
  return {
    ok: true,
    title,
    summary: { what_built, tech, role: savedRole ?? null, links },
  };
}
