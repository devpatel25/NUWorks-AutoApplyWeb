// FR-ONB-4 the student's own filters: reading a saved row into the form,
// checking the form, and the row a save writes.
import { describe, expect, test } from "vitest";
import {
  FILTERS_MESSAGES,
  type FiltersForm,
  formFromRow,
  intervalOptions,
  parseFilters,
} from "../src/lib/filters";
import { STEP_INFO } from "../src/lib/setup";

const DEFAULTS: FiltersForm = {
  postedWithinDays: "30",
  excludeKeywords: "",
  excludeCompanies: "",
  checkIntervalMin: "30",
  quietStart: "",
  quietEnd: "",
  coopCycle: "",
};
const form = (over: Partial<FiltersForm> = {}): FiltersForm => ({
  ...DEFAULTS,
  ...over,
});
const errorsOf = (f: FiltersForm) => {
  const parsed = parseFilters(f);
  return parsed.ok ? {} : parsed.errors;
};

describe("FR-ONB-4 formFromRow", () => {
  test("FR-ONB-4 no saved row gives the table defaults", () => {
    expect(formFromRow(null)).toEqual(DEFAULTS);
  });

  test("FR-ONB-4 a saved row fills every field, one list entry per line", () => {
    expect(
      formFromRow({
        posted_within_days: 14,
        exclude_keywords: ["senior", "phd"],
        exclude_companies: ["Example Excluded Co (fictional)"],
        check_interval_min: 60,
        quiet_hours: { start: "22:00", end: "07:00" },
      }),
    ).toEqual({
      postedWithinDays: "14",
      excludeKeywords: "senior\nphd",
      excludeCompanies: "Example Excluded Co (fictional)",
      checkIntervalMin: "60",
      quietStart: "22:00",
      quietEnd: "07:00",
      coopCycle: "",
    });
  });

  test("FR-ONB-4 null columns or a row that doesn't parse fall back to defaults", () => {
    expect(
      formFromRow({
        posted_within_days: null,
        exclude_keywords: null,
        exclude_companies: null,
        check_interval_min: null,
        quiet_hours: null,
      }),
    ).toEqual(DEFAULTS);
    expect(formFromRow("junk")).toEqual(DEFAULTS);
  });
});

describe("FR-ONB-4 parseFilters", () => {
  test("FR-ONB-4 a good form becomes the row to save", () => {
    expect(
      parseFilters(
        form({
          postedWithinDays: "7",
          excludeKeywords: " senior, phd \n\nSenior\nmanager,",
          excludeCompanies: "Fictional Corp\n",
          checkIntervalMin: "60",
          quietStart: "22:00",
          quietEnd: "07:00",
        }),
      ),
    ).toEqual({
      ok: true,
      row: {
        posted_within_days: 7,
        // Split on commas and new lines, trimmed, blanks and repeats dropped.
        exclude_keywords: ["senior", "phd", "manager"],
        exclude_companies: ["Fictional Corp"],
        check_interval_min: 60,
        quiet_hours: { start: "22:00", end: "07:00" },
        coop_cycle: null,
      },
    });
  });

  test("FR-ONB-4 empty quiet hours and empty lists are saved as none", () => {
    expect(parseFilters(DEFAULTS)).toEqual({
      ok: true,
      row: {
        posted_within_days: 30,
        exclude_keywords: [],
        exclude_companies: [],
        check_interval_min: 30,
        quiet_hours: null,
        coop_cycle: null,
      },
    });
  });

  test("FR-ONB-4 posted-within must be 7, 14, 30 or 60 days", () => {
    expect(errorsOf(form({ postedWithinDays: "45" }))).toEqual({
      postedWithinDays: FILTERS_MESSAGES.postedWithin,
    });
  });

  test.each(["5", "abc", "2000", "30.5", ""])(
    "FR-ONB-4 check interval %j is refused (15 minutes to 24 hours)",
    (value) => {
      expect(errorsOf(form({ checkIntervalMin: value }))).toEqual({
        checkIntervalMin: FILTERS_MESSAGES.interval,
      });
    },
  );

  test("FR-ONB-4 a saved interval outside the list but in range is kept", () => {
    expect(parseFilters(form({ checkIntervalMin: "45" }))).toMatchObject({
      ok: true,
      row: { check_interval_min: 45 },
    });
  });

  test("FR-ONB-4 lists have a size and length limit", () => {
    const many = Array.from({ length: 51 }, (_, i) => `word${i}`).join("\n");
    expect(errorsOf(form({ excludeKeywords: many }))).toEqual({
      excludeKeywords: FILTERS_MESSAGES.tooMany,
    });
    expect(errorsOf(form({ excludeCompanies: "x".repeat(101) }))).toEqual({
      excludeCompanies: FILTERS_MESSAGES.tooLong,
    });
  });

  test("FR-ONB-4 quiet hours need both times, valid, and different", () => {
    expect(errorsOf(form({ quietStart: "22:00" }))).toEqual({
      quietStart: FILTERS_MESSAGES.quietBoth,
    });
    expect(errorsOf(form({ quietStart: "25:00", quietEnd: "07:00" }))).toEqual({
      quietStart: FILTERS_MESSAGES.quietTime,
    });
    expect(errorsOf(form({ quietStart: "22:00", quietEnd: "7am" }))).toEqual({
      quietEnd: FILTERS_MESSAGES.quietTime,
    });
    expect(errorsOf(form({ quietStart: "22:00", quietEnd: "22:00" }))).toEqual({
      quietStart: FILTERS_MESSAGES.quietSame,
    });
  });

  test("FR-ONB-4 several bad fields are all reported at once", () => {
    expect(
      Object.keys(
        errorsOf(form({ postedWithinDays: "1", checkIntervalMin: "1" })),
      ).sort(),
    ).toEqual(["checkIntervalMin", "postedWithinDays"]);
  });
});

describe("FR-ONB-4 intervalOptions", () => {
  test("FR-ONB-4 the fixed choices, plus a saved value that isn't one of them", () => {
    expect(intervalOptions("30")).toEqual([15, 30, 60, 120, 240]);
    expect(intervalOptions("45")).toEqual([15, 30, 45, 60, 120, 240]);
    expect(intervalOptions("")).toEqual([15, 30, 60, 120, 240]);
    expect(intervalOptions("5")).toEqual([15, 30, 60, 120, 240]);
  });
});

describe("FR-ONB-2 setup links to the filters page", () => {
  test("FR-ONB-4 the extras step opens /filters", () => {
    expect(STEP_INFO.extras.link).toEqual({
      href: "/filters",
      label: "Open your filters",
    });
  });
});

describe("FR-ONB-6 the co-op cycle filter", () => {
  test("FR-ONB-6 a saved cycle fills the form, in the form's own wording", () => {
    expect(formFromRow({ coop_cycle: "Spring 2027" }).coopCycle).toBe(
      "Spring 2027",
    );
    expect(formFromRow({ coop_cycle: "2027 - Fall" }).coopCycle).toBe(
      "Fall 2027",
    );
  });

  test("FR-ONB-6 a saved label the form doesn't know is kept as it is", () => {
    expect(formFromRow({ coop_cycle: "Summer 2027" }).coopCycle).toBe(
      "Summer 2027",
    );
  });

  test("FR-ONB-6 a picked cycle is saved", () => {
    const parsed = parseFilters(form({ coopCycle: "Fall 2027" }));
    expect(parsed.ok && parsed.row.coop_cycle).toBe("Fall 2027");
  });

  test("FR-ONB-6 no cycle is saved as none", () => {
    const parsed = parseFilters(form({ coopCycle: " " }));
    expect(parsed.ok && parsed.row.coop_cycle).toBeNull();
  });

  test("FR-ONB-6 an unknown label must be changed before saving", () => {
    expect(errorsOf(form({ coopCycle: "Summer 2027" }))).toEqual({
      coopCycle: FILTERS_MESSAGES.coopCycle,
    });
  });
});
