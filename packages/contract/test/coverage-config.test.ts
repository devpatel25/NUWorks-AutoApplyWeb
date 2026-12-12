// Issue #7 (CI, no FR ID): `pnpm test` must fail when coverage drops below 70%.
import { expect, test } from "vitest";
import config from "../vitest.config";

test("coverage runs on every `vitest run` with the v8 provider", () => {
  expect(config.test?.coverage?.enabled).toBe(true);
  expect(config.test?.coverage?.provider).toBe("v8");
});

test.each(["lines", "statements", "functions", "branches"] as const)(
  "coverage threshold for %s is at least 70%%",
  (metric) => {
    const thresholds = config.test?.coverage?.thresholds as
      Record<string, unknown> | undefined;
    expect(thresholds?.[metric]).toBeGreaterThanOrEqual(70);
  },
);
