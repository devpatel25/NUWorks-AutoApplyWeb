"use client";

import {
  type ChangeEvent,
  useCallback,
  useEffect,
  useId,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import {
  type GithubItem,
  type ManualField,
  type ManualForm,
  type ManualItem,
  PROJECTS_MESSAGES,
  buildProjects,
  emptyManualForm,
  parseGithubUsername,
  parseManual,
} from "@/lib/projects";
import type { ProjectsSaved, ProjectsStore } from "@/lib/projects-store";
import { SETUP_DONE, startPath } from "@/lib/setup";

type Props = {
  /** The projects, or null when Supabase isn't configured. */
  store: ProjectsStore | null;
  navigate: (path: string) => void;
};

type View =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; github: GithubItem[]; manual: ManualItem[] };
type Note = { role: "alert" | "status"; text: string } | null;
/** id null is a new project. */
type Editing = { id: string | null } | null;

const INPUT = "w-full rounded-md border bg-background px-2 py-1 font-normal";

// FR-TLR-8: the GitHub username the laptop reads repos with, which GitHub
// repos count, and projects that aren't on GitHub. Rules live in
// lib/projects.ts. Setup opens this page, so it doesn't send students with
// unfinished setup away.
export function ProjectsView({ store, navigate }: Props) {
  const id = useId();
  const [view, setView] = useState<View>(
    store
      ? { kind: "loading" }
      : { kind: "error", message: PROJECTS_MESSAGES.notSetUp },
  );
  const [username, setUsername] = useState("");
  const [note, setNote] = useState<Note>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);
  const [form, setForm] = useState<ManualForm>(emptyManualForm);
  const [errors, setErrors] = useState<Partial<Record<ManualField, string>>>(
    {},
  );

  // quiet: refresh in place after a save. Returns false when it failed.
  const load = useCallback(
    async (quiet = false) => {
      if (!store) return true;
      if (!quiet) setView({ kind: "loading" });
      const loaded = await store
        .load()
        .catch(() => ({ kind: "error" }) as const);
      if (loaded.kind === "signed-out") {
        navigate(startPath(false, SETUP_DONE));
        return true;
      }
      if (loaded.kind === "error") {
        if (quiet) return false;
        setView({ kind: "error", message: PROJECTS_MESSAGES.loadFailed });
        return true;
      }
      if (!quiet) setUsername(loaded.username ?? "");
      setView({ kind: "ready", ...buildProjects(loaded.rows) });
      return true;
    },
    [store, navigate],
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (view.kind === "loading") {
    return <p className="text-muted-foreground">Loading your projects…</p>;
  }
  if (view.kind === "error") {
    return (
      <div className="space-y-4">
        <p role="alert" className="text-sm text-destructive">
          {view.message}
        </p>
        {store && (
          <Button variant="outline" onClick={() => void load()}>
            Try again
          </Button>
        )}
      </div>
    );
  }

  // Runs one save. Returns true when it worked.
  async function run(save: (s: ProjectsStore) => Promise<ProjectsSaved>) {
    if (!store) return false;
    setBusy(true);
    setNote(null);
    const result = await save(store).catch(() => "error" as const);
    setBusy(false);
    if (result === "signed-out") {
      navigate(startPath(false, SETUP_DONE));
      return false;
    }
    if (result === "error") {
      setNote({ role: "alert", text: PROJECTS_MESSAGES.saveFailed });
      return false;
    }
    return true;
  }

  async function saveUsername() {
    const parsed = parseGithubUsername(username);
    if (!parsed.ok) {
      setNote({ role: "alert", text: parsed.error });
      return;
    }
    if (await run((s) => s.saveUsername(parsed.username))) {
      setUsername(parsed.username ?? "");
      setNote({ role: "status", text: PROJECTS_MESSAGES.usernameSaved });
    }
  }

  async function toggle(projectId: string, ticked: boolean) {
    if (!(await run((s) => s.setTicked(projectId, ticked)))) return;
    setView((v) =>
      v.kind !== "ready"
        ? v
        : {
            ...v,
            github: v.github.map((p) =>
              p.id === projectId ? { ...p, ticked } : p,
            ),
            manual: v.manual.map((p) =>
              p.id === projectId ? { ...p, ticked } : p,
            ),
          },
    );
  }

  function open(next: Editing, values: ManualForm) {
    setEditing(next);
    setForm(values);
    setErrors({});
    setNote(null);
  }

  async function saveProject() {
    if (!editing) return;
    const parsed = parseManual(form);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      return;
    }
    setErrors({});
    const projectId = editing.id;
    const saved = await run((s) =>
      projectId === null
        ? s.addManual(parsed.title, parsed.summary)
        : s.updateManual(projectId, parsed.title, parsed.summary),
    );
    if (!saved) return;
    setEditing(null);
    const refreshed = await load(true);
    setNote({
      role: "status",
      text: refreshed
        ? PROJECTS_MESSAGES.projectSaved
        : `${PROJECTS_MESSAGES.projectSaved} ${PROJECTS_MESSAGES.loadFailed}`,
    });
  }

  const tick = (item: { id: string; title: string; ticked: boolean }) => (
    <label className="flex items-center gap-2 font-medium">
      <input
        type="checkbox"
        checked={item.ticked}
        disabled={busy}
        onChange={(e) => void toggle(item.id, e.target.checked)}
      />
      {item.title}
    </label>
  );

  const field = (
    key: ManualField,
    label: string,
    kind: "input" | "textarea",
    hint?: string,
  ) => {
    const fieldId = `${id}-${key}`;
    const error = errors[key];
    const props = {
      id: fieldId,
      value: form[key],
      "aria-invalid": error ? true : undefined,
      "aria-describedby": error ? `${fieldId}-error` : undefined,
      className: INPUT,
      onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setForm((f) => ({ ...f, [key]: e.target.value })),
    };
    return (
      <div className="flex flex-col gap-1 text-sm">
        <label htmlFor={fieldId} className="font-medium">
          {label}
        </label>
        {kind === "input" ? (
          <input {...props} />
        ) : (
          <textarea rows={3} {...props} />
        )}
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        {error && (
          <p id={`${fieldId}-error`} className="text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-8">
      {note && (
        <p
          role={note.role}
          className={
            note.role === "alert"
              ? "text-sm text-destructive"
              : "text-sm text-muted-foreground"
          }
        >
          {note.text}
        </p>
      )}

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">GitHub username</h2>
        <div className="flex flex-col gap-1 text-sm">
          <label htmlFor={`${id}-username`} className="font-medium">
            GitHub username
          </label>
          <input
            id={`${id}-username`}
            value={username}
            autoComplete="off"
            onChange={(e) => setUsername(e.target.value)}
            className={INPUT}
          />
          <p className="text-xs text-muted-foreground">
            Your laptop reads only your public repos with this name. Leave it
            empty to stop.
          </p>
        </div>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => void saveUsername()}
        >
          Save username
        </Button>
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">GitHub projects</h2>
        <p className="text-sm text-muted-foreground">
          Tick the ones your documents may use.
        </p>
        {view.github.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {PROJECTS_MESSAGES.noRepos}
          </p>
        ) : (
          <ul aria-label="GitHub projects" className="space-y-3">
            {view.github.map((p) => (
              <li key={p.id} className="space-y-1 text-sm">
                {tick(p)}
                <p className="text-xs text-muted-foreground">{p.repo}</p>
                {/* Repo text comes from GitHub: plain text only, never HTML. */}
                {p.description && <p>{p.description}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Your own projects</h2>
        <p className="text-sm text-muted-foreground">
          Work that isn&apos;t on GitHub. Untick one to leave it out of your
          documents.
        </p>
        {view.manual.length > 0 && (
          <ul aria-label="Your own projects" className="space-y-2">
            {view.manual.map((p) => (
              <li
                key={p.id}
                className="flex items-center justify-between gap-2 text-sm"
              >
                {tick(p)}
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`Edit ${p.title}`}
                  disabled={busy}
                  onClick={() => open({ id: p.id }, p.form)}
                >
                  Edit
                </Button>
              </li>
            ))}
          </ul>
        )}
        {editing ? (
          <form
            aria-label="Project"
            className="space-y-3 rounded-md border p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void saveProject();
            }}
          >
            {field("title", "Title", "input")}
            {field("what_built", "What you built", "textarea")}
            {field("tech", "Tech", "input", "Commas between items.")}
            {field("role", "Your role (optional)", "input")}
            {field(
              "links",
              "Links (one per line)",
              "textarea",
              "https:// links only.",
            )}
            <div className="flex gap-2">
              <Button type="submit" disabled={busy}>
                Save project
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setEditing(null)}
              >
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => open({ id: null }, emptyManualForm())}
          >
            Add a project
          </Button>
        )}
      </section>
    </div>
  );
}
