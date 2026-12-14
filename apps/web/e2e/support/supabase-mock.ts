import type { Page } from "@playwright/test";

// Mocked auth (PRD section 8): the browser never reaches a real Supabase. The
// dev server runs with a fake NEXT_PUBLIC_SUPABASE_URL (see playwright.config.ts),
// and these routes answer the two Auth calls sign-in makes.
export const SUPABASE_ORIGIN = "http://127.0.0.1:54399";
export const GOOD_CODE = "123456";
export const TEST_EMAIL = "demo.student@northeastern.edu";

const session = {
  access_token: "e2e-fake-access-token",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  refresh_token: "e2e-fake-refresh-token",
  user: {
    id: "00000000-0000-4000-8000-000000000001",
    aud: "authenticated",
    role: "authenticated",
    email: TEST_EMAIL,
    app_metadata: {},
    user_metadata: {},
    created_at: "2026-01-01T00:00:00Z",
  },
};

/** Answers /auth/v1/otp and /auth/v1/verify. Returns the Auth requests seen. */
export async function mockSupabaseAuth(page: Page): Promise<string[]> {
  const seen: string[] = [];
  await page.route(`${SUPABASE_ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    seen.push(url.pathname);
    if (url.pathname.endsWith("/auth/v1/otp")) {
      return route.fulfill({ status: 200, json: {} });
    }
    if (url.pathname.endsWith("/auth/v1/verify")) {
      const body = route.request().postDataJSON() as { token?: string };
      return body.token === GOOD_CODE
        ? route.fulfill({ status: 200, json: session })
        : route.fulfill({
            status: 403,
            json: { code: "otp_expired", message: "Token has expired" },
          });
    }
    return route.fulfill({ status: 200, json: {} });
  });
  return seen;
}
