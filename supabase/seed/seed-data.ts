// FR-ONB-2: demo data for staging and local. Everything here is invented: the student, the
// employers, the postings. Fixed ids so a rerun replaces the same rows (see apply-seed.ts).
import type { Profile } from "@nuworks/contract";

export type Status =
  | "new_match"
  | "tailoring"
  | "pending_approval"
  | "approved"
  | "submitting"
  | "submitted"
  | "failed"
  | "skipped"
  | "expired";
export type Outcome = "interview" | "reject" | "ghosted";

export interface SeedJob {
  id: string;
  nuworks_job_id: string;
  title: string;
  employer: string;
  location: string;
  deadline: string;
  postdate: string;
  description: string;
  url: string;
  score: number;
  matched_terms: string[];
  required_docs: ("resume" | "cover_letter" | "work_sample" | "transcript")[];
  manual_reason: string | null;
}

export interface SeedApplication {
  id: string;
  job_id: string;
  status: Status;
  approved_at: string | null;
  approved_versions: Record<string, number> | null;
  submitted_at: string | null;
  failure_reason: string | null;
  outcome: Outcome | null;
  outcome_at: string | null;
  nudged_at: string | null;
}

export interface SeedDocument {
  id: string;
  application_id: string;
  doc_type: "resume";
  content_json: Record<string, unknown>;
  pdf_path: string;
  version: number;
  profile_version: number;
}

export interface SeedData {
  /** setup_step must be the web app's SETUP_DONE, or the demo student lands in setup. */
  user: { id: string; email: string; display_name: string; setup_step: string };
  profile: Profile;
  search_config: {
    posted_within_days: number;
    exclude_keywords: string[];
    exclude_companies: string[];
    coop_cycle: string;
    check_interval_min: number;
  };
  projects: { id: string; title: string; summary: Record<string, unknown> }[];
  jobs: SeedJob[];
  applications: SeedApplication[];
  documents: SeedDocument[];
}

const uuid = (kind: number, n: number) =>
  `5eed0000-0000-4000-8000-${String(kind).padStart(4, "0")}${String(n).padStart(8, "0")}`;
const hex32 = (n: number) => n.toString(16).padStart(32, "0");
const DAY = 86_400_000;

const USER_ID = uuid(1, 1);
export const DEFAULT_DEMO_EMAIL = "demo.student@northeastern.edu";

interface Row {
  title: string;
  employer: string;
  location: string;
  score: number;
  terms: string[];
  status: Status;
  outcome?: Outcome;
  failure?: string;
  // days relative to now
  posted: number;
  deadline: number;
}

// Order is stable: ids derive from the position.
const ROWS: Row[] = [
  {
    title: "Software Engineering Co-op",
    employer: "Brightwave Labs (fictional)",
    location: "Boston, MA",
    score: 86,
    terms: ["python", "react", "postgres"],
    status: "new_match",
    posted: -1,
    deadline: 21,
  },
  {
    title: "Data Analyst Co-op",
    employer: "Quillfeather Analytics (fictional)",
    location: "Cambridge, MA",
    score: 64,
    terms: ["sql", "python"],
    status: "new_match",
    posted: -2,
    deadline: 14,
  },
  {
    title: "Backend Developer Co-op",
    employer: "Northpine Systems (fictional)",
    location: "Remote",
    score: 78,
    terms: ["typescript", "postgres", "api"],
    status: "tailoring",
    posted: -3,
    deadline: 12,
  },
  {
    title: "Full Stack Engineer Co-op",
    employer: "Marrowfield Health (fictional)",
    location: "Boston, MA",
    score: 81,
    terms: ["react", "typescript", "node"],
    status: "pending_approval",
    posted: -4,
    deadline: 9,
  },
  {
    title: "Cloud Platform Co-op",
    employer: "Tidewater Cloud (fictional)",
    location: "Waltham, MA",
    score: 73,
    terms: ["aws", "python", "docker"],
    status: "approved",
    posted: -5,
    deadline: 7,
  },
  {
    title: "Machine Learning Co-op",
    employer: "Lumenfold AI (fictional)",
    location: "Boston, MA",
    score: 69,
    terms: ["python", "pytorch"],
    status: "submitting",
    posted: -6,
    deadline: 5,
  },
  {
    title: "QA Automation Co-op",
    employer: "Copperleaf Software (fictional)",
    location: "Burlington, MA",
    score: 58,
    terms: ["testing", "python"],
    status: "submitted",
    posted: -9,
    deadline: 3,
  },
  {
    title: "Mobile Developer Co-op",
    employer: "Harborlight Apps (fictional)",
    location: "Boston, MA",
    score: 75,
    terms: ["react", "typescript"],
    status: "submitted",
    outcome: "interview",
    posted: -16,
    deadline: -4,
  },
  {
    title: "Security Engineering Co-op",
    employer: "Stonebridge Secure (fictional)",
    location: "Remote",
    score: 62,
    terms: ["python", "security"],
    status: "submitted",
    outcome: "reject",
    posted: -20,
    deadline: -8,
  },
  {
    title: "DevOps Co-op",
    employer: "Ashgrove Networks (fictional)",
    location: "Providence, RI",
    score: 66,
    terms: ["docker", "ci"],
    status: "submitted",
    outcome: "ghosted",
    posted: -26,
    deadline: -14,
  },
  {
    title: "Embedded Software Co-op",
    employer: "Gullwing Devices (fictional)",
    location: "Lowell, MA",
    score: 54,
    terms: ["c", "python"],
    status: "failed",
    failure:
      "Document cap reached on NUworks and nothing of ours could be deleted",
    posted: -7,
    deadline: 6,
  },
  {
    title: "Research Engineer Co-op",
    employer: "Oakhollow Institute (fictional)",
    location: "Cambridge, MA",
    score: 41,
    terms: ["python"],
    status: "skipped",
    posted: -8,
    deadline: 10,
  },
  {
    title: "Web Developer Co-op",
    employer: "Pebblecreek Media (fictional)",
    location: "Boston, MA",
    score: 70,
    terms: ["react", "css"],
    status: "expired",
    posted: -30,
    deadline: -10,
  },
];

export function buildSeed(
  now: Date,
  email: string = DEFAULT_DEMO_EMAIL,
): SeedData {
  const at = (days: number) =>
    new Date(now.getTime() + days * DAY).toISOString();

  const profile: Profile = {
    contact: {
      full_name: "Demo Student",
      email,
      phone: null,
      location: "Boston, MA",
    },
    links: [
      { label: "GitHub", url: "https://github.com/demo-student-example" },
    ],
    education: [
      {
        school: "Northeastern University (fictional record)",
        degree: "BS",
        field_of_study: "Computer Science",
        start_date: "2024-09",
        end_date: "2028-05",
        gpa: 3.6,
        coursework: ["Algorithms", "Databases", "Web Development"],
      },
    ],
    experience: [
      {
        company: "Fernhill Studio (fictional)",
        title: "Software Intern",
        location: "Boston, MA",
        start_date: "2026-06",
        end_date: "2026-08",
        bullets: [
          "Built a React dashboard that cut report prep time for a small team.",
          "Wrote Python scripts that cleaned weekly CSV exports.",
        ],
      },
    ],
    skills: ["Python", "TypeScript", "React", "SQL", "Docker"],
  };

  const jobs: SeedJob[] = ROWS.map((r, i) => ({
    id: uuid(2, i + 1),
    nuworks_job_id: hex32(0x5eed0000 + i + 1),
    title: r.title,
    employer: r.employer,
    location: r.location,
    deadline: at(r.deadline),
    postdate: at(r.posted),
    description: `Fictional posting for demos. ${r.title} at ${r.employer}. Work with ${r.terms.join(", ")}.`,
    url: `https://northeastern-csm.symplicity.com/students/app/jobs/detail/${hex32(0x5eed0000 + i + 1)}`,
    score: r.score,
    matched_terms: r.terms,
    required_docs: ["resume"],
    manual_reason: null,
  }));

  const applications: SeedApplication[] = [];
  const documents: SeedDocument[] = [];
  ROWS.forEach((r, i) => {
    const id = uuid(3, i + 1);
    const approved = ["approved", "submitting", "submitted"].includes(r.status);
    const failedAfterApprove = r.status === "failed";
    const hasDoc = !["new_match", "skipped", "expired"].includes(r.status);
    const submittedAt = r.status === "submitted" ? at(r.posted + 1) : null;
    applications.push({
      id,
      job_id: uuid(2, i + 1),
      status: r.status,
      approved_at: approved || failedAfterApprove ? at(r.posted + 1) : null,
      approved_versions: approved || failedAfterApprove ? { resume: 1 } : null,
      submitted_at: submittedAt,
      failure_reason: r.failure ?? null,
      outcome: r.outcome ?? null,
      outcome_at: r.outcome ? at(r.posted + 9) : null,
      nudged_at: r.outcome ? at(r.posted + 8) : null,
    });
    if (hasDoc)
      documents.push({
        id: uuid(4, i + 1),
        application_id: id,
        doc_type: "resume",
        content_json: {
          contact: { full_name: "Demo Student", email },
          skills: ["Python", "TypeScript", "React"],
          summary: "Fictional demo resume.",
        },
        pdf_path: `${USER_ID}/${id}/resume.pdf`,
        version: 1,
        profile_version: 1,
      });
  });

  return {
    user: {
      id: USER_ID,
      email,
      display_name: "Demo Student",
      setup_step: "feed",
    },
    profile,
    search_config: {
      posted_within_days: 30,
      exclude_keywords: ["senior", "phd"],
      exclude_companies: ["Example Excluded Co (fictional)"],
      coop_cycle: "Spring 2027",
      check_interval_min: 30,
    },
    projects: [
      {
        id: uuid(5, 1),
        title: "Study Group Scheduler (fictional)",
        summary: {
          what_built:
            "A small web app that finds shared free time for study groups.",
          tech: ["TypeScript", "React", "Postgres"],
        },
      },
    ],
    jobs,
    applications,
    documents,
  };
}
