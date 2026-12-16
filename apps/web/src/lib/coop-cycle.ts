// FR-ONB-6 co-op cycle rules. Red-phase stub: wrong values.
export type Season = "Spring" | "Fall";
export type Cycle = { season: Season; year: number };

export const CYCLE_MESSAGES = {
  stale: (label: string) => `stub ${label}`,
} as const;

export function parseCycle(text: unknown): Cycle | null {
  void text;
  return null;
}

export function hasStarted(cycle: Cycle, now: Date): boolean {
  void cycle;
  void now;
  return false;
}

export function cycleOptions(current: string, now: Date): string[] {
  void current;
  void now;
  return [];
}

export function staleCycle(saved: unknown, now: Date): string | null {
  void saved;
  void now;
  return null;
}
