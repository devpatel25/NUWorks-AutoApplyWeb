// FR-ANL-1 the applications list through Supabase as the signed-in student, and
// FR-ANL-2 marking an outcome. RLS (#25) limits reads and writes to the
// student's own rows; the column grant allows only status, outcome, outcome_at.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { LIST_STATUSES } from "@/lib/applications";
import type { ApplicationsStore } from "@/lib/applications-store";
import { supabaseSettings } from "@/lib/sign-in";

// The job is embedded (composite FK), so one query returns both and the
// 1000-row page cap can't drop an application's job. Only what a row shows;
// the job description stays in the database.
const APPLICATION_COLUMNS =
  "id, job_id, status, approved_at, submitted_at, failure_reason, outcome, jobs(id, title, employer, first_seen_at, deadline)";

export function applicationsStore(
  client: SupabaseClient,
  now: () => Date = () => new Date(),
): ApplicationsStore {
  return {
    async load() {
      const { data: auth } = await client.auth.getSession();
      if (auth.session === null) return { kind: "signed-out" };
      const apps = await client
        .from("applications")
        .select(APPLICATION_COLUMNS)
        .in("status", [...LIST_STATUSES]);
      if (apps.error || !Array.isArray(apps.data)) return { kind: "error" };
      return { kind: "ok", applications: apps.data };
    },

    // Only a submitted row changes; anything else (or another student's row,
    // hidden by RLS) updates nothing and is reported as refused.
    async setOutcome(applicationId, outcome) {
      const { data: auth } = await client.auth.getSession();
      if (auth.session === null) return "signed-out";
      const saved = await client
        .from("applications")
        .update({ outcome, outcome_at: now().toISOString() })
        .eq("id", applicationId)
        .eq("status", "submitted")
        .select("id");
      if (saved.error || !Array.isArray(saved.data)) return "error";
      return saved.data.length === 0 ? "refused" : "ok";
    },

    // FR-APR-8 the status guard checks the move again (deadline, approved_at);
    // its refusal (23514) or a row that is no longer failed reads as refused.
    async retry(applicationId, to) {
      const { data: auth } = await client.auth.getSession();
      if (auth.session === null) return "signed-out";
      const moved = await client
        .from("applications")
        .update({ status: to })
        .eq("id", applicationId)
        .eq("status", "failed")
        .select("id");
      if (moved.error) {
        return (moved.error as { code?: string }).code === "23514"
          ? "refused"
          : "error";
      }
      if (!Array.isArray(moved.data)) return "error";
      return moved.data.length === 0 ? "refused" : "ok";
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
  return {
    load: () => get().load(),
    setOutcome: (id, outcome) => get().setOutcome(id, outcome),
    retry: (id, to) => get().retry(id, to),
  };
}
