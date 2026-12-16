// FR-ONB-6 co-op cycle rules: reading a saved label, which cycles to offer,
// and when a saved cycle has started (so the feed nudges the student).
import { describe, expect, test } from "vitest";
import {
  CYCLE_MESSAGES,
  cycleOptions,
  hasStarted,
  parseCycle,
  staleCycle,
} from "../src/lib/coop-cycle";

const NOW = new Date("2026-12-15T22:00:00Z"); // Dec 15, 5 pm Eastern

describe("FR-ONB-6 parseCycle", () => {
  test.each([
    ["Spring 2027", { season: "Spring", year: 2027 }],
    ["  fall 2026 ", { season: "Fall", year: 2026 }],
    ["2027 - Spring", { season: "Spring", year: 2027 }],
    ["2028 Fall", { season: "Fall", year: 2028 }],
  ])("FR-ONB-6 %j is a cycle", (text, cycle) => {
    expect(parseCycle(text)).toEqual(cycle);
  });

  test.each([
    ["Summer 2027"],
    ["Spring"],
    ["2027"],
    ["Spring 27"],
    [""],
    [null],
    [42],
  ])("FR-ONB-6 %j is not a cycle", (text) => {
    expect(parseCycle(text)).toBeNull();
  });
});

describe("FR-ONB-6 hasStarted", () => {
  test("FR-ONB-6 Spring starts January 1 and Fall starts July 1, Eastern time", () => {
    const spring = { season: "Spring", year: 2027 } as const;
    expect(hasStarted(spring, new Date("2027-01-01T04:59:00Z"))).toBe(false);
    expect(hasStarted(spring, new Date("2027-01-01T05:00:00Z"))).toBe(true);
    const fall = { season: "Fall", year: 2027 } as const;
    expect(hasStarted(fall, new Date("2027-07-01T03:59:00Z"))).toBe(false);
    expect(hasStarted(fall, new Date("2027-07-01T04:00:00Z"))).toBe(true);
  });
});

describe("FR-ONB-6 cycleOptions", () => {
  test("FR-ONB-6 offers no cycle plus the next four that haven't started", () => {
    expect(cycleOptions("", NOW)).toEqual([
      "",
      "Spring 2027",
      "Fall 2027",
      "Spring 2028",
      "Fall 2028",
    ]);
  });

  test("FR-ONB-6 a saved cycle that isn't offered is kept, first", () => {
    expect(cycleOptions("Fall 2026", NOW)).toEqual([
      "",
      "Fall 2026",
      "Spring 2027",
      "Fall 2027",
      "Spring 2028",
      "Fall 2028",
    ]);
    expect(cycleOptions("Spring 2027", NOW)).toHaveLength(5);
  });

  test("FR-ONB-6 on January 1 the spring cycle drops off", () => {
    expect(cycleOptions("", new Date("2027-01-01T05:00:00Z"))[1]).toBe(
      "Fall 2027",
    );
  });
});

describe("FR-ONB-6 staleCycle", () => {
  test("FR-ONB-6 a saved cycle that has started gives the nudge", () => {
    expect(staleCycle("Fall 2026", NOW)).toBe(
      CYCLE_MESSAGES.stale("Fall 2026"),
    );
    expect(staleCycle("2026 - Fall", NOW)).toBe(
      CYCLE_MESSAGES.stale("Fall 2026"),
    );
  });

  test.each([["Spring 2027"], [null], [""], ["nonsense"]])(
    "FR-ONB-6 %j gives no nudge",
    (saved) => {
      expect(staleCycle(saved, NOW)).toBeNull();
    },
  );
});
