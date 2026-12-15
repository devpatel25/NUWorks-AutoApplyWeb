// FR-ONB-4 the student's own filters (search_configs): how far back to look,
// keywords and companies to skip, how often the laptop checks, and quiet
// hours. Pure functions, so the form only shows them. NUworks' own filter
// options come later, once the agent uploads them.
import { z } from "zod";

export const POSTED_WITHIN_DAYS = [7, 14, 30, 60] as const;
export const CHECK_INTERVALS = [15, 30, 60, 120, 240] as const;
/** Polite automation (FR-AGT-8): never more often than every 15 minutes. */
export const MIN_INTERVAL = 15;
export const MAX_INTERVAL = 1440;
export const MAX_LIST_ITEMS = 50;
export const MAX_ITEM_LENGTH = 100;

export const FILTERS_MESSAGES = {
  notSetUp:
    "Sign-in isn't set up on this server yet, so your filters can't load.",
  loadFailed: "Couldn't load your filters. Check your connection.",
  saveFailed:
    "Couldn't save your filters. Check your connection and try again.",
  saved: "Saved. Your laptop uses these on its next check.",
  fixErrors: "Fix the fields marked below, then save again.",
  postedWithin: "Pick 7, 14, 30 or 60 days.",
  tooMany: `Keep it to ${MAX_LIST_ITEMS} entries or fewer.`,
  tooLong: `Keep each entry under ${MAX_ITEM_LENGTH} characters.`,
  interval: `Pick a check interval from ${MIN_INTERVAL} minutes to 24 hours.`,
  quietBoth: "Set both quiet-hours times, or leave both empty.",
  quietTime: "Use a time like 22:00.",
  quietSame: "Quiet hours can't start and end at the same time.",
} as const;

/** What the form holds: every field as the text the inputs show. */
export type FiltersForm = {
  postedWithinDays: string;
  excludeKeywords: string;
  excludeCompanies: string;
  checkIntervalMin: string;
  quietStart: string;
  quietEnd: string;
};
export type FiltersField = keyof FiltersForm;

/** The columns a save writes. */
export type FiltersRow = {
  posted_within_days: (typeof POSTED_WITHIN_DAYS)[number];
  exclude_keywords: string[];
  exclude_companies: string[];
  check_interval_min: number;
  quiet_hours: { start: string; end: string } | null;
};

export type ParsedFilters =
  | { ok: true; row: FiltersRow }
  | { ok: false; errors: Partial<Record<FiltersField, string>> };

export const SavedFilters = z.object({
  posted_within_days: z.number().nullish(),
  exclude_keywords: z.array(z.string()).nullish(),
  exclude_companies: z.array(z.string()).nullish(),
  check_interval_min: z.number().nullish(),
  quiet_hours: z.object({ start: z.string(), end: z.string() }).nullish(),
});

/** The form for a saved row, or the table defaults when there's none. */
export function formFromRow(row: unknown): FiltersForm {
  void row;
  return {
    postedWithinDays: "",
    excludeKeywords: "",
    excludeCompanies: "",
    checkIntervalMin: "",
    quietStart: "",
    quietEnd: "",
  };
}

/** Checks the form; on success, the row to save. */
export function parseFilters(form: FiltersForm): ParsedFilters {
  void form;
  return { ok: false, errors: {} };
}

/** Interval choices: the fixed list, plus a saved value that isn't in it. */
export function intervalOptions(current: string): number[] {
  void current;
  return [];
}
