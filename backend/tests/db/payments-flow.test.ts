/**
 * The server payment flow end to end against the real SQL functions (local
 * Postgres) and an in-memory Razorpay: order → Checkout → verify / webhook →
 * confirmed booking; late payments and cancellations → refunds at Razorpay.
 * The webhook test drives the actual route handler.
 */
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { applyCapture, cancelBooking, createBookingOrder, handleWebhookEvent, retryUnsentRefunds, verifyCheckout, type PaymentsDb } from "@backend/lib/payments/flow";
import { razorpayClient } from "@backend/lib/payments/razorpay";
import { toDriverBooking, type DriverBookingRow } from "@backend/lib/payments/booking-dto";
import { createUser, insertBooking, makeHostWithListing, pool } from "./helpers";
import { fakeRazorpay, TEST_KEY_ID, TEST_KEY_SECRET } from "../unit/payments/fake-razorpay";

/** PaymentsDb over pg, calling the functions with named arguments like supabase.rpc does. */
const SETOF = new Set(["refunds_unsent"]);
const pgDb: PaymentsDb = {
  async call<T>(fn: string, args: Record<string, unknown>) {
    const names = Object.keys(args);
    const params = names.map((n, i) => `${n} => $${i + 1}`).join(", ");
    const values = names.map((n) => (args[n] !== null && typeof args[n] === "object" ? JSON.stringify(args[n]) : args[n]));
    if (SETOF.has(fn)) return (await pool.query(`select * from public.${fn}(${params})`, values)).rows as T;
    return (await pool.query(`select public.${fn}(${params}) as r`, values)).rows[0].r as T;
  },
};

vi.mock("@backend/lib/payments/route-helpers", async (orig) => ({ ...(await orig<typeof import("@backend/lib/payments/route-helpers")>()), adminDb: () => pgDb }));

let n = 0;
const email = () => `flow${Date.now()}_${n++}@example.test`;
const H = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

async function booking(hoursAhead = 48) {
  const host = await makeHostWithListing(email());
  const driverId = await createUser(email(), "Driver Person");
  const start = Date.now() + hoursAhead * H;
  const bookingId = await insertBooking(pool, { ...host, spaceId: host.spaceA, driverId, start: iso(start), end: iso(start + 2 * H) });
  return { ...host, driverId, bookingId };
}

const status = async (id: string) => (await pool.query("select status from public.bookings where id = $1", [id])).rows[0].status as string;

function setup() {
  const fake = fakeRazorpay();
  const rzp = razorpayClient({ keyId: TEST_KEY_ID, keySecret: TEST_KEY_SECRET, baseUrl: "https://fake.razorpay.test/v1", fetch: fake.fetch });
  return { fake, rzp, deps: { db: pgDb, rzp } };
}

afterAll(() => pool.end());

describe("checkout → verify", () => {
  it("confirms the booking once Razorpay says the money is captured", async () => {
    const { fake, rzp, deps } = setup();
    const b = await booking();
    const order = await createBookingOrder(deps, { driverId: b.driverId, bookingId: b.bookingId, purpose: "booking" });
    expect(order).toMatchObject({ provider: "razorpay", key_id: TEST_KEY_ID, amount_paise: 10000, test_mode: true });
    expect(fake.orders.get(order.id)?.notes).toMatchObject({ booking_id: b.bookingId, purpose: "booking" });
    // A second tap reuses the open order.
    expect((await createBookingOrder(deps, { driverId: b.driverId, bookingId: b.bookingId, purpose: "booking" })).id).toBe(order.id);
    expect(fake.orders.size).toBe(1);

    const { payment, signature } = fake.pay(order.id, "authorized");
    const v = await verifyCheckout({ ...deps, keySecret: TEST_KEY_SECRET }, { driverId: b.driverId, orderId: order.id, paymentId: payment.id, signature, echoedOrderId: order.id });
    expect(v.result).toMatchObject({ status: "captured", payment_id: payment.id });
    expect(fake.payments.get(payment.id)?.status).toBe("captured"); // we captured it
    expect(await status(b.bookingId)).toBe("confirmed");

    // The webhook arriving afterwards changes nothing.
    expect(await handleWebhookEvent(deps, { event: "payment.captured", payload: { payment: { entity: fake.payments.get(payment.id)! } } })).toBe("already");

    const row = (await pool.query("select public.driver_booking_json($1, $2) as j", [b.bookingId, b.driverId])).rows[0].j as DriverBookingRow;
    const dto = toDriverBooking(row, { supabaseUrl: "https://x.supabase.co", razorpayKeyId: rzp.keyId });
    expect(dto).toMatchObject({ status: "confirmed", payment_status: "captured", payment: { provider: "razorpay", payment_id: payment.id, method: "upi", test_mode: true } });
    expect(dto.access?.address).toContain("JP Nagar");
  });

  it("rejects a forged signature, another driver's order, and a payment from another order", async () => {
    const { fake, deps } = setup();
    const b = await booking();
    const order = await createBookingOrder(deps, { driverId: b.driverId, bookingId: b.bookingId, purpose: "booking" });
    const { payment, signature } = fake.pay(order.id);
    const v = (input: Partial<Parameters<typeof verifyCheckout>[1]>) =>
      verifyCheckout({ ...deps, keySecret: TEST_KEY_SECRET }, { driverId: b.driverId, orderId: order.id, paymentId: payment.id, signature, ...input });
    await expect(v({ signature: "f".repeat(64) })).rejects.toMatchObject({ code: "bad_signature" });
    await expect(v({ driverId: await createUser(email()) })).rejects.toMatchObject({ status: 404 });
    await expect(v({ echoedOrderId: "order_SOMEOTHER0001" })).rejects.toMatchObject({ code: "order_mismatch" });
    expect(await status(b.bookingId)).toBe("payment_pending");
  });

  it("records a failed attempt and keeps the hold", async () => {
    const { fake, deps } = setup();
    const b = await booking();
    const order = await createBookingOrder(deps, { driverId: b.driverId, bookingId: b.bookingId, purpose: "booking" });
    const { payment, signature } = fake.pay(order.id, "failed");
    const v = await verifyCheckout({ ...deps, keySecret: TEST_KEY_SECRET }, { driverId: b.driverId, orderId: order.id, paymentId: payment.id, signature });
    expect(v.result).toMatchObject({ status: "failed", message: "Your bank declined this payment" });
    expect(await status(b.bookingId)).toBe("payment_pending");
  });

  it("refunds in full at Razorpay when the money arrives after the hold expired", async () => {
    const { fake, deps } = setup();
    const b = await booking();
    const order = await createBookingOrder(deps, { driverId: b.driverId, bookingId: b.bookingId, purpose: "booking" });
    await pool.query("update public.bookings set status = 'expired' where id = $1", [b.bookingId]);
    const { payment, signature } = fake.pay(order.id);
    const v = await verifyCheckout({ ...deps, keySecret: TEST_KEY_SECRET }, { driverId: b.driverId, orderId: order.id, paymentId: payment.id, signature });
    expect(v.result.status).toBe("failed");
    expect(fake.refunds).toHaveLength(1);
    expect(fake.refunds[0]).toMatchObject({ payment_id: payment.id, amount: 10000 });
    const r = (await pool.query("select id, status, provider_refund_id from public.refunds where booking_id = $1", [b.bookingId])).rows[0];
    expect(fake.refunds[0].receipt).toBe(r.id.replace(/-/g, ""));
    expect(r).toMatchObject({ status: "processed", provider_refund_id: fake.refunds[0].id });
  });

  it("refunds a second payment on an already-paid order", async () => {
    const { fake, deps } = setup();
    const b = await booking();
    const order = await createBookingOrder(deps, { driverId: b.driverId, bookingId: b.bookingId, purpose: "booking" });
    const first = fake.pay(order.id);
    await applyCapture(deps, first.payment);
    const second = fake.pay(order.id);
    expect((await applyCapture(deps, second.payment)).outcome).toBe("duplicate");
    expect(fake.refunds.map((r) => r.payment_id)).toEqual([second.payment.id]);
    // Replaying it doesn't refund twice.
    await applyCapture(deps, second.payment);
    expect(fake.refunds).toHaveLength(1);
  });
});

describe("cancellation", () => {
  it("sends the policy refund to Razorpay", async () => {
    const { fake, deps } = setup();
    const b = await booking(3); // moderate policy, 3 h before: 50% of the parking fee
    const order = await createBookingOrder(deps, { driverId: b.driverId, bookingId: b.bookingId, purpose: "booking" });
    await applyCapture(deps, fake.pay(order.id).payment);
    const r = await cancelBooking(deps, { driverId: b.driverId, bookingId: b.bookingId, reason: "Plans changed" });
    expect(r).toEqual({ refund_paise: 5000, refund_sent: true });
    expect(fake.refunds[0].amount).toBe(5000);
    expect(await status(b.bookingId)).toBe("cancelled");
    await expect(cancelBooking(deps, { driverId: b.driverId, bookingId: b.bookingId, reason: "" })).rejects.toMatchObject({ status: 409 });
  });

  it("keeps a refund that couldn't reach Razorpay and sends it on the retry pass", async () => {
    const { fake, rzp, deps } = setup();
    const b = await booking();
    const order = await createBookingOrder(deps, { driverId: b.driverId, bookingId: b.bookingId, purpose: "booking" });
    await applyCapture(deps, fake.pay(order.id).payment);
    const down = razorpayClient({ keyId: TEST_KEY_ID, keySecret: TEST_KEY_SECRET, fetch: () => Promise.reject(new TypeError("offline")) });
    const r = await cancelBooking({ db: pgDb, rzp: down }, { driverId: b.driverId, bookingId: b.bookingId, reason: "" });
    expect(r).toEqual({ refund_paise: 10000, refund_sent: false });
    await pool.query("update public.refunds set created_at = now() - interval '5 minutes' where booking_id = $1", [b.bookingId]);
    const retry = await retryUnsentRefunds({ db: pgDb, rzp });
    expect(retry.sent).toBeGreaterThanOrEqual(1);
    expect(fake.refunds.find((x) => x.amount === 10000)).toBeTruthy();
    const row = (await pool.query("select status from public.refunds where booking_id = $1", [b.bookingId])).rows[0];
    expect(row.status).toBe("processed");
  });
});

describe("webhook route", () => {
  const SECRET = "whsec_flow_test";
  let POST: (req: Request) => Promise<Response>;
  let fake: ReturnType<typeof fakeRazorpay>;

  beforeAll(async () => {
    Object.assign(process.env, {
      NEXT_PUBLIC_APP_MODE: "shared",
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-for-tests-0123456789",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-key-for-tests-0123456789",
      RAZORPAY_KEY_ID: TEST_KEY_ID,
      RAZORPAY_KEY_SECRET: TEST_KEY_SECRET,
      RAZORPAY_WEBHOOK_SECRET: SECRET,
      RAZORPAY_API_BASE_URL: "https://fake.razorpay.test/v1",
    });
    fake = fakeRazorpay();
    vi.stubGlobal("fetch", fake.fetch);
    vi.resetModules();
    ({ POST } = await import("@backend/routes/api/webhooks/razorpay/handler"));
  });

  const deliver = (body: string, eventId: string, signature = createHmac("sha256", SECRET).update(body).digest("hex")) =>
    POST(new Request("http://localhost/api/webhooks/razorpay", { method: "POST", body, headers: { "x-razorpay-signature": signature, "x-razorpay-event-id": eventId } }));

  it("confirms a booking from payment.captured, once, and rejects bad signatures", async () => {
    const b = await booking();
    const rzp = razorpayClient({ keyId: TEST_KEY_ID, keySecret: TEST_KEY_SECRET, baseUrl: "https://fake.razorpay.test/v1", fetch: fake.fetch });
    const order = await createBookingOrder({ db: pgDb, rzp }, { driverId: b.driverId, bookingId: b.bookingId, purpose: "booking" });
    const { payment } = fake.pay(order.id);
    const body = JSON.stringify({ entity: "event", event: "payment.captured", contains: ["payment"], payload: { payment: { entity: payment } } });

    expect((await deliver(body, `evt_${b.bookingId}`, "0".repeat(64))).status).toBe(401);
    expect(await status(b.bookingId)).toBe("payment_pending");

    const res = await deliver(body, `evt_${b.bookingId}`);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ status: "processed", outcome: "confirmed" });
    expect(await status(b.bookingId)).toBe("confirmed");

    const again = await deliver(body, `evt_${b.bookingId}`);
    expect((await again.json()).data).toEqual({ status: "duplicate" });
  });

  it("marks refunds processed from refund.processed", async () => {
    const b = await booking();
    const rzp = razorpayClient({ keyId: TEST_KEY_ID, keySecret: TEST_KEY_SECRET, baseUrl: "https://fake.razorpay.test/v1", fetch: fake.fetch });
    const order = await createBookingOrder({ db: pgDb, rzp }, { driverId: b.driverId, bookingId: b.bookingId, purpose: "booking" });
    await applyCapture({ db: pgDb, rzp }, fake.pay(order.id).payment);
    const down = razorpayClient({ keyId: TEST_KEY_ID, keySecret: TEST_KEY_SECRET, fetch: () => Promise.reject(new TypeError("offline")) });
    await cancelBooking({ db: pgDb, rzp: down }, { driverId: b.driverId, bookingId: b.bookingId, reason: "" });
    const refundId = (await pool.query("select id from public.refunds where booking_id = $1", [b.bookingId])).rows[0].id as string;
    // Razorpay knows the refund by our receipt (e.g. created by a retry whose response was lost).
    const rfnd = `rfnd_WH${Date.now().toString(36).toUpperCase()}`;
    const body = JSON.stringify({ event: "refund.processed", payload: { refund: { entity: { id: rfnd, status: "processed", receipt: refundId.replace(/-/g, "") } } } });
    const res = await deliver(body, `evt_rf_${refundId}`);
    expect((await res.json()).data).toEqual({ status: "processed", outcome: "updated" });
    const row = (await pool.query("select status, provider_refund_id from public.refunds where id = $1", [refundId])).rows[0];
    expect(row).toEqual({ status: "processed", provider_refund_id: rfnd });
  });
});
