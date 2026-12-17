// FR-ANL-5 submitted applications grouped by employer, role type or week, as
// pure functions so the analytics page only shows them. Each group counts
// submitted applications and interviews.
import { z } from "zod";

export type BreakdownBy = "employer" | "role" | "week";

export const BREAKDOWN_OPTIONS: readonly {
  by: BreakdownBy;
  label: string;
}[] = [
  { by: "employer", label: "Employer" },
  { by: "role", label: "Role type" },
  { by: "week", label: "Week" },
];

export const BREAKDOWN_MESSAGES = {
  none: "Nothing submitted yet, so there's nothing to break down.",
  roleRule:
    "Role type is a best guess from words in the job title, such as software, data or design.",
} as const;

export type Group = { label: string; submitted: number; interviews: number };

// A submitted application with the job fields the breakdown needs.
export const BreakdownRow = z.object({
  status: z.literal("submitted"),
  submitted_at: z.string(),
  outcome: z.enum(["interview", "reject", "ghosted"]).nullable(),
  jobs: z.object({ employer: z.string(), title: z.string() }),
});

// Checked in order; the first type with a whole-word match wins.
const ROLE_RULES: readonly (readonly [string, RegExp])[] = [
  [
    "Software",
    /\b(software|developer|programmer|web|frontend|front-end|backend|back-end|full[- ]?stack|devops|sre|qa|mobile|ios|android)\b/i,
  ],
  [
    "Data",
    /\b(data|analytics|analyst|machine learning|ml|ai|artificial intelligence)\b/i,
  ],
  ["Security", /\b(security|cybersecurity|cyber)\b/i],
  [
    "Hardware",
    /\b(hardware|electrical|mechanical|embedded|firmware|robotics)\b/i,
  ],
  ["Product and design", /\b(product|design|designer|ux|ui)\b/i],
  ["Research", /\b(research|researcher)\b/i],
];
const OTHER = "Other";
const UNKNOWN_EMPLOYER = "Unknown employer";

/** A role type guessed from words in the job title. */
export function roleType(title: string): string {
  return ROLE_RULES.find(([, words]) => words.test(title))?.[0] ?? OTHER;
}

const DAY = 24 * 3_600_000;
const EASTERN = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});
const WEEK_LABEL = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
});

/** The Monday (Eastern time) that starts the week of `at`, as UTC midnight. */
function weekStart(at: number): number {
  const parts = Object.fromEntries(
    EASTERN.formatToParts(at).map((p) => [p.type, p.value]),
  );
  const day = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
  );
  const sinceMonday = (new Date(day).getUTCDay() + 6) % 7;
  return day - sinceMonday * DAY;
}

type Bucket = Group & { order: number };

// "Other" and "Unknown employer" go after real groups with the same count.
const isCatchAll = (label: string) =>
  label === OTHER || label === UNKNOWN_EMPLOYER;

/** Groups, biggest first (newest first for weeks). Bad rows are left out. */
export function breakdown(rows: readonly unknown[], by: BreakdownBy): Group[] {
  const buckets = new Map<string, Bucket>();
  for (const row of rows) {
    const parsed = BreakdownRow.safeParse(row);
    if (!parsed.success) continue;
    const sent = Date.parse(parsed.data.submitted_at);
    if (Number.isNaN(sent)) continue;
    let label: string;
    let order = 0;
    let key: string;
    if (by === "employer") {
      label = parsed.data.jobs.employer.trim() || UNKNOWN_EMPLOYER;
      key = label;
    } else if (by === "role") {
      label = roleType(parsed.data.jobs.title);
      key = label;
    } else {
      // Keyed by the start time: the label has no year.
      order = weekStart(sent);
      label = `Week of ${WEEK_LABEL.format(order)}`;
      key = String(order);
    }
    const bucket = buckets.get(key) ?? {
      label,
      submitted: 0,
      interviews: 0,
      order,
    };
    bucket.submitted += 1;
    if (parsed.data.outcome === "interview") bucket.interviews += 1;
    buckets.set(key, bucket);
  }
  const sorted = [...buckets.values()].sort((a, b) =>
    by === "week"
      ? b.order - a.order
      : b.submitted - a.submitted ||
        Number(isCatchAll(a.label)) - Number(isCatchAll(b.label)) ||
        a.label.localeCompare(b.label),
  );
  return sorted.map(({ label, submitted, interviews }) => ({
    label,
    submitted,
    interviews,
  }));
}
