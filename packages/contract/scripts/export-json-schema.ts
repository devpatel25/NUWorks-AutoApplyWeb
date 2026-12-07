// FR-AGT-3: writes generated/agent-v1/<SchemaName>.json for the Python agent.
// Run: pnpm --filter @nuworks/contract gen. Never hand-edit the output.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const SRC = new URL("../src/", import.meta.url).href;
// src/ uses extensionless imports so the web app's bundler can read it; plain
// node (this script) needs the .ts added. Scoped to imports made from src/.
registerHooks({
  resolve: (specifier, context, next) =>
    next(
      context.parentURL?.startsWith(SRC) && /^\.\.?\/[^.]+$/.test(specifier)
        ? `${specifier}.ts`
        : specifier,
      context,
    ),
});
// Dynamic so the hook is in place before src/ is resolved.
const { SCHEMAS } = await import("../src/agent-v1.ts");

export const OUT_DIR = fileURLToPath(
  new URL("../generated/agent-v1", import.meta.url),
);

// Python's re (jsonschema, Pydantic) reads \d as any Unicode digit and lets a
// final $ match before a trailing "\n". Both rewrites mean the same in JS, so
// Zod (JS) and the exported patterns still agree (test/json-schema-parity).
const portable = (node: unknown): unknown =>
  Array.isArray(node)
    ? node.map(portable)
    : node !== null && typeof node === "object"
      ? Object.fromEntries(
          Object.entries(node).map(([k, v]) => [
            k,
            k === "pattern" && typeof v === "string"
              ? v.replaceAll("\\d", "[0-9]").replace(/\$$/, "$(?!\\n)")
              : portable(v),
          ]),
        )
      : node;

export function generateJsonSchemas(): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(SCHEMAS).map(([name, schema]) => [
      name,
      portable(z.toJSONSchema(schema, { target: "draft-2020-12" })),
    ]),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });
  for (const [name, json] of Object.entries(generateJsonSchemas()))
    writeFileSync(
      join(OUT_DIR, `${name}.json`),
      JSON.stringify(json, null, 2) + "\n",
    );
}
