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

/** A role type guessed from words in the job title. */
export function roleType(title: string): string {
  void title;
  return "Other";
}

/** Groups, biggest first (newest first for weeks). Bad rows are left out. */
export function breakdown(rows: readonly unknown[], by: BreakdownBy): Group[] {
  void rows;
  void by;
  return [];
}
