import { defineConfig, devices } from "@playwright/test";

// PRD section 8 E2E. Auth is mocked at the network layer (e2e/support/supabase-mock.ts),
// so the server gets a fake public Supabase URL and anon key. No .env file, no real
// Supabase, no NUworks. Seeded-data specs wait on the I2 seed script (#53).
const PORT = 3100;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.e2e.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: "retain-on-failure" },
  projects: [{ name: "mobile-chrome", use: { ...devices["Pixel 7"] } }],
  webServer: {
    // A production build: the CSP and hydration are what students get, and NEXT_PUBLIC_* is inlined at build.
    command: `pnpm exec next build && pnpm exec next start --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/sign-in`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "https://e2e-fake.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "e2e-fake-anon-key",
    },
  },
});
