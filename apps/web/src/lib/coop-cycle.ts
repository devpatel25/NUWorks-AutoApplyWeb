// FR-ONB-6 co-op cycle rules: Northeastern's two co-op cycles, Spring
// (January to June) and Fall (July to December). A saved cycle counts as
// passed once it starts, since postings for it stop then. Pure functions.
export type Season = "Spring" | "Fall";
export type Cycle = { season: Season; year: number };

/** The month (0-11) each cycle starts, in Eastern time. */
const START_MONTH: Record<Season, number> = { Spring: 0, Fall: 6 };
const SEASONS: readonly Season[] = ["Spring", "Fall"];
const OFFERED = 4;

export const CYCLE_MESSAGES = {
  stale: (label: string) =>
    `Your filters are for the ${label} co-op cycle, which has already started. Pick your next cycle so new postings keep matching.`,
} as const;

const EASTERN = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "numeric",
  timeZone: "America/New_York",
});

/** Year and month (0-11) in Eastern time. */
function easternMonth(now: Date): { year: number; month: number } {
  const parts = EASTERN.formatToParts(now);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month") - 1 };
}

const season = (text: string): Season | null =>
  SEASONS.find((s) => s.toLowerCase() === text.toLowerCase()) ?? null;

/** "Spring 2027", or NUworks' "2027 - Spring" / "2027 Spring", any case. */
export function parseCycle(text: unknown): Cycle | null {
  if (typeof text !== "string") return null;
  const t = text.trim();
  const seasonFirst = /^([A-Za-z]+) (20\d\d)$/.exec(t);
  const yearFirst = /^(20\d\d)(?: - | )([A-Za-z]+)$/.exec(t);
  const [word, year] = seasonFirst
    ? [seasonFirst[1], seasonFirst[2]]
    : yearFirst
      ? [yearFirst[2], yearFirst[1]]
      : [undefined, undefined];
  const s = word === undefined ? null : season(word);
  return s && year ? { season: s, year: Number(year) } : null;
}

export const cycleLabel = (c: Cycle) => `${c.season} ${c.year}`;

export function hasStarted(cycle: Cycle, now: Date): boolean {
  const { year, month } = easternMonth(now);
  return (
    year > cycle.year ||
    (year === cycle.year && month >= START_MONTH[cycle.season])
  );
}

/** "" (any cycle), the next four that haven't started, and a saved one that isn't among them. */
export function cycleOptions(current: string, now: Date): string[] {
  const upcoming: string[] = [];
  for (let year = easternMonth(now).year; upcoming.length < OFFERED; year++) {
    for (const s of SEASONS) {
      const c = { season: s, year };
      if (!hasStarted(c, now) && upcoming.length < OFFERED)
        upcoming.push(cycleLabel(c));
    }
  }
  const saved = current.trim();
  return saved === "" || upcoming.includes(saved)
    ? ["", ...upcoming]
    : ["", saved, ...upcoming];
}

/** The nudge for a saved cycle that has started, or null. */
export function staleCycle(saved: unknown, now: Date): string | null {
  const cycle = parseCycle(saved);
  return cycle && hasStarted(cycle, now)
    ? CYCLE_MESSAGES.stale(cycleLabel(cycle))
    : null;
}
