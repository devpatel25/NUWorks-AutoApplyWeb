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

export function app(
  id: string,
  jobId: string,
  status: string,
  over: Record<string, unknown> = {},
) {
  return {
    id,
    job_id: jobId,
    status,
    approved_at: null,
    submitted_at: null,
    failure_reason: null,
    outcome: null,
    updated_at: "2026-12-05T12:00:00Z",
    ...over,
  };
}
