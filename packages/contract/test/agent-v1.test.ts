// FR-AGT-3 agent v1 contract schemas (plan Task 3, issue #3).
import { describe, expect, test } from "vitest";
import * as contract from "../src/agent-v1";
import { requestFixtures, responseFixtures } from "./fixtures";

const fixtures = { ...requestFixtures, ...responseFixtures };
type Name = keyof typeof fixtures;
const names = Object.keys(fixtures) as Name[];

describe("AC-1 every named schema exists and accepts a valid fixture", () => {
  test.each(names)("FR-AGT-3 %s parses its valid fixture", (name) => {
    const schema = contract[name];
    expect(schema.safeParse(fixtures[name]).success).toBe(true);
  });

  test("FR-AGT-3 DocType has the four doc types", () =>
    expect(contract.DocType.options).toEqual([
      "resume",
      "cover_letter",
      "work_sample",
      "transcript",
    ]));

  test("FR-AGT-3 NuworksSessionState is ok | expired", () =>
    expect(contract.NuworksSessionState.options).toEqual(["ok", "expired"]));
});
