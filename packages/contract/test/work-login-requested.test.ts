// FR-AGT-2: WorkResponse gains a required top-level boolean `login_requested` (additive /v1).
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import * as contract from "../src/index";

const schema = () =>
  JSON.parse(
    readFileSync(
      new URL("../generated/agent-v1/WorkResponse.json", import.meta.url),
      "utf8",
    ),
  ) as { properties: Record<string, { type?: string }>; required: string[] };

describe("FR-AGT-2 WorkResponse.login_requested", () => {
  test.each([true, false])("parses login_requested=%s", (v) =>
    expect(
      contract.WorkResponse.safeParse({ applications: [], login_requested: v })
        .success,
    ).toBe(true),
  );
  test.each([["yes"], [1], [null], [undefined]])(
    "rejects non-boolean %s",
    (v) =>
      expect(
        contract.WorkResponse.safeParse({
          applications: [],
          login_requested: v,
        }).success,
      ).toBe(false),
  );
  test("is required", () =>
    expect(contract.WorkResponse.safeParse({ applications: [] }).success).toBe(
      false,
    ));
  test("stays a loose object: unknown keys are ignored", () =>
    expect(
      contract.WorkResponse.safeParse({
        applications: [],
        login_requested: false,
        extra: 1,
      }).success,
    ).toBe(true));
  test("generated JSON Schema lists it as a required boolean", () => {
    const s = schema();
    expect(s.properties.login_requested?.type).toBe("boolean");
    expect(s.required).toContain("login_requested");
  });
});
