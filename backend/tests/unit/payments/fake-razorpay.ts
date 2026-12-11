/**
 * In-memory stand-in for the parts of Razorpay's REST API ParkFee uses, as a
 * `fetch` implementation. Checks Basic auth, keeps refund receipts unique per
 * payment, and lets tests "pay" an order the way Checkout would.
 */
import { createHmac } from "node:crypto";
import type { RazorpayOrder, RazorpayPayment, RazorpayRefund } from "@backend/lib/payments/razorpay";

export const TEST_KEY_ID = "rzp_test_FAKEKEY12345";
export const TEST_KEY_SECRET = "fake_secret_for_tests";

export function fakeRazorpay(opts: { autoCapture?: boolean } = {}) {
  const orders = new Map<string, RazorpayOrder>();
  const payments = new Map<string, RazorpayPayment>();
  const refunds: RazorpayRefund[] = [];
  const calls: { method: string; path: string; body: unknown }[] = [];
  let seq = 0;
  // Unique across fakes: the test database keeps ids between tests and runs.
  const run = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, "X");
  const id = (prefix: string) => `${prefix}_${run}${String(++seq).padStart(8, "0")}`;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const err = (status: number, description: string, code = "BAD_REQUEST_ERROR") => json(status, { error: { code, description, source: "business", reason: "input_validation_failed" } });
  const authOk = (h: Headers) => h.get("authorization") === `Basic ${Buffer.from(`${TEST_KEY_ID}:${TEST_KEY_SECRET}`).toString("base64")}`;

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const path = url.pathname.replace(/^\/v1/, "");
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    if (!authOk(new Headers(init?.headers))) return err(401, "The api key provided is invalid", "BAD_REQUEST_ERROR");
    let m: RegExpMatchArray | null;
    if (method === "POST" && path === "/orders") {
      const o: RazorpayOrder = { id: id("order"), entity: "order", amount: body.amount, amount_paid: 0, amount_due: body.amount, currency: body.currency, receipt: body.receipt, status: "created", notes: body.notes ?? {}, created_at: 1 };
      orders.set(o.id, o);
      return json(200, o);
    }
    if (method === "GET" && (m = path.match(/^\/orders\/([^/]+)$/))) {
      const o = orders.get(m[1]);
      return o ? json(200, o) : err(400, "The id provided does not exist");
    }
    if (method === "GET" && (m = path.match(/^\/payments\/([^/]+)$/))) {
      const p = payments.get(m[1]);
      return p ? json(200, p) : err(400, "The id provided does not exist");
    }
    if (method === "POST" && (m = path.match(/^\/payments\/([^/]+)\/capture$/))) {
      const p = payments.get(m[1]);
      if (!p) return err(400, "The id provided does not exist");
      if (p.status !== "authorized") return err(400, "This payment has already been captured");
      p.status = "captured";
      p.captured = true;
      return json(200, p);
    }
    if (method === "POST" && (m = path.match(/^\/payments\/([^/]+)\/refund$/))) {
      const p = payments.get(m[1]);
      if (!p) return err(400, "The id provided does not exist");
      if (p.status !== "captured" && p.status !== "refunded") return err(400, "The payment status should be captured for action to be taken");
      if (refunds.some((r) => r.payment_id === p.id && r.receipt === body.receipt)) return err(400, "Duplicate receipt found for this refund request.");
      if (body.amount > p.amount - p.amount_refunded) return err(400, "The refund amount provided is greater than amount captured");
      const r: RazorpayRefund = { id: id("rfnd"), entity: "refund", amount: body.amount, currency: "INR", payment_id: p.id, receipt: body.receipt, status: "processed", notes: body.notes ?? {}, created_at: 1 };
      refunds.push(r);
      p.amount_refunded += body.amount;
      if (p.amount_refunded >= p.amount) p.status = "refunded";
      return json(200, r);
    }
    return err(404, `No route ${method} ${path}`);
  };

  return {
    fetch: fetchImpl,
    orders, payments, refunds, calls,
    /** What Checkout does when the driver pays: a payment on the order plus the handler's signature. */
    pay(orderId: string, outcome: "captured" | "authorized" | "failed" = opts.autoCapture === false ? "authorized" : "captured", method = "upi") {
      const o = orders.get(orderId);
      if (!o) throw new Error(`no order ${orderId}`);
      const p: RazorpayPayment = {
        id: id("pay"), entity: "payment", amount: o.amount, currency: "INR", status: outcome, order_id: o.id, method,
        captured: outcome === "captured", amount_refunded: 0, refund_status: null, notes: {},
        error_code: outcome === "failed" ? "BAD_REQUEST_ERROR" : null, error_description: outcome === "failed" ? "Your bank declined this payment" : null,
        error_reason: outcome === "failed" ? "payment_failed" : null, created_at: 1,
      };
      payments.set(p.id, p);
      if (outcome === "captured") { o.status = "paid"; o.amount_paid = o.amount; o.amount_due = 0; }
      const signature = createHmac("sha256", TEST_KEY_SECRET).update(`${o.id}|${p.id}`).digest("hex");
      return { payment: p, signature };
    },
  };
}
