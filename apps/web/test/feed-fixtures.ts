// Fictional jobs and applications for the FR-APR-2 feed tests.
export const URL_A = "https://northeastern-csm.symplicity.com/students/jobs/a";

export function job(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    title: `Job ${id}`,
    employer: "Fictional Robotics Inc",
    location: "Boston, MA",
    deadline: "2099-12-20T17:00:00Z",
    url: URL_A,
    score: 50,
    matched_terms: ["Python", "SQL"],
    manual_reason: null,
    ...over,
  };
}

export function app(id: string, jobId: string, status = "new_match") {
  return { id, job_id: jobId, status };
}
