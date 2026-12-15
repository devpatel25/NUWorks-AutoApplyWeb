// Fictional jobs and applications for the FR-ANL-1 applications list tests.
export function job(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    title: `Job ${id}`,
    employer: "Fictional Robotics Inc",
    // Dec 3, 10 pm in Boston: checks the day is shown in Boston time.
    first_seen_at: "2026-12-04T03:00:00Z",
    ...over,
  };
}

// The job comes embedded in the application row, as PostgREST returns it.
export function app(
  id: string,
  j: Record<string, unknown> | null,
  status: string,
  over: Record<string, unknown> = {},
) {
  return {
    id,
    job_id: (j?.id as string | undefined) ?? "missing-job",
    jobs: j,
    status,
    approved_at: null,
    submitted_at: null,
    failure_reason: null,
    outcome: null,
    ...over,
  };
}
