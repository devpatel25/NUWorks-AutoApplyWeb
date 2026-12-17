// FR-AGT-2: WorkResponse gains a required top-level `login_requested_at` (datetime or null, additive /v1).
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import * as contract from "../src/index";

const schema = () =>
  JSON.parse(
    readFileSync(
      new URL("../generated/agent-v1/WorkResponse.json", import.meta.url),
      "utf8",
    ),
  ) as { properties: Record<string, unknown>; required: string[] };

const parse = (login_requested_at: unknown) =>
  contract.WorkResponse.safeParse({ applications: [], login_requested_at })
    .success;

describe("FR-AGT-2 WorkResponse.login_requested_at", () => {
  test.each([
    ["Z", "2026-12-16T10:00:00Z"],
    ["offset", "2026-12-16T10:00:00+00:00"],
    ["null", null],
  ])("accepts %s", (_n, v) => expect(parse(v)).toBe(true));
  test.each([["yes"], [1], [true], [undefined], ["2026-12-16"]])(
    "rejects %s",
    (v) => expect(parse(v)).toBe(false),
  );
  test("is required", () =>
    expect(contract.WorkResponse.safeParse({ applications: [] }).success).toBe(
      false,
    ));
  test("stays a loose object: unknown keys are ignored", () =>
    expect(
      contract.WorkResponse.safeParse({
        applications: [],
        login_requested_at: null,
        extra: 1,
      }).success,
    ).toBe(true));
  test("generated JSON Schema lists it as required and drops the old boolean", () => {
    const s = schema();
    expect(s.properties.login_requested_at).toBeDefined();
    expect(s.properties.login_requested).toBeUndefined();
    expect(s.required).toContain("login_requested_at");
  });
});
