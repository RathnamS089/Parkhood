import { expect, test, type Page } from "@playwright/test";

/**
 * "Continue with Google" is the real Google sign-in in mock mode too. With the
 * Firebase keys in frontend/.env.local it opens Google's window; without them
 * it says so. Either way it never signs in the demo account by itself.
 */
async function pressGoogle(page: Page, name: string) {
  const button = page.getByRole("button", { name, exact: true });
  await expect(button).toBeVisible();
  await expect(page.getByRole("button", { name: /\(mock\)/ })).toHaveCount(0);
  const notSetUp = page.getByText("Google sign-in isn't set up on this site yet.", { exact: false });
  // Whichever comes first: Google's window (Firebase set up) or the message (it isn't).
  const popup = page.waitForEvent("popup", { timeout: 10_000 }).catch(() => null);
  const message = notSetUp.waitFor({ timeout: 10_000 }).then(() => "message" as const, () => null);
  await button.click();
  const first = await Promise.race([popup, message]);
  if (first === "message") return;
  expect(first, "neither Google's window nor the not-set-up message appeared").not.toBeNull();
  await first!.close();
}

test("Google sign-in on the sign-in page is real, not the demo account", async ({ page }) => {
  await page.goto("/login");
  await pressGoogle(page, "Continue with Google");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/bookings");
  await expect(page).toHaveURL(/\/login/); // still signed out
});

test("Google sign-up on the register page is real, not the demo account", async ({ page }) => {
  await page.goto("/register");
  await pressGoogle(page, "Sign up with Google");
  await expect(page).toHaveURL(/\/register/);
});
