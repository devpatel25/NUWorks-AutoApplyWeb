// FR-AGT-3 AC-6: committed JSON Schema files match a fresh in-memory export.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { generateJsonSchemas, OUT_DIR } from "../scripts/export-json-schema";
import { requestFixtures, responseFixtures } from "./fixtures";

const generated = generateJsonSchemas();

test("FR-AGT-3 exports the 15 route schemas plus DocType and NuworksSessionState", () =>
  expect(Object.keys(generated)).toHaveLength(17));

test("FR-AGT-3 generated/agent-v1 holds exactly one file per schema", () =>
  expect(readdirSync(OUT_DIR).sort()).toEqual(
    Object.keys(generated)
      .map((name) => `${name}.json`)
      .sort(),
  ));

test.each(Object.keys(generated))(
  "FR-AGT-3 generated/agent-v1/%s.json is up to date (run pnpm --filter @nuworks/contract gen)",
  (name) =>
    expect(
      JSON.parse(readFileSync(join(OUT_DIR, `${name}.json`), "utf8")),
    ).toEqual(generated[name]),
);

test("FR-AGT-3 StatusUpdateRequest export keeps the failed-needs-reason rule", () =>
  expect(JSON.stringify(generated.StatusUpdateRequest)).toContain(
    '"required":["status","failure_reason"]',
  ));

// Draft 2020-12 treats `format` as an annotation: Python jsonschema skips it
// without a FormatChecker. Every format must also carry a pattern.
const formatsWithoutPattern = (node: unknown, path = ""): string[] => {
  if (node === null || typeof node !== "object") return [];
  const obj = node as Record<string, unknown>;
  const here =
    typeof obj.format === "string" && typeof obj.pattern !== "string"
      ? [`${path} (${obj.format})`]
      : [];
  return here.concat(
    Object.entries(obj).flatMap(([k, v]) =>
      formatsWithoutPattern(v, `${path}/${k}`),
    ),
  );
};

test.each(Object.keys(generated))(
  "FR-AGT-3 %s: every format also has a pattern for Python validators",
  (name) => expect(formatsWithoutPattern(generated[name])).toEqual([]),
);

test("FR-AGT-3 exported date-time pattern rejects a bare date", () => {
  const json = JSON.stringify(generated.JobsUploadRequest);
  const pattern = /"format":"date-time","pattern":"((?:[^"\\]|\\.)*)"/.exec(
    json,
  )?.[1];
  expect(pattern).toBeDefined();
  const re = new RegExp(JSON.parse(`"${pattern}"`) as string);
  expect(re.test("2026-12-06T15:00:00Z")).toBe(true);
  expect(re.test("2026-12-06T15:00:00+02:00")).toBe(true);
  expect(re.test("2026-12-06")).toBe(false);
});

test("FR-AGT-3 exported job url pattern pins https and the NUworks host", () => {
  const json = JSON.stringify(generated.JobsUploadRequest);
  const pattern = /"url":\{[^}]*?"pattern":"((?:[^"\\]|\\.)*)"/.exec(json)?.[1];
  expect(pattern).toBeDefined();
  const re = new RegExp(JSON.parse(`"${pattern}"`) as string);
  expect(re.test("https://northeastern-csm.symplicity.com/jobs")).toBe(true);
  expect(re.test("https://x@evil.example/")).toBe(false);
  expect(re.test("http://northeastern-csm.symplicity.com/jobs")).toBe(false);
});

// D3: requests reject unknown keys, responses ignore them (forward-compatible).
const objectNodes = (node: unknown): Record<string, unknown>[] => {
  if (node === null || typeof node !== "object") return [];
  const obj = node as Record<string, unknown>;
  return (obj.properties ? [obj] : []).concat(
    Object.values(obj).flatMap(objectNodes),
  );
};

test.each(Object.keys(requestFixtures))(
  "FR-AGT-3 %s export: every object sets additionalProperties false",
  (name) => {
    const nodes = objectNodes(generated[name]);
    expect(nodes.length).toBeGreaterThan(0);
    for (const o of nodes) expect(o.additionalProperties).toBe(false);
  },
);
test.each(Object.keys(responseFixtures))(
  "FR-AGT-3 %s export never sets additionalProperties false",
  (name) =>
    expect(JSON.stringify(generated[name])).not.toContain(
      '"additionalProperties":false',
    ),
);

test("FR-AGT-3 required_docs export carries uniqueItems", () =>
  expect(JSON.stringify(generated.JobsUploadRequest)).toContain(
    '"uniqueItems":true',
  ));

// Python's re (jsonschema, Pydantic) reads \d as any Unicode digit and lets a
// final $ match before a trailing "\n"; JS does neither. Exported patterns
// must mean the same in both.
const patterns = (node: unknown): string[] => {
  if (node === null || typeof node !== "object") return [];
  const obj = node as Record<string, unknown>;
  return (typeof obj.pattern === "string" ? [obj.pattern] : []).concat(
    Object.values(obj).flatMap(patterns),
  );
};

test.each(Object.keys(generated))(
  "FR-AGT-3 %s: exported patterns are Python-safe (no \\d, no bare final $)",
  (name) =>
    expect(
      patterns(generated[name]).filter(
        (p) => p.includes("\\d") || p.endsWith("$"),
      ),
    ).toEqual([]),
);
