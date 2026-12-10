/**
 * paymentService: one interface for the labelled MOCK provider (default) and
 * Razorpay (shared backend). Orders are always created server-side for the
 * booking's stored total; the browser never decides the amount. A booking is
 * confirmed only after the backend verifies the payment (signature check +
 * webhook), never because the browser says it paid.
 */
import { APP_MODE } from "@/driver/config";
import { buildQuote } from "@/driver/lib/money";
import type { Booking, PaymentOrder, PaymentResult } from "@/driver/types";
import { ServiceError } from "./errors";
import { request } from "./http";
import { notify, toBooking } from "./mock/bookings";
import { findListing } from "./mock/engine";
import { requireUserId } from "./mock/session";
import { latency, load, mutate, sweep, uuid } from "./mock/store";
import { rushDetails, rushEnabled, rushService } from "./rush";

/** What the provider hands back after the checkout UI closes. */
export interface ProviderResponse {
  provider: "mock" | "razorpay";
  /** Mock only: the outcome the tester chose. */
  mock_outcome?: "success" | "failure";
  razorpay_payment_id?: string;
  razorpay_order_id?: string;
  razorpay_signature?: string;
}

export interface PaymentService {
  readonly provider: "mock" | "razorpay";
  createOrder(bookingId: string, purpose?: "booking" | "extension", extensionEndsAt?: string): Promise<PaymentOrder>;
  confirm(order: PaymentOrder, response: ProviderResponse): Promise<{ result: PaymentResult; booking: Booking }>;
}

export const mockPayment: PaymentService = {
  provider: "mock",
  async createOrder(bookingId, purpose = "booking", extensionEndsAt) {
    await latency(300);
    const uid = requireUserId();
    return mutate((s) => {
      sweep(s);
      const b = s.bookings.find((x) => x.id === bookingId && x.driver_id === uid);
      if (!b) throw new ServiceError("Booking not found.", "not_found", 404);
      let amount = b.total_paise;
      if (purpose === "booking") {
        if (b.status === "expired") throw new ServiceError("Your 10-minute hold expired. Pick the time again.", "conflict", 409);
        if (b.status !== "payment_pending") throw new ServiceError("This booking doesn't need payment.", "conflict", 409);
        b.payment_status = "pending";
      } else {
        if (b.status !== "active" || !extensionEndsAt) throw new ServiceError("Only an active parking session can be extended.", "conflict", 409);
        const l = findListing(b.listing_id)!;
        // The amount comes from the server-side quote, never from the browser.
        amount = buildQuote({ parkingId: l.id, hourlyPaise: l.hourly_paise, startsAt: b.ends_at, endsAt: extensionEndsAt, source: "mock" }).total_paise;
      }
      const order = { id: `mock_order_${uuid().slice(0, 8)}`, booking_id: b.id, amount_paise: amount, purpose, extension_ends_at: extensionEndsAt, status: "created" as const };
      s.orders.push(order);
      return { id: order.id, booking_id: b.id, amount_paise: amount, currency: "INR" as const, provider: "mock" as const, key_id: null, purpose };
    });
  },
  async confirm(order, response) {
    await latency(700);
    const uid = requireUserId();
    // The rush server turns the hold into a booking first. If the hold ran out
    // mid-payment, the time may already be someone else's: not booked, not charged.
    const held = load().bookings.find((x) => x.id === order.booking_id && x.driver_id === uid);
    if (response.mock_outcome === "success" && order.purpose === "booking" && held?.rush_hold_id && held.status === "payment_pending" && rushEnabled()) {
      try {
        await rushService.confirm(held.rush_hold_id);
      } catch (e) {
        const code = rushDetails(e).code;
        if (code !== "expired" && code !== "released") throw e;
        mutate((s) => {
          const b = s.bookings.find((x) => x.id === held.id);
          if (b && b.status === "payment_pending") { b.status = "expired"; b.payment_status = "failed"; b.hold_expires_at = new Date().toISOString(); }
        });
        throw new ServiceError("Your hold ran out before payment finished, so the time went back to other drivers. You weren't charged.", "conflict", 409);
      }
    }
    return mutate((s) => {
      const o = s.orders.find((x) => x.id === order.id);
      const b = s.bookings.find((x) => x.id === order.booking_id && x.driver_id === uid);
      if (!o || !b) throw new ServiceError("Payment order not found.", "not_found", 404);
      const l = findListing(b.listing_id)!;
      if (response.mock_outcome !== "success") {
        o.status = "failed";
        if (o.purpose === "booking") {
          b.payment_status = "failed";
          notify(s, uid, { kind: "payment", title: "Not booked: payment failed", body: `${l.title} is still held for you until the 10-minute timer ends. Try paying again.`, href: `/checkout?booking=${b.id}` });
        }
        return { result: { status: "failed" as const, provider: "mock" as const, payment_id: null, message: "Mock payment declined (simulated). No money moved." }, booking: toBooking(b) };
      }
      o.status = "paid";
      const paymentId = `mock_pay_${uuid().slice(0, 8)}`;
      if (o.purpose === "booking") {
        if (b.status !== "payment_pending") throw new ServiceError("Your hold expired before payment finished. In the real app this is refunded automatically.", "conflict", 409);
        b.status = "confirmed";
        b.payment_status = "captured";
        b.hold_expires_at = null;
        notify(s, uid, { kind: "booking", title: "Booking confirmed", body: `${l.title}. The exact address and entry steps are now in your booking.`, href: `/bookings/${b.id}` });
      } else if (o.extension_ends_at) {
        b.extensions.push({ id: uuid(), previous_ends_at: b.ends_at, new_ends_at: o.extension_ends_at, amount_paise: o.amount_paise, created_at: new Date().toISOString() });
        b.ends_at = o.extension_ends_at;
        notify(s, uid, { kind: "booking", title: "Parking extended", body: `You can stay until the new departure time.`, href: `/bookings/${b.id}/active` });
      }
      return { result: { status: "captured" as const, provider: "mock" as const, payment_id: paymentId, message: "Mock payment (simulated). No money moved." }, booking: toBooking(b) };
    });
  },
};

export const sharedPayment: PaymentService = {
  provider: "razorpay",
  createOrder: (bookingId, purpose = "booking", extensionEndsAt) =>
    request<PaymentOrder>("/driver/payments/orders", { method: "POST", body: { booking_id: bookingId, purpose, extension_ends_at: extensionEndsAt } }),
  confirm: (order, response) =>
    request<{ result: PaymentResult; booking: Booking }>("/driver/payments/verify", { method: "POST", body: { order_id: order.id, ...response } }),
};

export const paymentService: PaymentService = APP_MODE === "shared" ? sharedPayment : mockPayment;

/** Opens Razorpay Checkout for a server-created order (shared mode only). */
export async function openRazorpayCheckout(order: PaymentOrder, prefill: { name?: string | null; email?: string | null; contact?: string | null }): Promise<ProviderResponse> {
  if (order.provider !== "razorpay" || !order.key_id) throw new ServiceError("Payments aren't configured yet.", "unavailable", 503);
  await new Promise<void>((resolve, reject) => {
    if ((window as unknown as { Razorpay?: unknown }).Razorpay) return resolve();
    const sc = document.createElement("script");
    sc.src = "https://checkout.razorpay.com/v1/checkout.js";
    sc.onload = () => resolve();
    sc.onerror = () => reject(new ServiceError("Couldn't load the payment window.", "network", 0));
    document.body.appendChild(sc);
  });
  return new Promise((resolve, reject) => {
    const Rzp = (window as unknown as { Razorpay: new (o: object) => { open(): void; on(e: string, cb: (r: unknown) => void): void } }).Razorpay;
    const rzp = new Rzp({
      key: order.key_id, order_id: order.id, amount: order.amount_paise, currency: "INR", name: "ParkFee",
      prefill: { name: prefill.name ?? undefined, email: prefill.email ?? undefined, contact: prefill.contact ?? undefined },
      theme: { color: "#0f8f63" },
      handler: (r: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => resolve({ provider: "razorpay", ...r }),
      modal: { ondismiss: () => reject(new ServiceError("Payment cancelled.", "validation", 400)) },
    });
    rzp.on("payment.failed", () => reject(new ServiceError("Payment failed. You weren't charged.", "validation", 402)));
    rzp.open();
  });
}
