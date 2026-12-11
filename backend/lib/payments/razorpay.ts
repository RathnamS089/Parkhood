/**
 * Minimal Razorpay REST client and signature checks (server only: it needs the
 * key secret). Plain fetch, no SDK, so it runs on Node and edge runtimes alike
 * and is easy to fake in tests.
 *
 * Docs: Orders, Payments, Refunds (https://razorpay.com/docs/api/) and
 * "Validate and Test Webhooks". Amounts are integer paise.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const RAZORPAY_API_BASE = "https://api.razorpay.com/v1";

export type RazorpayMode = "test" | "live";

/** Key ids start rzp_test_ or rzp_live_; anything else is a typo. */
export function keyMode(keyId: string | undefined | null): RazorpayMode | null {
  if (!keyId) return null;
  if (/^rzp_test_[A-Za-z0-9]{6,}$/.test(keyId)) return "test";
  if (/^rzp_live_[A-Za-z0-9]{6,}$/.test(keyId)) return "live";
  return null;
}

const ORDER_ID = /^order_[A-Za-z0-9]{6,40}$/;
const PAYMENT_ID = /^pay_[A-Za-z0-9]{6,40}$/;
export const isOrderId = (v: unknown): v is string => typeof v === "string" && ORDER_ID.test(v);
export const isPaymentId = (v: unknown): v is string => typeof v === "string" && PAYMENT_ID.test(v);

function hmacHex(secret: string, message: string | Buffer) {
  return createHmac("sha256", secret).update(message).digest("hex");
}

function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Checkout success handler signature: HMAC-SHA256(order_id + "|" + payment_id)
 * with the key secret, hex. `orderId` must be the id our server created, never
 * the one the browser echoes back.
 */
export function verifyPaymentSignature(args: { orderId: string; paymentId: string; signature: string | null | undefined; keySecret: string }) {
  if (!args.signature || !args.keySecret) return false;
  return safeEqual(hmacHex(args.keySecret, `${args.orderId}|${args.paymentId}`), args.signature);
}

/** Webhook signature: HMAC-SHA256 of the raw request body with the webhook secret, hex. */
export function verifyWebhookSignature(rawBody: string | Buffer, signature: string | null | undefined, secret: string | null | undefined) {
  if (!signature || !secret) return false;
  return safeEqual(hmacHex(secret, rawBody), signature);
}

export interface RazorpayOrder {
  id: string;
  entity: "order";
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string | null;
  status: "created" | "attempted" | "paid";
  notes: Record<string, string> | unknown[];
  created_at: number;
}

export interface RazorpayPayment {
  id: string;
  entity: "payment";
  amount: number;
  currency: string;
  status: "created" | "authorized" | "captured" | "refunded" | "failed";
  order_id: string | null;
  method: string | null;
  captured: boolean;
  amount_refunded: number;
  refund_status: "null" | "partial" | "full" | null;
  notes: Record<string, string> | unknown[];
  error_code: string | null;
  error_description: string | null;
  error_reason: string | null;
  created_at: number;
}

export interface RazorpayRefund {
  id: string;
  entity: "refund";
  amount: number;
  currency: string;
  payment_id: string;
  receipt: string | null;
  status: "pending" | "processed" | "failed";
  notes: Record<string, string> | unknown[];
  created_at: number;
}

/** Razorpay's error body, `{ error: { code, description, source, step, reason, field } }`. */
export class RazorpayError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null = null,
    readonly reason: string | null = null,
    readonly field: string | null = null,
  ) {
    super(message);
    this.name = "RazorpayError";
  }
}

export interface RazorpayClientConfig {
  keyId: string;
  keySecret: string;
  /** Override for tests (a local fake API). */
  baseUrl?: string;
  fetch?: typeof fetch;
}

/** Notes: at most 15 pairs; keep values short strings. */
export type Notes = Record<string, string>;

export function razorpayClient(cfg: RazorpayClientConfig) {
  const base = (cfg.baseUrl || RAZORPAY_API_BASE).replace(/\/$/, "");
  const doFetch = cfg.fetch ?? fetch;
  const auth = `Basic ${Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString("base64")}`;

  async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers: { Authorization: auth, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
      });
    } catch {
      throw new RazorpayError("Couldn't reach Razorpay", 0, "NETWORK_ERROR");
    }
    const json = (await res.json().catch(() => null)) as { error?: { code?: string; description?: string; reason?: string; field?: string } } | null;
    if (!res.ok) {
      const e = json?.error;
      throw new RazorpayError(e?.description || `Razorpay request failed (${res.status})`, res.status, e?.code ?? null, e?.reason ?? null, e?.field ?? null);
    }
    return json as T;
  }

  return {
    keyId: cfg.keyId,
    /** Orders: amount in paise (min ₹1), receipt ≤ 40 chars. */
    createOrder(o: { amount: number; receipt: string; notes?: Notes }) {
      if (!Number.isInteger(o.amount) || o.amount < 100) throw new RazorpayError("Amount must be at least ₹1 in whole paise", 400, "BAD_REQUEST_ERROR", null, "amount");
      return call<RazorpayOrder>("POST", "/orders", { amount: o.amount, currency: "INR", receipt: o.receipt.slice(0, 40), notes: o.notes ?? {} });
    },
    fetchOrder(orderId: string) {
      if (!isOrderId(orderId)) throw new RazorpayError("Bad order id", 400, "BAD_REQUEST_ERROR", null, "order_id");
      return call<RazorpayOrder>("GET", `/orders/${orderId}`);
    },
    fetchPayment(paymentId: string) {
      if (!isPaymentId(paymentId)) throw new RazorpayError("Bad payment id", 400, "BAD_REQUEST_ERROR", null, "payment_id");
      return call<RazorpayPayment>("GET", `/payments/${paymentId}`);
    },
    /** Only needed when the account's auto-capture setting is off. */
    capturePayment(paymentId: string, amount: number) {
      if (!isPaymentId(paymentId)) throw new RazorpayError("Bad payment id", 400, "BAD_REQUEST_ERROR", null, "payment_id");
      return call<RazorpayPayment>("POST", `/payments/${paymentId}/capture`, { amount, currency: "INR" });
    },
    /**
     * Normal refund. `receipt` is unique per payment on Razorpay's side, so a
     * retry with the same receipt can't refund twice.
     */
    createRefund(paymentId: string, r: { amount: number; receipt: string; notes?: Notes }) {
      if (!isPaymentId(paymentId)) throw new RazorpayError("Bad payment id", 400, "BAD_REQUEST_ERROR", null, "payment_id");
      return call<RazorpayRefund>("POST", `/payments/${paymentId}/refund`, { amount: r.amount, speed: "normal", receipt: r.receipt.slice(0, 40), notes: r.notes ?? {} });
    },
  };
}

export type RazorpayClient = ReturnType<typeof razorpayClient>;

/** Make sure a captured (or authorized-then-captured) payment is final. */
export async function ensureCaptured(rzp: RazorpayClient, payment: RazorpayPayment): Promise<RazorpayPayment> {
  if (payment.status !== "authorized") return payment;
  try {
    return await rzp.capturePayment(payment.id, payment.amount);
  } catch (e) {
    // Captured meanwhile (auto-capture or the webhook beat us): read it again.
    if (e instanceof RazorpayError && e.status === 400) return rzp.fetchPayment(payment.id);
    throw e;
  }
}
