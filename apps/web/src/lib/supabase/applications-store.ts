// FR-ANL-1 the applications list through Supabase as the signed-in student. RLS
// (#25) limits reads to the student's own rows. Read only: nothing is changed.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { LIST_STATUSES } from "@/lib/applications";
import type { ApplicationsStore } from "@/lib/applications-store";
import { supabaseSettings } from "@/lib/sign-in";

const APPLICATION_COLUMNS =
  "id, job_id, status, approved_at, submitted_at, failure_reason, outcome, updated_at";
// Only what a row shows; the job description stays in the database.
const JOB_COLUMNS = "id, title, employer, first_seen_at";

export function applicationsStore(client: SupabaseClient): ApplicationsStore {
  return {
    async load() {
      const { data: auth } = await client.auth.getSession();
      if (auth.session === null) return { kind: "signed-out" };
      const apps = await client
        .from("applications")
        .select(APPLICATION_COLUMNS)
        .in("status", [...LIST_STATUSES]);
      if (apps.error || !Array.isArray(apps.data)) return { kind: "error" };
      const applications: unknown[] = apps.data;
      if (applications.length === 0) {
        return { kind: "ok", applications, jobs: [] };
      }
      // All of the student's own jobs (RLS), not an id list, so the URL stays
      // short however many applications there are.
      const jobs = await client.from("jobs").select(JOB_COLUMNS);
      if (jobs.error || !Array.isArray(jobs.data)) return { kind: "error" };
      return { kind: "ok", applications, jobs: jobs.data };
    },
  };
}

/** The browser's store, or null when Supabase isn't configured. */
export function browserApplicationsStore(): ApplicationsStore | null {
  // Written out in full so Next.js inlines them into the browser bundle.
  const settings = supabaseSettings({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!settings) return null;
  // Made on first use; in the browser @supabase/ssr returns one shared client.
  let store: ApplicationsStore | undefined;
  const get = () =>
    (store ??= applicationsStore(
      createBrowserClient(settings.url, settings.anonKey),
    ));
  return { load: () => get().load() };
}
