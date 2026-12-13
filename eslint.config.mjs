// @ts-check
// ponytail: recommended sets only (no type-aware, react or next plugins). Add rule sets when a real bug class shows up.
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    // Service worker script runs in the worker scope, so `self` is a known global.
    files: ["apps/web/public/sw.js"],
    languageOptions: { globals: globals.serviceworker },
  },
  {
    ignores: [
      "**/node_modules/**",
      "**/.venv/**",
      "**/.next/**",
      "**/generated/**",
      "**/coverage/**",
      "**/dist/**",
      "apps/web/next-env.d.ts",
    ],
  },
);
