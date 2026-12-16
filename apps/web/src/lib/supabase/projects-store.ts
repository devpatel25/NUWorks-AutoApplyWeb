// FR-TLR-8 the GitHub username (profiles) and project_sources, read and saved
// as the signed-in student. RLS limits every call to the student's own rows;
// the insert policy allows only manual rows, and a trigger stops students
// rewriting the text of GitHub rows (only the tick can change).
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProjectsSaved, ProjectsStore } from "@/lib/projects-store";
import { supabaseSettings } from "@/lib/sign-in";

const PROJECT_COLUMNS = "id, source, repo_full_name, title, summary, ticked";

// One changed row is success; an error or no row (not the student's) is not.
const oneRow = (r: { data: unknown; error: unknown }): ProjectsSaved =>
  !r.error && Array.isArray(r.data) && r.data.length === 1 ? "ok" : "error";

export function projectsStore(client: SupabaseClient): ProjectsStore {
  async function userId(): Promise<string | null> {
    const { data } = await client.auth.getSession();
    return data.session?.user.id ?? null;
  }

  return {
    async load() {
      const id = await userId();
      if (!id) return { kind: "signed-out" };
      const profile = await client
        .from("profiles")
        .select("github_username")
        .eq("user_id", id)
        .maybeSingle();
      if (profile.error) return { kind: "error" };
      const rows = await client
        .from("project_sources")
        .select(PROJECT_COLUMNS)
        .eq("user_id", id)
        .order("title");
      if (rows.error || !Array.isArray(rows.data)) return { kind: "error" };
      const name: unknown = profile.data?.github_username;
      return {
        kind: "ok",
        username: typeof name === "string" ? name : null,
        rows: rows.data,
      };
    },

    async saveUsername(username) {
      const id = await userId();
      if (!id) return "signed-out";
      return oneRow(
        await client
          .from("profiles")
          .update({ github_username: username })
          .eq("user_id", id)
          .select("user_id"),
      );
    },

    async setTicked(projectId, ticked) {
      const id = await userId();
      if (!id) return "signed-out";
      return oneRow(
        await client
          .from("project_sources")
          .update({ ticked, updated_at: new Date().toISOString() })
          .eq("id", projectId)
          .eq("user_id", id)
          .select("id"),
      );
    },

    async addManual(title, summary) {
      const id = await userId();
      if (!id) return "signed-out";
      return oneRow(
        await client
          .from("project_sources")
          .insert({
            user_id: id,
            source: "manual",
            title,
            summary,
            ticked: true,
          })
          .select("id"),
      );
    },

    async updateManual(projectId, title, summary) {
      const id = await userId();
      if (!id) return "signed-out";
      return oneRow(
        await client
          .from("project_sources")
          .update({ title, summary, updated_at: new Date().toISOString() })
          .eq("id", projectId)
          .eq("user_id", id)
          .eq("source", "manual")
          .select("id"),
      );
    },
  };
}

/** The browser's store, or null when Supabase isn't configured. */
export function browserProjectsStore(): ProjectsStore | null {
  // Written out in full so Next.js inlines them into the browser bundle.
  const settings = supabaseSettings({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!settings) return null;
  let store: ProjectsStore | undefined;
  const get = () =>
    (store ??= projectsStore(
      createBrowserClient(settings.url, settings.anonKey),
    ));
  return {
    load: () => get().load(),
    saveUsername: (u) => get().saveUsername(u),
    setTicked: (id, t) => get().setTicked(id, t),
    addManual: (title, s) => get().addManual(title, s),
    updateManual: (id, title, s) => get().updateManual(id, title, s),
  };
}
