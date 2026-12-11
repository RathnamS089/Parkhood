import { expect, test, type Page } from "@playwright/test";
import { signInDemo, watchErrors } from "./helpers";

/**
 * The admin space in mock mode: the operations account approves a listing,
 * refunds a dispute on the demo driver's booking, suspends the demo driver
 * (who then can't sign in) and lifts it again. Everything lives in this
 * browser's demo store.
 */

async function signInAdmin(page: Page) {
  await page.goto("/login");
  await page.getByRole("button", { name: "sign in as admin" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
}

async function go(page: Page, name: string) {
  await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: new RegExp(`^${name}`) }).click();
}

test("admin: approve a listing, refund a dispute, suspend and lift a driver", async ({ page }) => {
  const errors = watchErrors(page);
  await signInAdmin(page);
  await expect(page.getByText("Listings to review")).toBeVisible();

  // Listing approval: the first waiting listing goes live and leaves the queue.
  await go(page, "Listings");
  await expect(page.getByRole("heading", { name: "Listings" })).toBeVisible();
  const first = page.getByRole("button", { name: /Covered driveway behind the bakery/ });
  await first.click();
  await page.getByRole("button", { name: "Approve and publish" }).click();
  await expect(page.getByText("Approved: Covered driveway behind the bakery")).toBeVisible();
  await expect(page.getByRole("button", { name: /Covered driveway behind the bakery/ })).toHaveCount(0);
  // Sending one back needs a note for the host.
  await page.getByRole("button", { name: /Basement bay B-12/ }).click();
  await page.getByRole("button", { name: "Send back" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /Tell the host why/ })).toBeVisible();
  await page.keyboard.press("Escape"); // closes the detail sheet on phones

  // Dispute on the demo driver's own booking: refund it in full (mock provider).
  await go(page, "Disputes");
  await page.getByRole("button", { name: /PF-DEMO11/ }).click();
  await page.getByLabel("Note to the driver").fill("Sorry about the blocked bay. Full refund on its way.");
  await page.getByRole("button", { name: /^Refund ₹\d/ }).click();
  await expect(page.getByText(/Refunded ₹\d+ on PF-DEMO11/)).toBeVisible();
  await expect(page.getByRole("button", { name: /PF-DEMO11/ })).toHaveCount(0);
  await page.getByRole("tab", { name: "Closed" }).click();
  await expect(page.getByRole("button", { name: /PF-DEMO11/ })).toBeVisible();

  // Money and live views render with their sections.
  await go(page, "Money");
  await expect(page.getByRole("heading", { name: "Host payouts" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Razorpay" })).toBeVisible();
  await go(page, "Live");
  await expect(page.getByRole("heading", { name: "Booking lines" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Parked now/ })).toBeVisible();

  // Suspend the demo driver: their sign-in stops working.
  await go(page, "Users");
  await page.getByRole("row", { name: /driver@parkfee\.dev/ }).getByRole("button", { name: "Suspend" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Reason").fill("Testing the suspension flow end to end.");
  await sheet.getByRole("button", { name: "Suspend" }).click();
  await expect(page.getByRole("row", { name: /driver@parkfee\.dev/ }).getByText("Suspended", { exact: true })).toBeVisible();
  await signOut(page);
  await page.getByRole("button", { name: "Sign in with the demo account" }).click();
  await expect(page.getByText(/This account is suspended/)).toBeVisible();
  await expect(page).toHaveURL(/\/login/);

  // Lift it, and the driver is back in, with the refund in their notifications.
  await signInAdmin(page);
  await go(page, "Users");
  await page.getByRole("row", { name: /driver@parkfee\.dev/ }).getByRole("button", { name: "Lift" }).click();
  await expect(page.getByRole("row", { name: /driver@parkfee\.dev/ }).getByText("Active", { exact: true })).toBeVisible();
  await signOut(page);
  await signInDemo(page, "/notifications");
  await expect(page.getByText("Refund from ParkFee support").first()).toBeVisible();

  // A driver who opens /admin gets a polite no.
  await page.goto("/admin");
  await expect(page.getByText("Admins only")).toBeVisible();

  expect(errors).toEqual([]);
});
