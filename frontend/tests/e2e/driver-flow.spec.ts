import { expect, test } from "@playwright/test";
import { resetRush, signInDemo, watchErrors } from "./helpers";

test.beforeEach(async ({ request }) => {
  await resetRush(request);
});

/**
 * The wireframe's main path: home → search results → details → availability
 * → checkout (cash on arrival, nothing paid in the app) → confirmation
 * → check-in → active (extend, owner marks the cash received) → check-out
 * with ratings → My bookings.
 */
test("search, filter, pick a time, book with cash on arrival and see the confirmation", async ({ page }, info) => {
  const errors = watchErrors(page);
  // Fixed clock: the demo's other drivers book different times each day, and at
  // some hours both covered spaces near Jayanagar Metro are taken for the default
  // search time, so the details page offers "Pick another time" instead. On this
  // Tuesday the first one is free from 10:30 to 12:30.
  await page.clock.install({ time: new Date("2027-01-12T10:05:00+05:30") });
  await signInDemo(page);

  // Home: destination search
  await expect(page.getByRole("heading", { name: /where to/i })).toBeVisible();
  await page.getByRole("combobox", { name: "Destination" }).fill("jayanagar metro");
  await page.getByRole("option", { name: /Jayanagar Metro/ }).click();

  // Results
  await expect(page).toHaveURL(/\/explore\?/);
  await expect(page.getByRole("heading", { name: /Near Jayanagar Metro/ })).toBeVisible();
  const first = page.locator('a[href^="/parking/"]').first();
  await expect(first).toBeVisible();

  // Filters: "Covered" narrows the list and is reflected in the URL
  await page.getByRole("button", { name: "Covered", exact: true }).click();
  await expect(page).toHaveURL(/fcovered=1/);
  await page.locator('a[href^="/parking/"]').first().click();

  // Details: no exact address before booking
  await expect(page).toHaveURL(/\/parking\/[0-9a-f-]+/);
  await expect(page.getByText(/exact address, entrance photo and entry steps are shared once/i)).toBeVisible();
  await page.getByRole("link", { name: /^Book Parking$/i }).last().click();

  // Booking details: registration no. and type, licence + ID on file, fit check, owner's terms
  await expect(page).toHaveURL(/\/book\?/);
  await expect(page.getByText(/^Fits /)).toBeVisible();
  await expect(page.getByText(/Licence KA •••• 2345/)).toBeVisible();
  // Continue isn't greyed out: before the terms are accepted it takes you to them.
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("checkbox", { name: /I agree/ })).toBeFocused();
  await expect(page).toHaveURL(/\/book\?/);
  await page.getByRole("checkbox", { name: /I agree/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();

  // Availability: tap two free slots to make a range; the price updates
  await expect(page.getByRole("heading", { name: "Choose your time" })).toBeVisible();
  // Pick tomorrow so the test doesn't depend on the current hour.
  await page.getByRole("radiogroup", { name: "Date" }).getByRole("radio").nth(1).click();
  const free = page.locator('button[data-state="available"]');
  await expect(free.first()).toBeVisible();
  const n = await free.count();
  expect(n).toBeGreaterThan(4);
  await free.nth(0).click();
  // The tapped slot is now "selected", so nth(0) is the next free slot: this grows the range.
  await free.nth(0).click();
  await expect(page.locator('button[data-state="selected"]')).toHaveCount(2);
  await expect(page.getByText(/^Total$/)).toBeVisible();
  // Extend to a 2-hour selection via the end selector when the stay is too short.
  const end = page.getByLabel("End time");
  const opts = await end.locator("option:not([disabled])").allTextContents();
  await end.selectOption({ label: opts[Math.min(3, opts.length - 1)] });
  await page.getByRole("button", { name: "Continue" }).click();

  // Checkout: no fees and nothing to pay now; the price is paid in cash on arrival.
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  await expect(page.getByText("Pay in cash on arrival", { exact: true })).toBeVisible();
  await expect(page.getByText(/nothing to pay now/)).toBeVisible();
  await expect(page.getByText("Platform fee", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/terms accepted/)).toBeVisible();
  await expect(page.getByText(/Arrive by .* no-show/)).toBeVisible();
  await page.getByRole("button", { name: /^(Confirm booking|Send request)$/ }).click();
  await expect(page).toHaveURL(/\/bookings\/[0-9a-f-]+/);
  // An instant space is booked at once; a request-to-book space waits for the owner.
  if (/[?&]confirmed=1/.test(page.url())) {
    await expect(page.getByText("You're booked!")).toBeVisible();
    await expect(page.getByText(/Pay .* in cash when you arrive/).first()).toBeVisible();
    await expect(page.getByText(/demo address/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Add to Google Calendar" })).toHaveAttribute("href", /calendar\.google\.com/);
  } else {
    await expect(page.getByText(/Waiting for .* to accept/)).toBeVisible();
    await page.getByRole("button", { name: "Simulate owner accepting (mock)" }).click();
    await expect(page.getByText(/accepted\. You're booked!/).first()).toBeVisible();
  }
  await expect(page.getByTestId("cash-card")).toContainText(/in cash/);
  await page.screenshot({ path: test.info().outputPath(`confirmation-${info.project.name}.png`) });
  expect(errors).toEqual([]);
});

test("check in, pay cash, countdown, extend and check out an active booking", async ({ page }) => {
  // The longest flow here: against `next dev` it runs close to the default 60 s.
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  // Fixed clock so the current slot is free whatever time the suite runs. Time still flows.
  await page.clock.install({ time: new Date("2027-01-11T10:05:00+05:30") });
  await signInDemo(page);
  // Book the 24-hour self check-in driveway for the current slot so check-in is open now.
  await page.goto("/parking/6b1f0c2e-8a4d-4c7e-9f00-000000000009/book");
  await page.getByRole("checkbox", { name: /I agree/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/availability\?.*terms=/);
  const free = page.locator('button[data-state="available"]');
  await expect(free.first()).toBeVisible();
  await free.nth(0).click();
  await free.nth(0).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page).toHaveURL(/confirmed=1/);

  // Check in (self check-in space): the cash to hand over is shown up front.
  await page.getByRole("button", { name: /^Check in$/i }).click();
  await expect(page.getByRole("heading", { name: "Check in" })).toBeVisible();
  await expect(page.getByTestId("check-in-cash")).toContainText(/Pay .* ₹[\d,.]+ in cash/);
  await page.getByRole("button", { name: /Check in$/ }).click();

  // Active session with a live countdown that survives reload
  await expect(page).toHaveURL(/\/active$/);
  const timer = page.getByRole("timer");
  await expect(timer).toHaveText(/\d+:\d{2}:\d{2}/);
  const before = await timer.textContent();
  await page.reload();
  await expect(page.getByRole("timer")).toHaveText(/\d+:\d{2}:\d{2}/);
  expect(before).not.toBeNull();

  // The owner is told to collect the cash; the driver sees what to pay now.
  await expect(page.getByTestId("cash-card")).toContainText(/Pay .* in cash now/);

  // Extend: availability is checked first, and the extra is paid in cash too.
  await page.getByRole("button", { name: "Extend" }).click();
  await page.getByRole("button", { name: "+30m" }).click();
  await expect(page.getByText(/Available\.|booked or closed/)).toBeVisible();
  const extend = page.getByRole("button", { name: /^Extend for .* more in cash$/ });
  if (await extend.isVisible() && await extend.isEnabled()) {
    await extend.click();
    await expect(page.getByText(/Extended until/).first()).toBeVisible();
  } else {
    await page.keyboard.press("Escape");
  }

  // The owner marks the cash received (simulated in mock mode) and the driver sees it.
  await page.goto(page.url().replace(/\/active$/, ""));
  await page.getByRole("button", { name: "Simulate owner: cash received (mock)" }).click();
  await expect(page.getByText(/marked the cash as received/)).toBeVisible();
  await page.goto(page.url().replace(/(\/bookings\/[0-9a-f-]+).*$/, "$1/active"));
  await expect(page.getByTestId("cash-card")).toContainText(/paid in cash/);

  // Check out and review
  await page.getByRole("button", { name: "Check out" }).first().click();
  await page.getByRole("button", { name: "Check out" }).last().click();
  await expect(page).toHaveURL(/\/check-out$/);
  await expect(page.getByText("Parking complete")).toBeVisible();
  await expect(page.getByText(/^Cash to /)).toBeVisible();
  await expect(page.getByText(/paid in cash\.$/)).toBeVisible();
  await page.getByRole("radiogroup", { name: "Parking rating" }).getByRole("radio", { name: "5 stars" }).click();
  await page.getByRole("radiogroup", { name: "Owner rating" }).getByRole("radio", { name: "4 stars" }).click();
  await page.getByLabel("Review (optional)").fill("Easy to find, owner was helpful.");
  await page.getByRole("button", { name: "Submit review" }).click();
  await expect(page.getByText("Thanks, your review is in.")).toBeVisible();

  // My bookings: completed tab lists it
  await page.goto("/bookings?tab=completed");
  await expect(page.getByRole("tab", { name: /Completed/ })).toHaveAttribute("data-state", "active");
  await expect(page.getByText("Driveway near Manipal Hospital").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("join the waiting queue for booked time and take the slot when it's released", async ({ page }) => {
  const errors = watchErrors(page);
  await page.clock.install({ time: new Date("2027-01-11T10:05:00+05:30") });
  await signInDemo(page);
  await page.goto("/parking/6b1f0c2e-8a4d-4c7e-9f00-000000000009/book");
  await page.getByRole("checkbox", { name: /I agree/ }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/terms=/);
  // Next day: find a booked slot in the calendar view and tap it
  await page.getByRole("radiogroup", { name: "Date" }).getByRole("radio").nth(1).click();
  const booked = page.locator('button[data-state="booked"]');
  await expect(booked.first()).toBeAttached();
  await booked.first().scrollIntoViewIfNeeded();
  await booked.first().click({ force: true });
  await page.getByRole("button", { name: "Join waiting queue" }).click();
  await expect(page.getByText(/You.re number \d+ in the queue/)).toBeVisible();

  await page.goto("/bookings");
  await expect(page.getByRole("heading", { name: "Waiting queue" })).toBeVisible();
  await page.getByRole("button", { name: "Simulate no-show (mock)" }).click();
  await expect(page.getByText("Slot free for you")).toBeVisible();
  await page.getByRole("button", { name: "Accept and book" }).click();
  await expect(page).toHaveURL(/\/bookings\/[0-9a-f-]+\?confirmed=1/);
  await expect(page.getByText("You're booked!")).toBeVisible();
  expect(errors).toEqual([]);
});
