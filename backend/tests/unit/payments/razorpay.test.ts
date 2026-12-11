import { describe, expect, it } from "vitest";
import { createDemoOrder, DEMO_MAX_PAISE, refundDemoPayment, verifyDemoPayment } from "@backend/lib/payments/demo";
import { ensureCaptured, keyMode, razorpayClient, RazorpayError, verifyPaymentSignature, verifyWebhookSignature } from "@backend/lib/payments/razorpay";
import { resolvePaymentsConfig } from "@backend/lib/payments/settings";
import { appStatus } from "@backend/lib/payments/booking-dto";
import { fakeRazorpay, TEST_KEY_ID, TEST_KEY_SECRET } from "./fake-razorpay";

const client = (fake: ReturnType<typeof fakeRazorpay>) =>
  razorpayClient({ keyId: TEST_KEY_ID, keySecret: TEST_KEY_SECRET, baseUrl: "https://fake.razorpay.test/v1", fetch: fake.fetch });

describe("signatures", () => {
  // Expected values from: echo -n "order_TEST1234567890|pay_TEST0987654321" | openssl dgst -sha256 -hmac test_secret_abc
  it("checks Checkout's signature over order_id|payment_id", () => {
    const sig = "d67ebefc81d72d8dc7c4c30626c6cb59ac193601c243ca1e3944d924b1c40e13";
    expect(verifyPaymentSignature({ orderId: "order_TEST1234567890", paymentId: "pay_TEST0987654321", signature: sig, keySecret: "test_secret_abc" })).toBe(true);
    expect(verifyPaymentSignature({ orderId: "order_TEST1234567891", paymentId: "pay_TEST0987654321", signature: sig, keySecret: "test_secret_abc" })).toBe(false);
    expect(verifyPaymentSignature({ orderId: "order_TEST1234567890", paymentId: "pay_TEST0987654321", signature: sig, keySecret: "other" })).toBe(false);
    expect(verifyPaymentSignature({ orderId: "order_TEST1234567890", paymentId: "pay_TEST0987654321", signature: "", keySecret: "test_secret_abc" })).toBe(false);
    expect(verifyPaymentSignature({ orderId: "order_TEST1234567890", paymentId: "pay_TEST0987654321", signature: sig.slice(0, 10), keySecret: "test_secret_abc" })).toBe(false);
  });

  it("checks the webhook signature over the raw body, byte for byte", () => {
    const body = '{"event":"payment.captured","payload":{}}';
    const sig = "09873f612c535c8d3b2de754fd0befb1c0efac0ffcbea2c60de522e3d4ba045c";
    expect(verifyWebhookSignature(body, sig, "whsec_test")).toBe(true);
    expect(verifyWebhookSignature(Buffer.from(body), sig, "whsec_test")).toBe(true);
    expect(verifyWebhookSignature(JSON.stringify(JSON.parse(body), null, 1), sig, "whsec_test")).toBe(false);
    expect(verifyWebhookSignature(body, null, "whsec_test")).toBe(false);
    expect(verifyWebhookSignature(body, sig, "")).toBe(false);
  });
});

describe("configuration", () => {
  it("tells test keys from live keys", () => {
    expect(keyMode("rzp_test_AbC123xyz")).toBe("test");
    expect(keyMode("rzp_live_AbC123xyz")).toBe("live");
    expect(keyMode("rzp_AbC123")).toBeNull();
    expect(keyMode(undefined)).toBeNull();
  });

  it("keeps the mock provider without keys and refuses live keys in the demo app", () => {
    expect(resolvePaymentsConfig({}, "mock")).toMatchObject({ provider: "mock", flow: null, problem: null });
    expect(resolvePaymentsConfig({ RAZORPAY_KEY_ID: TEST_KEY_ID }, "mock")).toMatchObject({ provider: "mock", problem: expect.stringMatching(/both/) });
    expect(resolvePaymentsConfig({ RAZORPAY_KEY_ID: TEST_KEY_ID, RAZORPAY_KEY_SECRET: "s" }, "mock")).toMatchObject({ provider: "razorpay", mode: "test", flow: "demo", keyId: TEST_KEY_ID });
    expect(resolvePaymentsConfig({ RAZORPAY_KEY_ID: "rzp_live_AbC123xyz", RAZORPAY_KEY_SECRET: "s" }, "mock")).toMatchObject({ provider: "mock", problem: expect.stringMatching(/real money/) });
    expect(resolvePaymentsConfig({ RAZORPAY_KEY_ID: "rzp_live_AbC123xyz", RAZORPAY_KEY_SECRET: "s", RAZORPAY_WEBHOOK_SECRET: "w" }, "shared")).toMatchObject({ provider: "razorpay", mode: "live", flow: "backend", webhookConfigured: true });
  });

  it("maps database booking states to the app's states", () => {
    expect(appStatus("checked_in")).toBe("active");
    expect(appStatus("overstayed")).toBe("active");
    expect(appStatus("refunded")).toBe("cancelled");
    expect(appStatus("confirmed")).toBe("confirmed");
  });
});

describe("REST client", () => {
  it("creates orders in INR with Basic auth and a receipt of at most 40 characters", async () => {
    const fake = fakeRazorpay();
    const o = await client(fake).createOrder({ amount: 12345, receipt: "x".repeat(60), notes: { booking_id: "b1" } });
    expect(o).toMatchObject({ amount: 12345, currency: "INR", status: "created" });
    expect(fake.calls[0].body).toEqual({ amount: 12345, currency: "INR", receipt: "x".repeat(40), notes: { booking_id: "b1" } });
  });

  it("refuses bad amounts and ids before calling Razorpay", async () => {
    const fake = fakeRazorpay();
    const rzp = client(fake);
    expect(() => rzp.createOrder({ amount: 99, receipt: "r" })).toThrow(RazorpayError);
    expect(() => rzp.createOrder({ amount: 100.5, receipt: "r" })).toThrow(RazorpayError);
    expect(() => rzp.fetchPayment("pay_../../orders")).toThrow(/Bad payment id/);
    expect(() => rzp.createRefund("order_ABC1234567", { amount: 100, receipt: "r" })).toThrow(/Bad payment id/);
    expect(fake.calls).toHaveLength(0);
  });

  it("turns Razorpay's error body into a RazorpayError", async () => {
    const fake = fakeRazorpay();
    const wrong = razorpayClient({ keyId: TEST_KEY_ID, keySecret: "wrong", baseUrl: "https://fake.razorpay.test/v1", fetch: fake.fetch });
    await expect(wrong.createOrder({ amount: 1000, receipt: "r" })).rejects.toMatchObject({ name: "RazorpayError", status: 401, message: "The api key provided is invalid" });
    const offline = razorpayClient({ keyId: TEST_KEY_ID, keySecret: "x", fetch: () => Promise.reject(new TypeError("fetch failed")) });
    await expect(offline.fetchOrder("order_ABC1234567")).rejects.toMatchObject({ code: "NETWORK_ERROR" });
  });

  it("captures an authorized payment, and copes when it was captured meanwhile", async () => {
    const fake = fakeRazorpay();
    const rzp = client(fake);
    const o = await rzp.createOrder({ amount: 5000, receipt: "r" });
    const { payment } = fake.pay(o.id, "authorized");
    expect((await ensureCaptured(rzp, payment)).status).toBe("captured");
    const again = await ensureCaptured(rzp, { ...payment, status: "authorized" });
    expect(again.status).toBe("captured");
    expect(fake.calls.filter((c) => c.path.endsWith("/capture"))).toHaveLength(2);
  });
});

describe("demo app payments (test keys, bookings in the browser)", () => {
  it("creates a marked test order within the amount cap", async () => {
    const fake = fakeRazorpay();
    const o = await createDemoOrder(client(fake), { amountPaise: 23100, purpose: "booking", reference: "PF-AB12 <x>" });
    expect(fake.orders.get(o.order_id)?.notes).toMatchObject({ source: "parkfee-demo", purpose: "booking", booking_reference: "PF-AB12x" });
    await expect(createDemoOrder(client(fake), { amountPaise: DEMO_MAX_PAISE + 1, purpose: "booking", reference: "r" })).rejects.toMatchObject({ code: "invalid_amount" });
    await expect(createDemoOrder(client(fake), { amountPaise: 50, purpose: "booking", reference: "r" })).rejects.toMatchObject({ code: "invalid_amount" });
  });

  it("verifies the signature and Razorpay's own record before calling it paid", async () => {
    const fake = fakeRazorpay();
    const rzp = client(fake);
    const { order_id } = await createDemoOrder(rzp, { amountPaise: 23100, purpose: "booking", reference: "PF1" });
    const { payment, signature } = fake.pay(order_id, "authorized", "card");
    await expect(verifyDemoPayment(rzp, TEST_KEY_SECRET, { orderId: order_id, paymentId: payment.id, signature: "0".repeat(64) })).rejects.toMatchObject({ code: "bad_signature" });
    const ok = await verifyDemoPayment(rzp, TEST_KEY_SECRET, { orderId: order_id, paymentId: payment.id, signature });
    expect(ok).toMatchObject({ status: "captured", payment_id: payment.id, amount_paise: 23100, method: "card" });

    const failed = fake.pay(order_id, "failed");
    expect(await verifyDemoPayment(rzp, TEST_KEY_SECRET, { orderId: order_id, paymentId: failed.payment.id, signature: failed.signature }))
      .toMatchObject({ status: "failed", message: "Your bank declined this payment" });
  });

  it("won't verify or refund payments for orders it didn't create", async () => {
    const fake = fakeRazorpay();
    const rzp = client(fake);
    const other = await rzp.createOrder({ amount: 5000, receipt: "not-demo" });
    const { payment, signature } = fake.pay(other.id);
    await expect(verifyDemoPayment(rzp, TEST_KEY_SECRET, { orderId: other.id, paymentId: payment.id, signature })).rejects.toMatchObject({ code: "order_mismatch" });
    await expect(refundDemoPayment(rzp, { paymentId: payment.id, amountPaise: 5000, reason: "cancellation" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("refunds at most what is left, once per reason", async () => {
    const fake = fakeRazorpay();
    const rzp = client(fake);
    const { order_id } = await createDemoOrder(rzp, { amountPaise: 23100, purpose: "booking", reference: "PF2" });
    const { payment } = fake.pay(order_id);
    const r = await refundDemoPayment(rzp, { paymentId: payment.id, amountPaise: 999_999, reason: "cancellation" });
    expect(r).toMatchObject({ amount_paise: 23100, status: "processed" });
    await expect(refundDemoPayment(rzp, { paymentId: payment.id, amountPaise: 100, reason: "cancellation" })).rejects.toMatchObject({ code: "nothing_to_refund" });
  });
});
