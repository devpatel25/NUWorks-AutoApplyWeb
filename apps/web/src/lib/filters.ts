// FR-ONB-4 the student's own filters (search_configs): how far back to look,
// keywords and companies to skip, how often the laptop checks, and quiet
// hours, and the co-op cycle (FR-ONB-6). Pure functions, so the form only shows them. NUworks' own filter
// options come later, once the agent uploads them.
import { z } from "zod";
import { cycleLabel, parseCycle } from "@/lib/coop-cycle";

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
  coopCycle: "Pick a co-op cycle from the list, or Any cycle.",
  cycleStarted:
    "This cycle has already started. Pick your next one so new postings keep matching.",
} as const;

/** What the form holds: every field as the text the inputs show. */
export type FiltersForm = {
  postedWithinDays: string;
  excludeKeywords: string;
  excludeCompanies: string;
  checkIntervalMin: string;
  quietStart: string;
  quietEnd: string;
  coopCycle: string;
};
export type FiltersField = keyof FiltersForm;

/** The columns a save writes. */
export type FiltersRow = {
  posted_within_days: (typeof POSTED_WITHIN_DAYS)[number];
  exclude_keywords: string[];
  exclude_companies: string[];
  check_interval_min: number;
  quiet_hours: { start: string; end: string } | null;
  coop_cycle: string | null;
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
  coop_cycle: z.string().nullish(),
});

const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const DEFAULT_DAYS = 30;
const DEFAULT_INTERVAL = 30;

function isDays(n: number): n is FiltersRow["posted_within_days"] {
  return (POSTED_WITHIN_DAYS as readonly number[]).includes(n);
}

/** One entry per comma or line, trimmed; blanks and repeats (any case) dropped. */
function splitList(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter((s) => {
      const key = s.toLowerCase();
      if (s === "" || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function listError(items: readonly string[]): string | null {
  if (items.length > MAX_LIST_ITEMS) return FILTERS_MESSAGES.tooMany;
  if (items.some((s) => s.length > MAX_ITEM_LENGTH))
    return FILTERS_MESSAGES.tooLong;
  return null;
}

/** Whole minutes in the polite range, or null. */
function parseInterval(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n >= MIN_INTERVAL && n <= MAX_INTERVAL ? n : null;
}

/** A saved cycle in the form's wording; a label it doesn't know is kept as is. */
function cycleText(saved: string | null | undefined): string {
  const cycle = parseCycle(saved);
  return cycle ? cycleLabel(cycle) : (saved ?? "");
}

/** The form for a saved row, or the table defaults when there's none. */
export function formFromRow(row: unknown): FiltersForm {
  const parsed = SavedFilters.safeParse(row);
  const r = parsed.success ? parsed.data : {};
  const days = r.posted_within_days;
  return {
    postedWithinDays: String(
      days !== null && days !== undefined && isDays(days) ? days : DEFAULT_DAYS,
    ),
    excludeKeywords: (r.exclude_keywords ?? []).join("\n"),
    excludeCompanies: (r.exclude_companies ?? []).join("\n"),
    checkIntervalMin: String(r.check_interval_min ?? DEFAULT_INTERVAL),
    quietStart: r.quiet_hours?.start ?? "",
    quietEnd: r.quiet_hours?.end ?? "",
    coopCycle: cycleText(r.coop_cycle),
  };
}

/** Checks the form; on success, the row to save. */
export function parseFilters(form: FiltersForm): ParsedFilters {
  const errors: Partial<Record<FiltersField, string>> = {};

  const days = Number(form.postedWithinDays);
  if (!isDays(days)) errors.postedWithinDays = FILTERS_MESSAGES.postedWithin;

  const keywords = splitList(form.excludeKeywords);
  const keywordError = listError(keywords);
  if (keywordError) errors.excludeKeywords = keywordError;
  const companies = splitList(form.excludeCompanies);
  const companyError = listError(companies);
  if (companyError) errors.excludeCompanies = companyError;

  const interval = parseInterval(form.checkIntervalMin);
  if (interval === null) errors.checkIntervalMin = FILTERS_MESSAGES.interval;

  const start = form.quietStart.trim();
  const end = form.quietEnd.trim();
  let quiet: FiltersRow["quiet_hours"] = null;
  if (start !== "" || end !== "") {
    if (start === "" || end === "") {
      errors[start === "" ? "quietEnd" : "quietStart"] =
        FILTERS_MESSAGES.quietBoth;
    } else if (!TIME.test(start)) {
      errors.quietStart = FILTERS_MESSAGES.quietTime;
    } else if (!TIME.test(end)) {
      errors.quietEnd = FILTERS_MESSAGES.quietTime;
    } else if (start === end) {
      errors.quietStart = FILTERS_MESSAGES.quietSame;
    } else {
      quiet = { start, end };
    }
  }

  // FR-ONB-6: one of the offered labels, or none.
  const cycleInput = form.coopCycle.trim();
  const cycle = cycleInput === "" ? null : parseCycle(cycleInput);
  if (cycleInput !== "" && cycle === null)
    errors.coopCycle = FILTERS_MESSAGES.coopCycle;

  if (Object.keys(errors).length > 0 || !isDays(days) || interval === null) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    row: {
      posted_within_days: days,
      exclude_keywords: keywords,
      exclude_companies: companies,
      check_interval_min: interval,
      quiet_hours: quiet,
      coop_cycle: cycle ? cycleLabel(cycle) : null,
    },
  };
}

/** Interval choices: the fixed list, plus a saved value that isn't in it. */
export function intervalOptions(current: string): number[] {
  const n = parseInterval(current);
  const all: number[] = [...CHECK_INTERVALS];
  if (n !== null && !all.includes(n)) all.push(n);
  return all.sort((a, b) => a - b);
}
