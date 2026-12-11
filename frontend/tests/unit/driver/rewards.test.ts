/**
 * ParkFee cash: scratch cards from paid bookings, unlocking at check-out,
 * spending at checkout, cancellations and expiry (mock adapters, pinned clock).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cashApplicable, cashbackFor, REWARDS, splitRefund } from "@/driver/lib/rewards";
import { authService, availabilityService, bookingService, notificationService, parkingService, paymentService, resetMockStore, rewardsService, vehicleService } from "@/driver/services";
import type { Booking, DayAvailability } from "@shared/driver/types";

const DRIVEWAY = "6b1f0c2e-8a4d-4c7e-9f00-000000000009"; // self check-in, instant book
const T0 = Date.parse("2027-01-11T08:05:00+05:30");
const at = (ms: number) => vi.setSystemTime(ms);
const hours = (h: number) => h * 3_600_000;

function freeRun(day: DayAvailability, n: number, from = 0) {
  const s = day.slots;
  for (let i = 0; i + n <= s.length; i++) {
    if (Date.parse(s[i].starts_at) < from) continue;
    if (s.slice(i, i + n).every((x) => x.state === "available")) return { starts_at: s[i].starts_at, ends_at: s[i + n - 1].ends_at };
  }
  throw new Error("no free run");
}

async function book(date: string, key: string, from = 0) {
  const [vehicle] = await vehicleService.list();
  const win = freeRun(await availabilityService.day(DRIVEWAY, date), 4, from);
  const terms = (await parkingService.get(DRIVEWAY)).site.terms_version;
  return bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: terms }, key);
}

async function pay(b: Booking, useCash = false, outcome: "success" | "failure" = "success") {
  const order = await paymentService.createOrder(b.id, "booking", undefined, { useCash });
  const r = await paymentService.confirm(order, { provider: "mock", mock_outcome: outcome });
  return { order, ...r };
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at(T0);
  resetMockStore();
  await authService.signIn("driver@parkfee.dev", "ParkFee2026");
});
afterEach(() => vi.useRealTimers());

describe("cashback rules", () => {
  it("gives 3–10 % of the parking charge in whole rupees, ₹2 to ₹50, the same every time", () => {
    for (let i = 0; i < 200; i++) {
      const fee = 2_000 + i * 731;
      const c = cashbackFor(`b-${i}`, fee);
      expect(c % 100).toBe(0);
      expect(c).toBeGreaterThanOrEqual(REWARDS.minPaise);
      expect(c).toBeLessThanOrEqual(REWARDS.maxPaise);
      if (c > REWARDS.minPaise && c < REWARDS.maxPaise) expect(c).toBeLessThanOrEqual(fee * 0.1);
      expect(cashbackFor(`b-${i}`, fee)).toBe(c);
    }
    expect(cashbackFor("x", 0)).toBe(0);
  });
  it("always leaves at least ₹1 to pay", () => {
    expect(cashApplicable(5_000, 10_062)).toBe(5_000);
    expect(cashApplicable(50_000, 10_062)).toBe(9_962);
    expect(cashApplicable(0, 10_062)).toBe(0);
    expect(cashApplicable(500, 80)).toBe(0);
  });
  it("splits a refund between ParkFee cash and the card in proportion", () => {
    expect(splitRefund(10_000, 10_000, 2_500)).toEqual({ to_payment: 7_500, to_cash: 2_500 });
    expect(splitRefund(4_000, 10_000, 2_500)).toEqual({ to_payment: 3_000, to_cash: 1_000 });
    expect(splitRefund(4_000, 10_000, 0)).toEqual({ to_payment: 4_000, to_cash: 0 });
    expect(splitRefund(0, 10_000, 2_500)).toEqual({ to_payment: 0, to_cash: 0 });
  });
});

describe("ParkFee cash (mock)", () => {
  it("starts with the demo cashback and a welcome card to scratch", async () => {
    const r = await rewardsService.summary();
    const demo = r.cards.find((c) => c.booking_reference === "PF-DEMO11")!;
    expect(demo.scratched).toBe(true);
    expect(r.balance_paise).toBe(demo.amount_paise);
    expect(r.unscratched).toBe(1);
    const welcome = r.cards.find((c) => c.kind === "welcome")!;
    expect(welcome.amount_paise).toBeNull(); // hidden until scratched
    const opened = await rewardsService.scratch(welcome.id);
    expect(opened.amount_paise).toBe(REWARDS.welcomePaise);
    expect(await rewardsService.balance()).toBe(demo.amount_paise! + REWARDS.welcomePaise);
    expect((await rewardsService.summary()).unscratched).toBe(0);
  });

  it("earns a card on payment that unlocks at check-out and expires 6 months later", async () => {
    const before = await rewardsService.balance();
    const b = await book("2027-01-11", "earn", T0 + hours(1));
    expect(await rewardsService.cardForBooking(b.id)).toBeNull();
    await pay(b);
    const card = (await rewardsService.cardForBooking(b.id))!;
    expect(card).toMatchObject({ scratched: false, amount_paise: null, status: "pending" });
    expect((await notificationService.list()).some((n) => n.title === "You won a scratch card")).toBe(true);

    const opened = await rewardsService.scratch(card.id);
    expect(opened.amount_paise).toBe(cashbackFor(b.id, b.parking_fee_paise));
    let r = await rewardsService.summary();
    expect(r.pending_paise).toBe(opened.amount_paise);
    expect(r.balance_paise).toBe(before); // not usable until parked

    at(Date.parse(b.starts_at) - 10 * 60_000);
    await bookingService.checkIn(b.id, { method: "self" });
    at(Date.parse(b.ends_at) - 5 * 60_000);
    await bookingService.checkOut(b.id);
    r = await rewardsService.summary();
    expect(r.pending_paise).toBe(0);
    expect(r.balance_paise).toBe(before + opened.amount_paise!);
    expect((await rewardsService.cardForBooking(b.id))!.status).toBe("available");

    at(Date.now() + (REWARDS.expiryDays + 1) * 86_400_000);
    r = await rewardsService.summary();
    expect(r.balance_paise).toBe(0);
    expect(r.expired_paise).toBeGreaterThanOrEqual(opened.amount_paise!);
    expect((await rewardsService.cardForBooking(b.id))!.status).toBe("expired");
  });

  it("takes ParkFee cash off the payment and records it on the booking", async () => {
    const balance = await rewardsService.balance();
    expect(balance).toBeGreaterThan(0);
    const b = await book("2027-01-12", "spend");
    const { order, booking, result } = await pay(b, true);
    expect(result.status).toBe("captured");
    expect(order.cashback_paise).toBe(cashApplicable(balance, b.total_paise));
    expect(order.amount_paise).toBe(b.total_paise - order.cashback_paise!);
    expect(booking.cashback_used_paise).toBe(order.cashback_paise);
    expect(booking.total_paise).toBe(b.total_paise);
    const r = await rewardsService.summary();
    expect(r.balance_paise).toBe(balance - order.cashback_paise!);
    expect(r.activity[0]).toMatchObject({ kind: "used", amount_paise: -order.cashback_paise! });
  });

  it("gives held cash back when the payment fails or the hold runs out", async () => {
    const balance = await rewardsService.balance();
    const b = await book("2027-01-13", "release");
    const failed = await pay(b, true, "failure");
    expect(failed.result.status).toBe("failed");
    expect(await rewardsService.balance()).toBe(balance);

    const order = await paymentService.createOrder(b.id, "booking", undefined, { useCash: true });
    expect(order.cashback_paise).toBeGreaterThan(0);
    expect(await rewardsService.balance()).toBe(balance - order.cashback_paise!);
    // Asking again doesn't hold twice.
    await paymentService.createOrder(b.id, "booking", undefined, { useCash: true });
    expect(await rewardsService.balance()).toBe(balance - order.cashback_paise!);
    at(T0 + 11 * 60_000);
    expect(await rewardsService.balance()).toBe(balance);
  });

  it("on cancel: the card is lost and the cash share of the refund comes back as ParkFee cash", async () => {
    const balance = await rewardsService.balance();
    const b = await book("2027-01-14", "cancel");
    const { order } = await pay(b, true);
    const cash = order.cashback_paise!;
    const card = (await rewardsService.cardForBooking(b.id))!;
    await rewardsService.scratch(card.id);

    const c = await bookingService.cancel(b.id, "Plans changed");
    expect(c.refund_paise).toBe(b.total_paise); // full refund, well before arrival
    expect(c.cashback_returned_paise).toBe(cash);
    expect((await rewardsService.cardForBooking(b.id))!.status).toBe("void");
    const r = await rewardsService.summary();
    expect(r.balance_paise).toBe(balance); // spent, then returned
    expect(r.pending_paise).toBe(0);
    expect(r.used_paise).toBe(0);
    expect(r.activity.some((a) => a.kind === "returned" && a.amount_paise === cash)).toBe(true);
    await expect(rewardsService.scratch(card.id)).resolves.toMatchObject({ status: "void" });
  });

  it("won't open a card whose booking was cancelled before it was scratched", async () => {
    const b = await book("2027-01-15", "void");
    await pay(b);
    const card = (await rewardsService.cardForBooking(b.id))!;
    await bookingService.cancel(b.id, "");
    await expect(rewardsService.scratch(card.id)).rejects.toMatchObject({ code: "conflict" });
  });
});
