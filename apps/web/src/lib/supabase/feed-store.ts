// FR-APR-2 the feed through Supabase as the signed-in student. RLS (#25) limits
// reads and writes to the student's own rows; the status guard (#31) refuses any
// move the web may not make.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FeedStore } from "@/lib/feed-store";
import { supabaseSettings } from "@/lib/sign-in";

const FEED_STATUSES = ["new_match", "skipped"];
// Only what a card shows; the job description stays in the database.
const JOB_COLUMNS =
  "id, title, employer, location, deadline, url, score, matched_terms, manual_reason";
// The status guard (#31) raises check_violation for a move the web may not make.
const ILLEGAL_TRANSITION = "23514";

export function feedStore(client: SupabaseClient): FeedStore {
  async function signedIn(): Promise<boolean> {
    const { data } = await client.auth.getSession();
    return data.session !== null;
  }

  return {
    async load() {
      if (!(await signedIn())) return { kind: "signed-out" };
      const apps = await client
        .from("applications")
        .select("id, job_id, status")
        .in("status", FEED_STATUSES);
      if (apps.error || !Array.isArray(apps.data)) return { kind: "error" };
      const applications: unknown[] = apps.data;
      const jobIds = [
        ...new Set(
          applications.flatMap((a) =>
            typeof a === "object" &&
            a !== null &&
            "job_id" in a &&
            typeof a.job_id === "string"
              ? [a.job_id]
              : [],
          ),
        ),
      ];
      if (jobIds.length === 0) return { kind: "ok", applications, jobs: [] };
      const jobs = await client
        .from("jobs")
        .select(JOB_COLUMNS)
        .in("id", jobIds);
      if (jobs.error || !Array.isArray(jobs.data)) return { kind: "error" };
      return { kind: "ok", applications, jobs: jobs.data };
    },

    async move(applicationId, from, to) {
      if (!(await signedIn())) return "error";
      // Only from the status the card showed, so a stale card can't move a row
      // that changed underneath it.
      const { data, error } = await client
        .from("applications")
        .update({ status: to })
        .eq("id", applicationId)
        .eq("status", from)
        .select("id");
      if (error) {
        return error.code === ILLEGAL_TRANSITION ? "refused" : "error";
      }
      return Array.isArray(data) && data.length === 1 ? "ok" : "refused";
    },
  };
}

/** The browser's store, or null when Supabase isn't configured. */
export function browserFeedStore(): FeedStore | null {
  // Written out in full so Next.js inlines them into the browser bundle.
  const settings = supabaseSettings({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!settings) return null;
  // Made on first use; in the browser @supabase/ssr returns one shared client.
  let store: FeedStore | undefined;
  const get = () =>
    (store ??= feedStore(createBrowserClient(settings.url, settings.anonKey)));
  return {
    load: () => get().load(),
    move: (id, from, to) => get().move(id, from, to),
  };
}
