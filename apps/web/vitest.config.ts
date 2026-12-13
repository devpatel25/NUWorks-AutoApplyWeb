import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      enabled: true,
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      // ponytail: shadcn-generated UI and Next route shells hold no logic; E2E (Playwright) covers them.
      exclude: ["src/components/ui/**", "src/app/**/{layout,page}.tsx"],
      thresholds: { lines: 70, statements: 70, functions: 70, branches: 70 },
    },
  },
});
