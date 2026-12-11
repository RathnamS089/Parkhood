import { expect, test } from "@playwright/test";
import path from "node:path";

const listingId = "4af41294-7b49-4930-b626-95f7412e9651";
const nextBooking = "00000022-7b49-4930-b626-000000000001";
const pendingBooking = "00000022-7b49-4930-b626-000000000003";

test("registers a separate owner, saves onboarding, uploads and submits a listing", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Asha Test");
  await page.getByLabel("Email address").fill("asha@example.com");
  await page.getByLabel("Password", { exact: true }).fill("mock-password-27");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Use uppercase and lowercase letters and a number.", { exact: true })).toBeVisible();
  await page.getByLabel(/^Password/).fill("LimeOrbit9Up");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Set up your owner profile" })).toBeVisible();
  await page.getByLabel("Phone number").fill("+91 90000 10000");
  await page.getByLabel("Property address").fill("42 Test Lane, Bengaluru");
  await page.getByRole("button", { name: "Save and finish later" }).click();
  await expect(page.getByRole("heading", { name: /^Good (morning|afternoon|evening), / })).toBeVisible();
  await expect(page.getByText("Indiranagar Driveway")).toHaveCount(0);
  await page.goto("/onboarding");
  await expect(page.getByLabel("Property address")).toHaveValue("42 Test Lane, Bengaluru");
  await page.getByLabel("I own this property or have permission").check();
  await page.getByRole("button", { name: "Submit and continue" }).click();
  await expect(page.getByRole("heading", { name: /^Good (morning|afternoon|evening), / })).toBeVisible();

  await page.getByRole("link", { name: "Add parking", exact: true }).first().click();
  await page.getByLabel("Property address").fill("42 Test Lane, Bengaluru");
  await page.getByLabel("Locality").fill("Indiranagar, Bengaluru");
  await page.getByLabel("Property type").selectOption("Independent house");
  await page.getByLabel("Entrance location").fill("West gate");
  await expect(page.locator(".pin-map canvas")).toBeVisible();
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
  await page.getByLabel("Parking space photograph", { exact: true }).setInputFiles(path.resolve("public/parking-1.webp"));
  await expect(page.getByRole("img", { name: "Parking space", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { name: "Asha Driveway" })).toBeVisible();
  await page.getByRole("link", { name: "Continue draft" }).click();
  await page.getByRole("button", { name: "Facilities" }).click();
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

test("edits pricing, blocks a date, and pauses a listing with bookings preserved", async ({ page }) => {
  await page.goto("/parking/" + listingId);
  await page.getByRole("link", { name: "Change pricing" }).click();
  await page.getByLabel("Hourly price (₹)", { exact: true }).fill("110");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("₹110", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Manage availability" }).click();
  await page.getByLabel("Block a whole date").check();
  await page.getByLabel("Date to block").fill("2099-03-10");
  await page.getByRole("button", { name: "Add block" }).click();
  await page.getByRole("button", { name: "Save availability" }).click();
  await expect(page.getByRole("status")).toContainText("Availability saved");
  await page.getByLabel("Choose a date").fill("2099-03-10");
  await expect(page.getByText("Blocked", { exact: true })).toHaveCount(2);
  await page.goto("/dashboard");
  await page.getByRole("switch", { name: "Accept bookings for Indiranagar Driveway" }).click();
  await expect(page.getByRole("switch", { name: "Accept bookings for Indiranagar Driveway" })).not.toBeChecked();
  await page.goto("/bookings/" + nextBooking);
  await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
});

test("displays schedule, approves bookings, and verifies a demo arrival", async ({ page }) => {
  await page.goto("/schedule");
  await expect(page.getByRole("heading", { name: "Schedule", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Month", exact: true }).click();
  await expect(page.locator(".calendar-month")).toBeVisible();
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.locator(".timeline .timeline-date").first()).toBeVisible();
  await page.goto("/bookings/" + pendingBooking);
  await page.getByRole("button", { name: "Approve booking" }).click();
  await expect(page.getByText("Awaiting payment", { exact: true })).toHaveCount(2);
  await page.goto("/bookings/" + nextBooking);
  await page.getByRole("link", { name: "Check in Priya" }).click();
  await page.getByLabel("Customer’s six-digit OTP").fill("123123");
  await page.getByRole("button", { name: "Verify and confirm arrival" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "does not match" })).toBeVisible();
  await page.getByLabel("Customer’s six-digit OTP").fill("482901");
  await page.getByRole("button", { name: "Verify and confirm arrival" }).click();
  await expect(page.getByRole("heading", { name: "Booking details" })).toBeVisible();
  await expect(page.getByText("Parked", { exact: true })).toBeVisible();
  await expect(page.getByText("KA •••• 4821", { exact: true })).toBeVisible();
});

test("cancels a booking and records a pending demo refund", async ({ page }) => {
  await page.goto("/bookings/" + nextBooking);
  await page.getByRole("link", { name: "Cancel booking" }).click();
  await expect(page.getByRole("heading", { name: "Why are you cancelling this booking?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm cancellation" })).toBeDisabled();
  await page.getByLabel("Maintenance", { exact: true }).check();
  await page.getByLabel("Additional details (optional)").fill("Scheduled gate repairs");
  await page.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(page.getByText("Refund pending", { exact: true })).toBeVisible();
  await expect(page.getByText("Cancellation reason · Maintenance · Scheduled gate repairs")).toBeVisible();
});

test("shows balances, disabled demo payouts, and marks notifications read", async ({ page }) => {
  await page.goto("/revenue");
  await expect(page.getByRole("heading", { name: "Earnings", exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: /Earnings by day/ })).toBeVisible();
  await page.getByRole("button", { name: "Custom range" }).click();
  await page.getByLabel("From", { exact: true }).fill("2099-01-01");
  await page.getByLabel("To", { exact: true }).fill("2099-01-31");
  await expect(page.getByText("No earnings in this period")).toBeVisible();
  await page.getByRole("link", { name: "Payouts", exact: true }).click();
  await expect(page.getByRole("button", { name: "Request payout" })).toBeDisabled();
  await expect(page.getByText("Payouts can’t be requested in this demo.", { exact: false })).toBeVisible();
  await page.goto("/notifications");
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(page.getByText("You’re all caught up.")).toBeVisible();
});

test("supports the mobile bottom navigation and persists dark mode", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");
  const nav = page.getByRole("navigation", { name: "Mobile owner navigation" });
  await expect(nav).toBeVisible();
  await expect(nav.getByRole("link")).toHaveCount(5);
  await expect(page.getByRole("heading", { name: /^Good (morning|afternoon|evening), / })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await nav.getByRole("link", { name: "Profile" }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Appearance").selectOption("dark");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await nav.getByRole("link", { name: "Schedule" }).click();
  await expect(page.getByRole("heading", { name: "Schedule", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("signs out and protects owner pages until login", async ({ page }) => {
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Owner profile menu" }).click();
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await page.goto("/parking/" + listingId);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Indiranagar Driveway" })).toHaveCount(0);
  await page.getByRole("button", { name: "Open demo workspace" }).click();
  await expect(page.getByRole("heading", { name: /^Good (morning|afternoon|evening), / })).toBeVisible();
});


test("blocks owner check-in before the window and at the driver's no-show deadline", async ({ page }) => {
  const startClock = new Date("2026-12-10T09:30:00Z");
  await page.clock.setFixedTime(startClock);
  const futureBooking = "00000022-7b49-4930-b626-000000000006";
  await page.goto("/bookings/" + futureBooking);
  await expect(page.getByText(/Check-in opens .*30 minutes before arrival/)).toBeVisible();
  await expect(page.getByRole("link", { name: /^Check in / })).toHaveCount(0);
  await page.goto("/bookings/" + futureBooking + "/check-in");
  await expect(page.getByText(/Check-in opens .*30 minutes before arrival/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Verify and confirm arrival" })).toHaveCount(0);
  await page.goto("/bookings/" + nextBooking + "/check-in");
  await expect(page.getByRole("button", { name: "Verify and confirm arrival" })).toBeVisible();
  // The fixture starts after 15 minutes. Its check-in deadline is 10 minutes later.
  await page.clock.setFixedTime(new Date(startClock.getTime() + 25 * 60_000));
  await expect(page.getByText("The check-in window has closed.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Verify and confirm arrival" })).toHaveCount(0);
  await page.goto("/bookings/" + nextBooking);
  await expect(page.getByText("No show", { exact: true })).toBeVisible();
  await expect(page.getByText("Paid", { exact: true })).toBeVisible();
});

test("scans the driver QR payload and waits for owner confirmation", async ({ page }) => {
  await page.addInitScript(bookingId => {
    Object.defineProperty(window, "BarcodeDetector", { configurable: true, value: class {
      async detect() {
        return [{ rawValue: "parkfee:mock:" + bookingId }];
      }
    } });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: async () => new MediaStream() });
    HTMLMediaElement.prototype.play = async () => {};
  }, nextBooking);
  await page.goto("/bookings/" + nextBooking + "/check-in");
  await page.getByRole("button", { name: "Scan QR" }).click();
  await expect(page.getByText("QR scanned. Confirm arrival to verify the credential.")).toBeVisible();
  await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Verify and confirm arrival" }).click();
  await expect(page.getByRole("heading", { name: "Booking details" })).toBeVisible();
  await expect(page.getByText("Parked", { exact: true })).toBeVisible();
  await page.goto("/notifications");
  await expect(page.getByText("Honda City · KA •••• 4821", { exact: true })).toBeVisible();
});

test("redacts full plates left in a previous demo workspace", async ({ page }) => {
  const workspaceKey = "parkfee-owner-workspace-v1fef39496-2ce6-415b-b8b1-5792c0845a57";
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: /^Good (morning|afternoon|evening), / })).toBeVisible();
  await page.evaluate(key => {
    const data = JSON.parse(localStorage.getItem(key)!);
    const vehicle = data.bookings[0].vehicle;
    vehicle.registration = "KA 03 MN 4821";
    delete vehicle.plate_masked;
    data.notifications[0].description = "Honda City · KA 03 MN 4821";
    localStorage.setItem(key, JSON.stringify(data));
  }, workspaceKey);
  await page.goto("/bookings/" + nextBooking);
  await expect(page.getByText("KA •••• 4821", { exact: true })).toBeVisible();
  await expect(page.getByText("KA 03 MN 4821", { exact: true })).toHaveCount(0);
  await page.goto("/notifications");
  await expect(page.getByText("Honda City · KA •••• 4821", { exact: true })).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), workspaceKey)).not.toContain("KA 03 MN 4821");
});
