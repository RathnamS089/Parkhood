import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { signInDemo, watchErrors } from "./helpers";

/**
 * Host mode (/host) in mock mode: one app and one login, switched with the
 * Driver / Host control. The demo driver account hosts two sample spaces; any
 * other account starts hosting first. Everything lives in this browser's
 * demo store. Ported from the separate owner app's end-to-end tests.
 */

const listingId = "4af41294-7b49-4930-b626-95f7412e9651";
const nextBooking = "00000022-7b49-4930-b626-000000000001";
const pendingBooking = "00000022-7b49-4930-b626-000000000003";
const greeting = /^Good (morning|afternoon|evening), /;
const photo = path.resolve("frontend/public/demo/host/parking-1.webp");

async function openHost(page: Page, next = "/host") {
  await signInDemo(page, next);
  await expect(page).toHaveURL(new RegExp(next.replace(/\//g, "\\/") + "$"));
}

test("switches from driving to hosting and back with one login", async ({ page }) => {
  const errors = watchErrors(page);
  await signInDemo(page);
  const phone = (page.viewportSize()?.width ?? 0) < 768;
  if (phone) {
    await page.goto("/profile");
    await page.getByRole("link", { name: /Switch to hosting/ }).click();
  } else {
    await page.getByRole("navigation", { name: "Switch mode" }).getByRole("link", { name: "Host" }).click();
  }
  await expect(page).toHaveURL(/\/host$/);
  await expect(page.getByRole("heading", { name: greeting })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Accept bookings for Indiranagar Driveway" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Switch mode" }).getByRole("link", { name: "Host" })).toHaveAttribute("aria-current", "true");

  await page.getByRole("navigation", { name: "Switch mode" }).getByRole("link", { name: "Driver" }).click();
  await expect(page).not.toHaveURL(/\/host/);
  await expect(page.getByRole("navigation", { name: "Main" }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("a new account starts hosting, onboards, and submits a space", async ({ page }) => {
  // Any account other than the demo driver: the admin demo account will do.
  await page.goto("/login");
  await page.getByRole("button", { name: "sign in as admin" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto("/host");
  await expect(page.getByRole("heading", { name: "Rent out your parking space" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Start hosting/ })).toBeDisabled();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /Start hosting/ }).click();
  await expect(page.getByRole("heading", { name: greeting })).toBeVisible();
  await expect(page.getByText("Indiranagar Driveway")).toHaveCount(0);

  await page.goto("/host/onboarding");
  await expect(page.getByRole("heading", { name: "Set up your host profile" })).toBeVisible();
  await page.getByLabel("Phone number").fill("+91 90000 10000");
  await page.getByLabel("Property address").fill("42 Test Lane, Bengaluru");
  await page.getByLabel("I own this property or have permission").check();
  await page.getByRole("button", { name: "Submit and continue" }).click();
  await expect(page.getByRole("heading", { name: greeting })).toBeVisible();

  await page.getByRole("link", { name: "Add parking", exact: true }).first().click();
  await page.getByLabel("Property address").fill("42 Test Lane, Bengaluru");
  await page.getByLabel("Locality").fill("Indiranagar, Bengaluru");
  await page.getByLabel("Property type").selectOption("Independent house");
  await page.getByLabel("Entrance location").fill("West gate");
  await page.getByText("Enter coordinates").click();
  await page.getByLabel("Map pin latitude").fill("12.97");
  await page.getByLabel("Map pin longitude").fill("77.64");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Parking title").fill("Asha Driveway");
  await page.getByLabel("Description").fill("A wide, paved driveway beside the front gate.");
  await page.getByLabel("Bay length (m)").fill("5.5");
  await page.getByLabel("Bay width (m)").fill("2.7");
  await page.getByLabel("Height clearance (m)").fill("2.4");
  await page.getByLabel("Entrance width (m)").fill("3.1");
  await page.getByLabel("Sedan").check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Parking space photograph", { exact: true }).setInputFiles(photo);
  await expect(page.getByRole("img", { name: "Parking space", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { name: "Asha Driveway" })).toBeVisible();
  await page.getByRole("link", { name: "Continue draft" }).click();
  await expect(page.getByRole("button", { name: "Save draft" })).toBeVisible();
  // Desktop lists the steps beside the form; phones step through with Continue.
  const facilities = page.getByRole("button", { name: "Facilities" });
  if (await facilities.isVisible()) await facilities.click();
  for (let i = 0; i < 4 && !(await page.getByLabel("Lighting").isVisible()); i += 1) {
    await page.getByRole("button", { name: "Continue", exact: true }).click();
  }
  await page.getByLabel("Lighting").check();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Hourly price (₹)", { exact: true }).fill("95");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("Entry instructions").fill("Enter through the west gate.");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel("I own this space or have permission").check();
  await page.getByRole("button", { name: "Submit for review" }).click();
  await expect(page.getByText("Verification pending")).toBeVisible();
  await expect(page.getByRole("img", { name: "Asha Driveway", exact: true })).toBeVisible();
});

test("edits pricing, blocks a date, and pauses a space with bookings kept", async ({ page }) => {
  await openHost(page, "/host/parking/" + listingId);
  await page.getByRole("link", { name: "Change pricing" }).click();
  await page.getByLabel("Hourly price (₹)", { exact: true }).fill("110");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("₹110", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Manage availability" }).click();
  await page.getByLabel("Block a whole date").check();
  await page.getByLabel("Date to block").fill("2099-03-10");
  await page.getByRole("button", { name: "Add block" }).click();
  await page.getByRole("button", { name: "Save availability" }).click();
  await expect(page.getByText("Availability saved")).toBeVisible();
  await page.getByLabel("Choose a date").fill("2099-03-10");
  await expect(page.getByText("Blocked", { exact: true })).toHaveCount(2);
  await page.goto("/host");
  await page.getByRole("switch", { name: "Accept bookings for Indiranagar Driveway" }).click();
  await expect(page.getByRole("switch", { name: "Accept bookings for Indiranagar Driveway" })).not.toBeChecked();
  await page.goto("/host/bookings/" + nextBooking);
  await expect(page.getByText("Confirmed", { exact: true }).first()).toBeVisible();
});

test("shows the schedule, accepts a request, checks a driver in and collects the cash", async ({ page }) => {
  await openHost(page, "/host/schedule");
  await expect(page.getByRole("heading", { name: "Schedule", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Month", exact: true }).click();
  await expect(page.locator(".calendar-month")).toBeVisible();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.locator(".timeline .timeline-date").first()).toBeVisible();

  await page.goto("/host/bookings/" + pendingBooking);
  await page.getByRole("button", { name: "Accept booking" }).click();
  await expect(page.getByText(/^Booking accepted\. Meera pays you ₹[\d,]+ in cash on arrival\.$/)).toBeVisible();
  await expect(page.getByText("Confirmed", { exact: true }).first()).toBeVisible();

  await page.goto("/host/bookings/" + nextBooking);
  await page.getByRole("link", { name: "Check in Priya" }).click();
  await page.getByLabel("Customer’s six-digit OTP").fill("123123");
  await page.getByRole("button", { name: "Verify and confirm arrival" }).click();
  await expect(page.getByText(/does not match/).first()).toBeVisible();
  await page.getByLabel("Customer’s six-digit OTP").fill("482901");
  await page.getByRole("button", { name: "Verify and confirm arrival" }).click();
  await expect(page.getByRole("heading", { name: "Booking details" })).toBeVisible();
  await expect(page.getByText("Parked", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("KA •••• 4821", { exact: true }).first()).toBeVisible();

  // The driver is here: the owner is told to collect the cash, then marks it received.
  await expect(page.getByTestId("cash-panel")).toContainText(/Priya has arrived\. Collect ₹[\d,]+ in cash/);
  await page.goto("/host/notifications");
  await expect(page.getByText(/Priya .* arrived: collect ₹[\d,]+ cash/).first()).toBeVisible();
  await page.goto("/host");
  await expect(page.getByTestId("collect-cash")).toContainText("Priya");
  await page.goto("/host/bookings/" + nextBooking);
  await page.getByTestId("cash-panel").getByRole("button", { name: "Cash received" }).click();
  await expect(page.getByText(/Cash received: ₹[\d,]+\. Priya has been told\./).first()).toBeVisible();
  await expect(page.getByTestId("cash-panel")).toContainText(/Cash received · ₹/);
});

test("reports cash not received, then marks it received when it turns up", async ({ page }) => {
  await openHost(page, "/host/bookings/" + nextBooking);
  await page.getByRole("link", { name: "Check in Priya" }).click();
  await page.getByLabel("Customer’s six-digit OTP").fill("482901");
  await page.getByRole("button", { name: "Verify and confirm arrival" }).click();
  await expect(page.getByRole("heading", { name: "Booking details" })).toBeVisible();
  await page.getByTestId("cash-panel").getByRole("button", { name: "Not received" }).click();
  await page.getByRole("button", { name: "Report not received" }).click();
  await expect(page.getByText("Reported. ParkFee support will follow up.").first()).toBeVisible();
  await expect(page.getByTestId("cash-panel")).toContainText(/Reported not received · ₹/);
  await page.getByRole("button", { name: "Cash received after all" }).click();
  await expect(page.getByTestId("cash-panel")).toContainText(/Cash received · ₹/);
});

test("cancels a booking with a reason; nothing is owed", async ({ page }) => {
  await openHost(page, "/host/bookings/" + nextBooking);
  await page.getByRole("link", { name: "Cancel booking" }).click();
  await expect(page.getByRole("heading", { name: "Why are you cancelling this booking?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm cancellation" })).toBeDisabled();
  await page.getByLabel("Maintenance", { exact: true }).check();
  await page.getByLabel("Additional details (optional)").fill("Scheduled gate repairs");
  await page.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(page.getByText("Cancelled", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Cancellation reason · Maintenance · Scheduled gate repairs")).toBeVisible();
  await expect(page.getByTestId("cash-panel")).toHaveCount(0);
});

test("shows the cash collected, with no payouts, and marks notifications read", async ({ page }) => {
  await openHost(page, "/host/revenue");
  await expect(page.getByRole("heading", { name: "Earnings", exact: true })).toBeVisible();
  await expect(page.getByText(/You keep all of it: ParkFee takes no fee/)).toBeVisible();
  await expect(page.getByRole("img", { name: /Cash collected by day/ })).toBeVisible();
  await expect(page.getByText("To collect now")).toBeVisible();
  await expect(page.getByText("Reported not received")).toBeVisible();
  await expect(page.getByRole("link", { name: "Payouts", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Custom range" }).click();
  await page.getByLabel("From", { exact: true }).fill("2099-01-01");
  await page.getByLabel("To", { exact: true }).fill("2099-01-31");
  await expect(page.getByText("No cash collected in this period")).toBeVisible();
  await page.goto("/host/notifications");
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(page.getByText("You’re all caught up.")).toBeVisible();
});

test("phone tab bar, and the theme set in hosting applies to the whole app", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHost(page);
  const tabs = page.getByRole("navigation", { name: "Hosting" });
  await expect(tabs).toBeVisible();
  await expect(tabs.getByRole("link")).toHaveCount(5);
  await expect(page.getByRole("heading", { name: greeting })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await tabs.getByRole("link", { name: "Profile" }).click();
  await expect(page.getByRole("heading", { name: "Host profile" })).toBeVisible();
  await page.getByRole("link", { name: "Settings" }).first().click();
  await page.getByLabel("Appearance").selectOption("dark");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await tabs.getByRole("link", { name: "Schedule" }).click();
  await expect(page.getByRole("heading", { name: "Schedule", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.goto("/");
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
});

test("signing out closes hosting until the next sign-in", async ({ page }) => {
  await openHost(page, "/host/settings");
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/host/parking/" + listingId);
  await expect(page).toHaveURL(/\/login\?next=%2Fhost%2Fparking%2F/);
  await expect(page.getByRole("heading", { name: "Indiranagar Driveway" })).toHaveCount(0);
  await page.getByRole("button", { name: "Sign in with the demo account" }).click();
  await expect(page.getByRole("heading", { name: "Indiranagar Driveway" })).toBeVisible();
});

test("blocks check-in before the window and at the driver's no-show deadline", async ({ page }) => {
  const startClock = new Date("2026-12-10T09:30:00Z");
  await page.clock.setFixedTime(startClock);
  const futureBooking = "00000022-7b49-4930-b626-000000000006";
  await openHost(page, "/host/bookings/" + futureBooking);
  await expect(page.getByText(/Check-in opens .*30 minutes before arrival/)).toBeVisible();
  await expect(page.getByRole("link", { name: /^Check in / })).toHaveCount(0);
  await page.goto("/host/bookings/" + futureBooking + "/check-in");
  await expect(page.getByText(/Check-in opens .*30 minutes before arrival/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Verify and confirm arrival" })).toHaveCount(0);
  await page.goto("/host/bookings/" + nextBooking + "/check-in");
  await expect(page.getByRole("button", { name: "Verify and confirm arrival" })).toBeVisible();
  // The sample booking starts after 15 minutes. Its check-in deadline is 10 minutes later.
  await page.clock.setFixedTime(new Date(startClock.getTime() + 25 * 60_000));
  await expect(page.getByText("The check-in window has closed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Verify and confirm arrival" })).toHaveCount(0);
  await page.goto("/host/bookings/" + nextBooking);
  await expect(page.getByText("No show", { exact: true }).first()).toBeVisible();
});

test("scans the driver's QR code and waits for the host to confirm", async ({ page }) => {
  await page.addInitScript(bookingId => {
    Object.defineProperty(window, "BarcodeDetector", { configurable: true, value: class {
      async detect() {
        return [{ rawValue: "parkfee:mock:" + bookingId }];
      }
    } });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: async () => new MediaStream() });
    HTMLMediaElement.prototype.play = async () => {};
  }, nextBooking);
  await openHost(page, "/host/bookings/" + nextBooking + "/check-in");
  await page.getByRole("button", { name: "Scan QR" }).click();
  await expect(page.getByText("QR scanned. Confirm arrival to verify the credential.")).toBeVisible();
  await page.getByRole("button", { name: "Verify and confirm arrival" }).click();
  await expect(page.getByRole("heading", { name: "Booking details" })).toBeVisible();
  await expect(page.getByText("Parked", { exact: true }).first()).toBeVisible();
  await page.goto("/host/notifications");
  await expect(page.getByText(/Honda City · KA •••• 4821/).first()).toBeVisible();
});

test("unknown host pages show the not-found page", async ({ page }) => {
  await signInDemo(page);
  await page.goto("/host/nothing-here");
  await expect(page.getByRole("heading", { name: "This page doesn't exist" })).toBeVisible();
});
