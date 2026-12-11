import { isMockMode } from "@shared/driver/config";
import type { Booking, BookingPayment } from "@shared/driver/types";

const METHOD: Record<string, string> = { card: "Card", upi: "UPI", netbanking: "Net banking", wallet: "Wallet", emi: "EMI", paylater: "Pay later" };

/** "Razorpay · UPI · test mode", "Mock payment", or null before any payment. */
export function paidVia(p: BookingPayment | null | undefined) {
  if (!p) return null;
  if (p.provider === "mock") return "Mock payment";
  return ["Razorpay", p.method ? METHOD[p.method] ?? p.method : null, p.test_mode ? "test mode" : null].filter(Boolean).join(" · ");
}

/** True when no real money moved for this booking (mock sheet or Razorpay test keys). */
export function noRealMoney(b: Pick<Booking, "payment">) {
  return b.payment ? b.payment.test_mode : isMockMode;
}

/** Suffix for refund amounts: "(simulated)", "(test mode)" or nothing for real refunds. */
export function refundNote(b: Pick<Booking, "payment">) {
  if (b.payment?.provider === "razorpay") return b.payment.test_mode ? " (test mode)" : "";
  return isMockMode ? " (simulated)" : "";
}
