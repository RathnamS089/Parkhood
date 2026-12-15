/**
 * Razorpay in the demo app (NEXT_PUBLIC_APP_MODE=mock). Bookings live in the
 * browser, so the server can't look up a price: it takes the amount the demo
 * store computed. That is only acceptable because this path refuses anything
 * but rzp_test_ keys (see paymentsConfig) and caps the amount. Real bookings
 * use flow.ts, where every amount comes from the database.
 */
import { ensureCaptured, isOrderId, isPaymentId, RazorpayError, verifyPaymentSignature, type RazorpayClient, type RazorpayOrder } from "./razorpay";
import { PaymentFlowError } from "./flow";

export const DEMO_SOURCE = "parkfee-demo";
/** ₹50,000: more than any demo stay costs, well under Razorpay's test limits. */
export const DEMO_MAX_PAISE = 5_000_000;

const isDemoOrder = (o: RazorpayOrder) => !Array.isArray(o.notes) && (o.notes as Record<string, string>).source === DEMO_SOURCE;

export async function createDemoOrder(rzp: RazorpayClient, input: { amountPaise: number; purpose: "booking" | "extension"; reference: string }) {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise < 100 || input.amountPaise > DEMO_MAX_PAISE) {
    throw new PaymentFlowError("Demo payments must be between ₹1 and ₹50,000.", 422, "invalid_amount");
  }
  const ref = input.reference.replace(/[^A-Za-z0-9-]/g, "").slice(0, 16) || "booking";
  const order = await rzp.createOrder({
    amount: input.amountPaise,
    receipt: `demo_${ref}_${Date.now().toString(36)}`,
    notes: { source: DEMO_SOURCE, purpose: input.purpose, booking_reference: ref },
  });
  return { order_id: order.id, amount_paise: order.amount };
}

export async function verifyDemoPayment(rzp: RazorpayClient, keySecret: string, input: { orderId: string; paymentId: string; signature: string }) {
  if (!isOrderId(input.orderId) || !isPaymentId(input.paymentId)) throw new PaymentFlowError("Payment details are incomplete.", 422, "invalid");
  if (!verifyPaymentSignature({ orderId: input.orderId, paymentId: input.paymentId, signature: input.signature, keySecret })) {
    throw new PaymentFlowError("We couldn't verify this payment.", 400, "bad_signature");
  }
  const [order, payment] = await Promise.all([rzp.fetchOrder(input.orderId), rzp.fetchPayment(input.paymentId)]);
  if (!isDemoOrder(order) || payment.order_id !== order.id) throw new PaymentFlowError("This payment belongs to a different order.", 400, "order_mismatch");
  if (payment.status === "failed") {
    return { status: "failed" as const, payment_id: payment.id, amount_paise: payment.amount, method: payment.method, message: payment.error_description ?? "Payment failed." };
  }
  const p = await ensureCaptured(rzp, payment);
  if (p.status !== "captured") throw new PaymentFlowError("Your payment is still processing. Try again in a moment.", 409, "processing");
  return { status: "captured" as const, payment_id: p.id, amount_paise: p.amount, method: p.method, message: null };
}

/**
 * Refund a demo payment. Cancellation and late-payment refunds happen once per
 * payment; an admin refund (dispute or manual) can happen again for what is left.
 */
export async function refundDemoPayment(rzp: RazorpayClient, input: { paymentId: string; amountPaise: number; reason: "cancellation" | "late_payment" | "admin_refund" | "owner_declined" }) {
  if (!isPaymentId(input.paymentId)) throw new PaymentFlowError("Payment not found.", 404, "not_found");
  const payment = await rzp.fetchPayment(input.paymentId);
  const order = payment.order_id ? await rzp.fetchOrder(payment.order_id) : null;
  if (!order || !isDemoOrder(order)) throw new PaymentFlowError("Payment not found.", 404, "not_found");
  if (payment.status !== "captured" && payment.status !== "refunded") throw new PaymentFlowError("Only captured payments can be refunded.", 409, "not_captured");
  const left = payment.amount - (payment.amount_refunded ?? 0);
  const amount = Math.min(input.amountPaise, left);
  if (!Number.isInteger(amount) || amount < 100) throw new PaymentFlowError("Nothing left to refund on this payment.", 409, "nothing_to_refund");
  try {
    // Receipts are unique per payment, so a retry can't refund twice. Admin refunds key on what was already refunded.
    const receipt = input.reason === "admin_refund" ? `demo_adm_${payment.id}_${payment.amount_refunded ?? 0}` : `demo_${input.reason}_${payment.id}`;
    const rf = await rzp.createRefund(payment.id, { amount, receipt, notes: { source: DEMO_SOURCE, reason: input.reason } });
    return { refund_id: rf.id, amount_paise: rf.amount, status: rf.status };
  } catch (e) {
    if (e instanceof RazorpayError && e.status === 400 && /receipt/i.test(e.message)) {
      throw new PaymentFlowError("This payment was already refunded.", 409, "already_refunded");
    }
    throw e;
  }
}
