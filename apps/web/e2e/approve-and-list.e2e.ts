import { expect, type Page, test } from "@playwright/test";
import {
  GOOD_CODE,
  mockSupabaseAuth,
  openSignIn,
  TEST_EMAIL,
} from "./support/supabase-mock";

// Seeded data is served by the Supabase mock (e2e/support/supabase-mock.ts), so CI
// needs no secrets and no database.
async function signInAndOpen(page: Page, path: string) {
  await mockSupabaseAuth(page);
  await openSignIn(page);
  await page.getByLabel("Northeastern email").fill(TEST_EMAIL);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("6-digit code").fill(GOOD_CODE);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/setup/);
  await page.goto(path);
}

test("feed: seeded matches show with title, employer and score (FR-APR-2)", async ({
  page,
}) => {
  await signInAndOpen(page, "/feed");
  await expect(
    page.getByRole("heading", { name: "Backend Engineer Co-op" }),
  ).toBeVisible();
  await expect(page.getByText("Acme Robotics")).toBeVisible();
  await expect(page.getByText("Score 82")).toBeVisible();
});

test("approve: open a pending_approval application and tap Approve (FR-APR-3)", async ({
  page,
}) => {
  await signInAndOpen(page, "/review/00000000-0000-4000-8000-0000000000a2");
  await expect(
    page.getByRole("heading", { name: "Data Platform Co-op" }),
  ).toBeVisible();
  await expect(page.getByText("Resume · version 1")).toBeVisible();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(
    page.getByText(/^Approved\. Your laptop will submit/),
  ).toBeVisible();
});

test("list: the approved application shows in the applications list (FR-ANL-1)", async ({
  page,
}) => {
  await signInAndOpen(page, "/review/00000000-0000-4000-8000-0000000000a2");
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(
    page.getByText(/^Approved\. Your laptop will submit/),
  ).toBeVisible();
  // client-side link so the mock's in-memory state survives
  await page.goto("/applications");
  const row = page.locator("article", { hasText: "Data Platform Co-op" });
  await expect(row).toContainText("Approved, waiting to submit");
});
