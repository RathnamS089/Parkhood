/**
 * Booking payment flow on the server (shared mode, Supabase + Razorpay).
 *
 *   createBookingOrder  amount from the stored booking → Razorpay order
 *   verifyCheckout      Checkout's signature + Razorpay's own record → capture
 *   applyCapture        idempotent DB capture; refunds money that can't be used
 *   handleWebhookEvent  payment.captured / order.paid / payment.authorized /
 *                       payment.failed / refund.processed / refund.failed
 *   cancelBooking       driver cancellation with the policy refund
 *   retryUnsentRefunds  reconciliation for refunds that never reached Razorpay
 *
 * The database functions live in backend/supabase/migrations/20261210000010_payments.sql.
 * `PaymentsDb.call` is a thin wrapper over supabase.rpc so tests can fake it.
 */
import type { PaymentOrder, PaymentResult } from "@shared/driver/types";
import { ensureCaptured, isOrderId, isPaymentId, keyMode, RazorpayError, verifyPaymentSignature, type RazorpayClient, type RazorpayPayment } from "./razorpay";

export interface PaymentsDb {
  call<T = unknown>(fn: string, args: Record<string, unknown>): Promise<T>;
}

export class PaymentFlowError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
    this.name = "PaymentFlowError";
  }
}

const PREPARE_ERRORS: Record<string, string> = {
  not_payable: "This booking doesn't need payment.",
  hold_expired: "Your 10-minute hold expired. Pick the time again.",
  not_active: "Only an active parking session can be extended.",
  no_extension: "Check the new departure time again before paying.",
};

interface Prepared {
  error?: string;
  amount_paise: number;
  purpose: "booking" | "extension";
  booking_code: string;
  extension_id: string | null;
  open_order_id: string | null;
  hold_expires_at: string | null;
}

export async function createBookingOrder(
  deps: { db: PaymentsDb; rzp: RazorpayClient },
  input: { driverId: string; bookingId: string; purpose: "booking" | "extension"; extensionEndsAt?: string | null },
): Promise<PaymentOrder> {
  const prep = await deps.db.call<Prepared>("payment_prepare_order", {
    p_booking: input.bookingId, p_driver: input.driverId, p_purpose: input.purpose, p_extension_ends_at: input.extensionEndsAt ?? null,
  });
  if (prep.error) throw new PaymentFlowError(PREPARE_ERRORS[prep.error] ?? "This booking can't be paid now.", 409, prep.error);

  let orderId = prep.open_order_id;
  if (!orderId) {
    const order = await deps.rzp.createOrder({
      amount: prep.amount_paise,
      receipt: `${prep.purpose === "booking" ? "bk" : "ext"}_${prep.booking_code}_${Date.now().toString(36)}`,
      notes: { booking_id: input.bookingId, purpose: prep.purpose, source: "parkfee" },
    });
    await deps.db.call("payment_record_order", {
      p_booking: input.bookingId, p_purpose: prep.purpose, p_extension: prep.extension_id, p_order_id: order.id, p_amount_paise: prep.amount_paise,
    });
    orderId = order.id;
  }
  return {
    id: orderId, booking_id: input.bookingId, amount_paise: prep.amount_paise, currency: "INR", provider: "razorpay",
    key_id: deps.rzp.keyId, purpose: prep.purpose, test_mode: keyMode(deps.rzp.keyId) === "test", hold_expires_at: prep.hold_expires_at,
  };
}

interface CaptureResult {
  outcome: "confirmed" | "extended" | "already" | "refund_due" | "duplicate" | "unknown_order";
  booking_id?: string;
  refund_id?: string | null;
  refund_paise?: number;
}

/** Record a captured payment. Safe to call from both the verify route and the webhook. */
export async function applyCapture(deps: { db: PaymentsDb; rzp: RazorpayClient }, p: RazorpayPayment): Promise<CaptureResult> {
  if (!p.order_id) return { outcome: "unknown_order" };
  const r = await deps.db.call<CaptureResult>("payment_capture", {
    p_order_id: p.order_id, p_payment_id: p.id, p_amount_paise: p.amount, p_method: p.method,
  });
  if (r.outcome === "refund_due" && r.refund_id) {
    await issueRefund(deps, { refundId: r.refund_id, paymentId: p.id, amount: r.refund_paise ?? p.amount, reason: "late_payment" });
  }
  if (r.outcome === "duplicate") {
    // A second payment on an order that was already paid: give it all back.
    await deps.rzp.createRefund(p.id, { amount: p.amount, receipt: `dup_${p.id}`, notes: { reason: "duplicate_payment", order_id: p.order_id } })
      .catch((e) => { if (!isDuplicateReceipt(e)) throw e; });
  }
  return r;
}

const isDuplicateReceipt = (e: unknown) => e instanceof RazorpayError && e.status === 400 && /receipt/i.test(e.message);

/**
 * Send an opened refund to Razorpay. The receipt is our refund id, which
 * Razorpay keeps unique per payment, so a retry can't refund twice. A failure
 * leaves the row pending without a Razorpay id; retryUnsentRefunds picks it up.
 */
export async function issueRefund(
  deps: { db: PaymentsDb; rzp: RazorpayClient },
  r: { refundId: string; paymentId: string; amount: number; reason: string },
): Promise<{ sent: boolean; status: "pending" | "processed" | "failed" | null }> {
  const receipt = r.refundId.replace(/-/g, "");
  try {
    const rf = await deps.rzp.createRefund(r.paymentId, { amount: r.amount, receipt, notes: { refund_id: r.refundId, reason: r.reason } });
    await deps.db.call("refund_mark", { p_refund: r.refundId, p_provider_refund_id: rf.id, p_status: rf.status, p_receipt: null });
    return { sent: true, status: rf.status };
  } catch (e) {
    if (isDuplicateReceipt(e)) return { sent: true, status: "pending" }; // already sent; the webhook fills in the rest
    console.error("[payments] refund not sent yet", r.refundId, e instanceof RazorpayError ? `${e.status} ${e.code}` : String(e));
    return { sent: false, status: null };
  }
}

export async function verifyCheckout(
  deps: { db: PaymentsDb; rzp: RazorpayClient; keySecret: string },
  input: { driverId: string; orderId: string; paymentId: string; signature: string; echoedOrderId?: string | null },
): Promise<{ result: PaymentResult; bookingId: string }> {
  if (!isOrderId(input.orderId) || !isPaymentId(input.paymentId)) throw new PaymentFlowError("Payment details are incomplete.", 422, "invalid");
  if (input.echoedOrderId && input.echoedOrderId !== input.orderId) throw new PaymentFlowError("This payment belongs to a different order.", 400, "order_mismatch");

  const owner = await deps.db.call<{ booking_id: string; driver_id: string } | null>("payment_order_owner", { p_order_id: input.orderId });
  if (!owner || owner.driver_id !== input.driverId) throw new PaymentFlowError("Payment order not found.", 404, "not_found");

  if (!verifyPaymentSignature({ orderId: input.orderId, paymentId: input.paymentId, signature: input.signature, keySecret: deps.keySecret })) {
    throw new PaymentFlowError("We couldn't verify this payment. If money left your account, Razorpay returns it automatically.", 400, "bad_signature");
  }

  // The signature proves Razorpay issued this payment for our order; its own
  // record says whether money actually moved.
  let p = await deps.rzp.fetchPayment(input.paymentId);
  if (p.order_id !== input.orderId) throw new PaymentFlowError("This payment belongs to a different order.", 400, "order_mismatch");
  if (p.status === "failed") {
    await deps.db.call("payment_fail", { p_order_id: input.orderId, p_payment_id: p.id, p_reason: p.error_description ?? "Payment failed" });
    return { bookingId: owner.booking_id, result: { status: "failed", provider: "razorpay", payment_id: p.id, message: p.error_description ?? "Payment failed. You weren't charged." } };
  }
  p = await ensureCaptured(deps.rzp, p);
  if (p.status !== "captured" && p.status !== "refunded") {
    throw new PaymentFlowError("Your payment is still processing. We'll confirm the booking as soon as it completes.", 409, "processing");
  }
  const r = await applyCapture(deps, p);
  if (r.outcome === "refund_due" || r.outcome === "duplicate") {
    return { bookingId: owner.booking_id, result: { status: "failed", provider: "razorpay", payment_id: p.id, message: "The hold ended before your payment arrived, so it is being refunded in full." } };
  }
  return { bookingId: owner.booking_id, result: { status: "captured", provider: "razorpay", payment_id: p.id, message: null } };
}

export interface WebhookEvent {
  event: string;
  payload?: {
    payment?: { entity?: RazorpayPayment };
    refund?: { entity?: { id: string; status: string; receipt?: string | null; payment_id?: string } };
  };
}

export async function handleWebhookEvent(deps: { db: PaymentsDb; rzp: RazorpayClient }, e: WebhookEvent): Promise<string> {
  const payment = e.payload?.payment?.entity;
  switch (e.event) {
    case "payment.captured":
    case "order.paid":
      if (!payment?.order_id) return "ignored";
      return (await applyCapture(deps, payment)).outcome;
    case "payment.authorized": {
      // Only matters when auto-capture is off in the Razorpay dashboard.
      if (!payment?.order_id) return "ignored";
      const known = await deps.db.call<unknown>("payment_order_owner", { p_order_id: payment.order_id });
      if (!known) return "unknown_order";
      const captured = await ensureCaptured(deps.rzp, payment);
      return captured.status === "captured" ? (await applyCapture(deps, captured)).outcome : "authorized";
    }
    case "payment.failed":
      if (!payment?.order_id) return "ignored";
      return (await deps.db.call<{ outcome: string }>("payment_fail", {
        p_order_id: payment.order_id, p_payment_id: payment.id, p_reason: payment.error_description ?? payment.error_reason ?? "Payment failed",
      })).outcome;
    case "refund.processed":
    case "refund.failed": {
      const rf = e.payload?.refund?.entity;
      if (!rf?.id) return "ignored";
      return (await deps.db.call<{ outcome: string }>("refund_mark", {
        p_refund: null, p_provider_refund_id: rf.id, p_status: e.event === "refund.processed" ? "processed" : "failed", p_receipt: rf.receipt ?? null,
      })).outcome;
    }
    default:
      return "ignored";
  }
}

export async function cancelBooking(
  deps: { db: PaymentsDb; rzp: RazorpayClient | null },
  input: { driverId: string; bookingId: string; reason: string },
): Promise<{ refund_paise: number; refund_sent: boolean }> {
  const r = await deps.db.call<{ error?: string; refund_id: string | null; refund_paise: number; provider_payment_id: string | null }>(
    "booking_cancel_by_driver", { p_booking: input.bookingId, p_driver: input.driverId, p_reason: input.reason });
  if (r.error) throw new PaymentFlowError("This booking can't be cancelled any more.", 409, r.error);
  if (!r.refund_id || !r.provider_payment_id) return { refund_paise: r.refund_paise ?? 0, refund_sent: false };
  if (!deps.rzp) return { refund_paise: r.refund_paise, refund_sent: false };
  const sent = await issueRefund({ db: deps.db, rzp: deps.rzp }, { refundId: r.refund_id, paymentId: r.provider_payment_id, amount: r.refund_paise, reason: "driver_cancellation" });
  return { refund_paise: r.refund_paise, refund_sent: sent.sent };
}

export async function retryUnsentRefunds(deps: { db: PaymentsDb; rzp: RazorpayClient }) {
  const rows = await deps.db.call<{ refund_id: string; provider_payment_id: string; amount_paise: number; reason: string | null }[]>("refunds_unsent", {});
  let sent = 0;
  for (const row of rows ?? []) {
    const r = await issueRefund(deps, { refundId: row.refund_id, paymentId: row.provider_payment_id, amount: row.amount_paise, reason: row.reason ?? "retry" });
    if (r.sent) sent += 1;
  }
  return { pending: rows?.length ?? 0, sent };
}
