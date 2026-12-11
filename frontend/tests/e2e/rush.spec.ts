import { expect, test, type Browser, type Page } from "@playwright/test";
import { baseSlotState, findListing } from "@shared/mock/slots";
import { resetRush, signInDemo, watchErrors } from "./helpers";

/**
 * Rush hour on one popular space, with three drivers in three browsers:
 * the line lets in two at a time, a hold shows as "On hold" to everyone else
 * at once, the third driver waits in line and is let in when the first pays.
 */
const SPACE = "6b1f0c2e-8a4d-4c7e-9f00-000000000001"; // instant book
const TERMS = "01-2026-12-01";

/**
 * The first day from tomorrow (IST) where 6–7 PM is open and not taken by the
 * demo's invented bookings, which change from day to day. A fixed "tomorrow"
 * failed whenever those filled that hour.
 */
function freeEveningIST() {
  const listing = findListing(SPACE)!;
  for (let days = 1; days <= 14; days++) {
    const date = new Date(Date.now() + 5.5 * 3600_000 + days * 24 * 3600_000).toISOString().slice(0, 10);
    const slots = ["18:00", "18:30"].map((hm) => new Date(`${date}T${hm}:00+05:30`).getTime());
    if (slots.every((t) => baseSlotState(listing, t) === "free")) return date;
  }
  throw new Error("no free 6–7 PM in the next two weeks");
}

function url(date: string) {
  const at = (hm: string) => new Date(`${date}T${hm}:00+05:30`).toISOString();
  return `/parking/${SPACE}/availability?start=${encodeURIComponent(at("18:00"))}&end=${encodeURIComponent(at("19:00"))}&terms=${TERMS}`;
}

async function driver(browser: Browser, date: string, viewport: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  await signInDemo(page);
  await page.goto(url(date));
  return page;
}

const held = (p: Page) => p.locator('button[data-state="held"]');
const booked = (p: Page) => p.locator('button[data-state="booked"]');

test.beforeEach(async ({ request }) => {
  await resetRush(request);
});

test("rush hour: the line, a live hold and no double booking", async ({ browser, request, page }) => {
  const date = freeEveningIST();
  const viewport = page.viewportSize() ?? { width: 1366, height: 900 };
  const r = await request.post("/api/rush/testing", { data: { action: "configure", config: { parking_id: SPACE, date, capacity: 2, admit_seconds: 120, hold_seconds: 120 } } });
  expect(r.ok()).toBeTruthy();

  // Two drivers get in straight away and see whose turn it is.
  const errors = watchErrors(page);
  await signInDemo(page);
  await page.goto(url(date));
  const a = page;
  await expect(a.getByTestId("turn-bar")).toBeVisible();
  const b = await driver(browser, date, viewport);
  await expect(b.getByTestId("turn-bar")).toBeVisible();
  const before = await booked(b).count();

  // A holds 6–7 PM: checkout shows the countdown, and B sees the time go on hold live.
  await expect(a.locator('button[data-state="selected"]').first()).toBeVisible();
  await a.getByRole("button", { name: "Continue" }).click();
  await expect(a).toHaveURL(/\/checkout\?booking=/);
  await expect(a.getByTestId("hold-timer")).toBeVisible();
  await expect(a.getByTestId("hold-timer")).toContainText(/Held for you/);
  await expect.poll(() => held(b).count()).toBeGreaterThan(0);
  await expect(b.getByText(/just put on hold by another driver/)).toBeVisible();

  // B tries the held time anyway: refused before it ever reaches payment.
  await held(b).first().click();
  await expect(b.getByText(/Someone is paying for that time right now/)).toBeVisible();

  // A third driver arrives while two are choosing, so they wait in line.
  const c = await driver(browser, date, viewport);
  await expect(c.getByTestId("waiting-room")).toBeVisible();
  await expect(c.getByText("You're next")).toBeVisible();

  // A pays. The third driver is let in, and B sees the time as booked.
  await a.getByRole("button", { name: /Proceed to Payment/ }).click();
  await a.getByRole("button", { name: "Simulate successful payment" }).click();
  await expect(a).toHaveURL(/\/bookings\/[0-9a-f-]+\?confirmed=1/);
  await expect(c.getByTestId("turn-bar")).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => held(b).count()).toBe(0);
  await expect.poll(() => booked(b).count()).toBeGreaterThan(before);

  // The server audit agrees: one paid booking and no overlaps.
  const audit = await request.post("/api/rush/testing", { data: { action: "audit", config: { parking_id: SPACE, date } } });
  const { data } = await audit.json();
  expect(data.stats.double_bookings).toBe(0);
  expect(data.bookings).toHaveLength(1);
  expect(errors).toEqual([]);
});
