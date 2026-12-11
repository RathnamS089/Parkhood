/**
 * The demo app (mock bookings) paying through Razorpay test mode, end to end
 * in-process: driver services → this app's /api/payments/demo routes → an
 * in-memory Razorpay. Only the Checkout window itself is replaced: `fake.pay`
 * returns what its success handler would.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DayAvailability } from "@shared/driver/types";
import { fakeRazorpay, TEST_KEY_ID, TEST_KEY_SECRET } from "@backend/tests/unit/payments/fake-razorpay";

const DRIVEWAY = "6b1f0c2e-8a4d-4c7e-9f00-000000000009"; // instant book, moderate policy
const T0 = Date.parse("2027-01-11T08:05:00+05:30");
const hours = (h: number) => h * 3_600_000;

let fake: ReturnType<typeof fakeRazorpay>;
let svc: typeof import("@/driver/services");
let resetPaymentsInfo: typeof import("@/driver/services/payment").resetPaymentsInfo;
const demoCalls: { path: string; body: Record<string, unknown> }[] = [];

beforeAll(async () => {
  Object.assign(process.env, {
    NEXT_PUBLIC_APP_MODE: "mock",
    RAZORPAY_KEY_ID: TEST_KEY_ID,
    RAZORPAY_KEY_SECRET: TEST_KEY_SECRET,
    RAZORPAY_API_BASE_URL: "https://fake.razorpay.test/v1",
  });
  vi.resetModules();
  fake = fakeRazorpay();
  const routes: Record<string, (req: Request) => Promise<Response>> = {
    "/api/payments/demo/orders": (await import("@backend/routes/api/payments/demo/orders/handler")).POST,
    "/api/payments/demo/verify": (await import("@backend/routes/api/payments/demo/verify/handler")).POST,
    "/api/payments/demo/refunds": (await import("@backend/routes/api/payments/demo/refunds/handler")).POST,
  };
  // Browser calls hit the route handlers; the server's Razorpay calls hit the fake.
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://fake.razorpay.test/")) return fake.fetch(input, init);
    const route = routes[url];
    if (!route) throw new Error(`unexpected fetch ${url}`);
    demoCalls.push({ path: url, body: JSON.parse(String(init?.body)) });
    return route(new Request(`http://localhost${url}`, init));
  });
  svc = await import("@/driver/services");
  ({ resetPaymentsInfo } = await import("@/driver/services/payment"));
});
afterAll(() => vi.unstubAllGlobals());

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  svc.resetMockStore();
  resetPaymentsInfo({ provider: "razorpay", mode: "test", key_id: TEST_KEY_ID, flow: "demo" });
  demoCalls.length = 0;
  await svc.authService.signIn("driver@parkfee.dev", "ParkFee2026");
});

function freeRun(day: DayAvailability, n: number, from = 0) {
  const s = day.slots;
  for (let i = 0; i + n <= s.length; i++) {
    if (Date.parse(s[i].starts_at) < from) continue;
    if (s.slice(i, i + n).every((x) => x.state === "available")) return { starts_at: s[i].starts_at, ends_at: s[i + n - 1].ends_at };
  }
  throw new Error("no free run");
}

async function hold(date: string, key: string) {
  const [vehicle] = await svc.vehicleService.list();
  const win = freeRun(await svc.availabilityService.day(DRIVEWAY, date), 4, T0 + hours(1));
  const terms = (await svc.parkingService.get(DRIVEWAY)).site.terms_version;
  return svc.bookingService.create({ parking_id: DRIVEWAY, vehicle_id: vehicle.id, ...win, terms_version: terms }, key);
}

describe("Razorpay test mode in the demo app", () => {
  it("pays a demo booking through a server-created Razorpay order", async () => {
    const b = await hold("2027-01-14", "rzp-1");
    const order = await svc.paymentService.createOrder(b.id);
    expect(order).toMatchObject({ provider: "razorpay", key_id: TEST_KEY_ID, amount_paise: b.total_paise, test_mode: true, hold_expires_at: b.hold_expires_at });
    expect(order.id).toMatch(/^order_/);
    expect(fake.orders.get(order.id)?.notes).toMatchObject({ source: "parkfee-demo", booking_reference: b.reference.replace(/[^A-Za-z0-9-]/g, "") });

    const { payment, signature } = fake.pay(order.id, "captured", "upi");
    const { result, booking } = await svc.paymentService.confirm(order, { provider: "razorpay", razorpay_payment_id: payment.id, razorpay_order_id: order.id, razorpay_signature: signature });
    expect(result).toMatchObject({ status: "captured", provider: "razorpay", payment_id: payment.id });
    expect(booking).toMatchObject({ status: "confirmed", payment_status: "captured", payment: { provider: "razorpay", payment_id: payment.id, method: "upi", test_mode: true } });
    expect(booking.access).not.toBeNull();
  });

  it("doesn't confirm on a forged signature or a declined card", async () => {
    const b = await hold("2027-01-14", "rzp-2");
    const order = await svc.paymentService.createOrder(b.id);
    const { payment } = fake.pay(order.id);
    await expect(svc.paymentService.confirm(order, { provider: "razorpay", razorpay_payment_id: payment.id, razorpay_signature: "a".repeat(64) }))
      .rejects.toMatchObject({ message: "We couldn't verify this payment." });
    expect((await svc.bookingService.get(b.id)).status).toBe("payment_pending");

    const declined = fake.pay(order.id, "failed");
    const r = await svc.paymentService.confirm(order, { provider: "razorpay", razorpay_payment_id: declined.payment.id, razorpay_signature: declined.signature });
    expect(r.result).toMatchObject({ status: "failed", message: "Your bank declined this payment" });
    expect(r.booking.status).toBe("payment_pending");
  });

  it("refunds the policy amount at Razorpay when the driver cancels", async () => {
    const b = await hold("2027-01-15", "rzp-3"); // days ahead: full refund
    const order = await svc.paymentService.createOrder(b.id);
    const { payment, signature } = fake.pay(order.id);
    await svc.paymentService.confirm(order, { provider: "razorpay", razorpay_payment_id: payment.id, razorpay_signature: signature });
    const c = await svc.bookingService.cancel(b.id, "Plans changed");
    expect(c).toMatchObject({ status: "cancelled", refund_paise: b.total_paise, payment_status: "refunded" });
    expect(fake.refunds.filter((r) => r.payment_id === payment.id)).toEqual([expect.objectContaining({ amount: b.total_paise, status: "processed" })]);
    expect(demoCalls.at(-1)).toEqual({ path: "/api/payments/demo/refunds", body: { payment_id: payment.id, amount_paise: b.total_paise, reason: "cancellation" } });
  });

  it("charges Razorpay only what ParkFee cash doesn't cover, and refunds only that part", async () => {
    const cash = await svc.rewardsService.balance();
    expect(cash).toBeGreaterThan(0);
    const b = await hold("2027-01-15", "rzp-cash");
    const order = await svc.paymentService.createOrder(b.id, "booking", undefined, { useCash: true });
    expect(order.cashback_paise).toBe(cash);
    expect(order.amount_paise).toBe(b.total_paise - cash);
    expect(fake.orders.get(order.id)?.amount).toBe(b.total_paise - cash);
    const { payment, signature } = fake.pay(order.id);
    const { booking } = await svc.paymentService.confirm(order, { provider: "razorpay", razorpay_payment_id: payment.id, razorpay_signature: signature });
    expect(booking.cashback_used_paise).toBe(cash);

    const c = await svc.bookingService.cancel(b.id, "");
    expect(c).toMatchObject({ refund_paise: b.total_paise, cashback_returned_paise: cash });
    expect(fake.refunds.filter((r) => r.payment_id === payment.id)).toEqual([expect.objectContaining({ amount: b.total_paise - cash })]);
    expect(await svc.rewardsService.balance()).toBe(cash);
  });

  it("refunds a payment that lands after the hold expired", async () => {
    const b = await hold("2027-01-16", "rzp-4");
    const order = await svc.paymentService.createOrder(b.id);
    vi.setSystemTime(T0 + 11 * 60_000);
    const { payment, signature } = fake.pay(order.id);
    await expect(svc.paymentService.confirm(order, { provider: "razorpay", razorpay_payment_id: payment.id, razorpay_signature: signature }))
      .rejects.toMatchObject({ code: "conflict" });
    expect(fake.refunds.at(-1)).toMatchObject({ payment_id: payment.id, amount: b.total_paise, notes: { reason: "late_payment" } });
  });

  it("falls back to the labelled mock sheet without keys", async () => {
    resetPaymentsInfo({ provider: "mock", mode: null, key_id: null, flow: null });
    const b = await hold("2027-01-17", "rzp-5");
    const order = await svc.paymentService.createOrder(b.id);
    expect(order).toMatchObject({ provider: "mock", key_id: null });
    expect(demoCalls).toHaveLength(0);
    const { booking } = await svc.paymentService.confirm(order, { provider: "mock", mock_outcome: "success" });
    expect(booking.payment).toMatchObject({ provider: "mock" });
  });
});
