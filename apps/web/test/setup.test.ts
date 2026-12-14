// FR-ONB-2 setup wizard rules: step order, resuming, and where the app opens.
import { describe, expect, test } from "vitest";
import {
  SETUP_DONE,
  SETUP_STEPS,
  STEP_INFO,
  advance,
  canOpen,
  parseProgress,
  nextStep,
  previousStep,
  startPath,
  stepNumber,
} from "../src/lib/setup";
import { AFTER_SIGN_IN } from "../src/lib/sign-in";

describe("FR-ONB-2 step order", () => {
  test("FR-ONB-2 follows setup spec 5.2 on the web side", () => {
    expect(SETUP_STEPS).toEqual([
      "profile",
      "install",
      "pair",
      "github",
      "filters",
      "extras",
    ]);
  });

  test("FR-ONB-2 every step has a title and a short explanation", () => {
    for (const step of SETUP_STEPS) {
      expect(STEP_INFO[step].title.length).toBeGreaterThan(0);
      expect(STEP_INFO[step].body.length).toBeGreaterThan(0);
    }
    expect(STEP_INFO.profile.link?.href).toBe("/profile");
  });

  test("FR-ONB-3 the pair step opens the pairing screen", () => {
    expect(STEP_INFO.pair.link?.href).toBe("/pair");
    expect(STEP_INFO.pair.body).not.toMatch(/later update/);
  });
});

describe("FR-ONB-2 parseProgress", () => {
  test.each([
    [null, "profile"],
    [undefined, "profile"],
    ["", "profile"],
    ["nonsense", "profile"],
    ["Filters", "profile"],
    ["pair", "pair"],
    ["extras", "extras"],
    ["feed", "feed"],
  ] as const)("FR-ONB-2 %j resumes at %j", (raw, progress) => {
    expect(parseProgress(raw)).toBe(progress);
  });
});

describe("FR-ONB-2 stepNumber", () => {
  test.each([
    ["profile", 1],
    ["pair", 3],
    ["extras", 6],
    ["feed", 7],
  ] as const)("FR-ONB-2 %s is step %i", (progress, n) => {
    expect(stepNumber(progress)).toBe(n);
  });
});

describe("FR-ONB-2 advance", () => {
  test.each([
    ["profile", "profile", "install"],
    ["filters", "filters", "extras"],
    ["extras", "extras", SETUP_DONE],
  ] as const)("FR-ONB-2 at %s, finishing %s saves %s", (p, step, next) => {
    expect(advance(p, step)).toBe(next);
  });

  test.each([
    ["pair", "profile"],
    ["extras", "install"],
    [SETUP_DONE, "filters"],
  ] as const)(
    "FR-ONB-2 at %s, redoing %s never moves progress back",
    (p, step) => {
      expect(advance(p, step)).toBe(p);
    },
  );
});

describe("FR-ONB-2 previousStep", () => {
  test("FR-ONB-2 the first step has nothing before it", () => {
    expect(previousStep("profile")).toBeNull();
  });
  test("FR-ONB-2 later steps go back one", () => {
    expect(previousStep("pair")).toBe("install");
    expect(previousStep("extras")).toBe("filters");
  });
});

describe("FR-ONB-2 nextStep", () => {
  test("FR-ONB-2 each step goes forward one", () => {
    expect(nextStep("profile")).toBe("install");
    expect(nextStep("filters")).toBe("extras");
  });
  test("FR-ONB-2 the last step has nothing after it", () => {
    expect(nextStep("extras")).toBeNull();
  });
});

describe("FR-ONB-2 canOpen", () => {
  test.each([
    ["pair", "profile", true],
    ["pair", "pair", true],
    ["pair", "github", false],
    ["profile", "install", false],
    [SETUP_DONE, "extras", true],
  ] as const)("FR-ONB-2 at %s, opening %s is %s", (p, step, ok) => {
    expect(canOpen(p, step)).toBe(ok);
  });
});

describe("FR-ONB-2 startPath", () => {
  test("FR-ONB-2 a signed-out student signs in first", () => {
    expect(startPath(false, "profile")).toBe("/sign-in");
    expect(startPath(false, SETUP_DONE)).toBe("/sign-in");
  });
  test("FR-ONB-2 unfinished setup resumes the wizard", () => {
    expect(startPath(true, "profile")).toBe("/setup");
    expect(startPath(true, "extras")).toBe("/setup");
  });
  test("FR-ONB-2 finished setup opens the feed", () => {
    expect(startPath(true, SETUP_DONE)).toBe("/feed");
  });
});

describe("FR-ONB-2 after sign-in", () => {
  test("FR-ONB-2 sign-in hands over to the wizard, which resumes or opens the feed", () => {
    expect(AFTER_SIGN_IN).toBe("/setup");
  });
});
