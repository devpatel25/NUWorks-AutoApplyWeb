import type { Page } from "@playwright/test";

// Mocked auth (PRD section 8): the browser never reaches a real Supabase. The app is
// built with a fake *.supabase.co URL (the CSP only allows that host family), and
// these routes answer the two Auth calls sign-in makes.
export const SUPABASE_ORIGIN = "https://e2e-fake.supabase.co";
export const GOOD_CODE = "123456";
export const TEST_EMAIL = "demo.student@northeastern.edu";

const session = {
  access_token: "e2e-fake-access-token",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  refresh_token: "e2e-fake-refresh-token",
  user: {
    id: "00000000-0000-4000-8000-000000000001",
    aud: "authenticated",
    role: "authenticated",
    email: TEST_EMAIL,
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-01-01T00:00:00Z",
  },
};

/** Answers /auth/v1/otp and /auth/v1/verify. Returns the Auth requests seen. */
export async function mockSupabaseAuth(page: Page): Promise<string[]> {
  const seen: string[] = [];
  await page.route(`${SUPABASE_ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    seen.push(url.pathname);
    if (url.pathname.endsWith("/auth/v1/otp")) {
      return route.fulfill({ status: 200, json: {} });
    }
    if (url.pathname.endsWith("/auth/v1/verify")) {
      const body = route.request().postDataJSON() as { token?: string };
      return body.token === GOOD_CODE
        ? route.fulfill({ status: 200, json: session })
        : route.fulfill({
            status: 403,
            json: { code: "otp_expired", message: "Token has expired" },
          });
    }
    return route.fulfill({ status: 200, json: {} });
  });
  return seen;
}

/** Open /sign-in and wait for React to hydrate, so a click is not a native form post. */
export async function openSignIn(page: Page): Promise<void> {
  await page.goto("/sign-in");
  // React puts __reactProps on a node once it has hydrated it.
  await page.waitForFunction(() =>
    Object.keys(document.querySelector("form") ?? {}).some((k) =>
      k.startsWith("__reactProps"),
    ),
  );
}

const USER_ID = session.user.id;
const JOB_FEED = "00000000-0000-4000-8000-0000000000b1";
const JOB_REVIEW = "00000000-0000-4000-8000-0000000000b2";
export const REVIEW_APPLICATION_ID = "00000000-0000-4000-8000-0000000000a2";

type Row = Record<string, unknown>;

/**
 * In-memory PostgREST + Storage for the signed-in demo student: one new match
 * and one pending_approval application with two documents. A PATCH on
 * applications changes the state the next GET sees, so Approve shows in the list.
 */
export async function mockSupabaseData(page: Page): Promise<void> {
  const jobs: Row[] = [
    {
      id: JOB_FEED,
      title: "Backend Engineer Co-op",
      employer: "Acme Robotics",
      location: "Boston, MA",
      deadline: null,
      url: "https://northeastern-csm.symplicity.com/students/app/jobs/detail/1",
      score: 82,
      matched_terms: ["python", "postgres"],
      manual_reason: null,
      description: "Build services.",
      required_docs: ["resume"],
      first_seen_at: "2026-12-10T12:00:00Z",
    },
    {
      id: JOB_REVIEW,
      title: "Data Platform Co-op",
      employer: "Globex Analytics",
      location: "Remote",
      deadline: null,
      url: "https://northeastern-csm.symplicity.com/students/app/jobs/detail/2",
      score: 70,
      matched_terms: ["sql"],
      manual_reason: null,
      description: "Own the pipelines.",
      required_docs: ["resume", "cover_letter"],
      first_seen_at: "2026-12-11T12:00:00Z",
    },
  ];
  const applications: Row[] = [
    {
      id: "00000000-0000-4000-8000-0000000000a1",
      job_id: JOB_FEED,
      status: "new_match",
      approved_at: null,
      submitted_at: null,
      failure_reason: null,
      outcome: null,
    },
    {
      id: REVIEW_APPLICATION_ID,
      job_id: JOB_REVIEW,
      status: "pending_approval",
      approved_at: null,
      submitted_at: null,
      failure_reason: null,
      outcome: null,
    },
  ];
  const documents: Row[] = (["resume", "cover_letter"] as const).map((t) => ({
    id: `00000000-0000-4000-8000-0000000000d${t === "resume" ? 1 : 2}`,
    application_id: REVIEW_APPLICATION_ID,
    doc_type: t,
    version: 1,
    pdf_path: `${USER_ID}/${REVIEW_APPLICATION_ID}/${t}.pdf`,
    pending_request: "none",
  }));

  const withJob = (a: Row) => ({
    ...a,
    jobs: jobs.find((j) => j.id === a.job_id) ?? null,
  });
  // PostgREST filters: eq.<v> and in.(<a>,<b>)
  const matches = (row: Row, params: URLSearchParams) =>
    [...params].every(([col, f]) => {
      if (!(col in row)) return true; // select, order, limit...
      if (f.startsWith("eq.")) return String(row[col]) === f.slice(3);
      if (f.startsWith("in.("))
        return f.slice(4, -1).split(",").includes(String(row[col]));
      return true;
    });

  await page.route(`${SUPABASE_ORIGIN}/rest/v1/*`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.split("/").pop();
    if (table === "profiles") {
      return route.fulfill({ json: [{ setup_step: "feed" }] });
    }
    const rows = { applications, jobs, tailored_documents: documents }[
      table ?? ""
    ];
    if (!rows) return route.fulfill({ status: 404, json: {} });
    const hit = rows.filter((r) => matches(r, url.searchParams));
    const single = (req.headers()["accept"] ?? "").includes("vnd.pgrst.object");
    if (req.method() === "PATCH") {
      Object.assign(hit[0] ?? {}, req.postDataJSON(), {
        approved_at: new Date().toISOString(),
      });
      return route.fulfill({ json: hit.map((r) => ({ id: r.id })) });
    }
    const out = table === "applications" ? hit.map(withJob) : hit;
    return route.fulfill({ json: single ? (out[0] ?? null) : out });
  });

  await page.route(`${SUPABASE_ORIGIN}/storage/v1/**`, async (route) => {
    const { paths } = route.request().postDataJSON() as { paths: string[] };
    return route.fulfill({
      json: paths.map((path) => ({
        path,
        error: null,
        signedURL: `/object/sign/resumes/${path}?token=e2e`,
      })),
    });
  });
}
