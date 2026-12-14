import { expect, test } from "@playwright/test";
import {
  GOOD_CODE,
  mockSupabaseAuth,
  openSignIn,
  TEST_EMAIL,
} from "./support/supabase-mock";

// FR-ONB-1: sign in with a 6-digit emailed code, @northeastern.edu only.
test("refuses a non-northeastern address before any request is sent", async ({
  page,
}) => {
  const seen = await mockSupabaseAuth(page);
  await openSignIn(page);
  await page.getByLabel("Northeastern email").fill("someone@gmail.com");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.locator("#sign-in-error")).toHaveText(
    "Use your @northeastern.edu email address.",
  );
  expect(seen).toEqual([]);
});

test("a wrong code shows a plain error and stays on sign-in", async ({
  page,
}) => {
  await mockSupabaseAuth(page);
  await openSignIn(page);
  await page.getByLabel("Northeastern email").fill(TEST_EMAIL);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.getByLabel("6-digit code").fill("000000");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator("#sign-in-error")).toContainText(
    "wrong or has expired",
  );
  await expect(page).toHaveURL(/\/sign-in/);
});

test("the right code signs in and opens setup", async ({ page }) => {
  await mockSupabaseAuth(page);
  await openSignIn(page);
  await page.getByLabel("Northeastern email").fill(TEST_EMAIL);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByText(TEST_EMAIL)).toBeVisible();
  await page.getByLabel("6-digit code").fill(GOOD_CODE);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/setup/);
});
