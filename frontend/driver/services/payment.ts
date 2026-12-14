/**
 * paymentService: one interface for the labelled MOCK provider and Razorpay.
 * The server decides which (GET /api/payments/config, see docs/payments.md):
 * no keys → mock sheet; rzp_test_ keys in mock app mode → real Razorpay
 * Checkout in test mode for the demo bookings; shared mode → the database
 * flow. Orders are always created server-side; in shared mode for the
 * booking's stored total. A booking is confirmed only after the server
 * verifies the payment (signature + Razorpay's record, and the webhook),
 * never because the browser says it paid.
 */
import { APP_MODE, RULES } from "@shared/driver/config";
import { buildQuote } from "@/driver/lib/money";
import { cashApplicable } from "@/driver/lib/rewards";
import type { Booking, PaymentOrder, PaymentResult } from "@shared/driver/types";
import { ServiceError } from "./errors";
import { request } from "./http";
import { notify, toBooking } from "./mock/bookings";
import { findListing } from "./mock/engine";
import { cashBalance, commitCash, earnCashback, holdCash, releaseCash } from "./mock/rewards";
import { requireUserId } from "./mock/session";
import { latency, load, mutate, sweep, uuid } from "./mock/store";
import { answerBy } from "./mock/requests";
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

export interface CreateOrderOptions {
  /** Take the driver's ParkFee cash off a booking payment (mock only for now). */
  useCash?: boolean;
}

export interface PaymentService {
  readonly provider: "mock" | "razorpay";
  createOrder(bookingId: string, purpose?: "booking" | "extension", extensionEndsAt?: string, opts?: CreateOrderOptions): Promise<PaymentOrder>;
  confirm(order: PaymentOrder, response: ProviderResponse): Promise<{ result: PaymentResult; booking: Booking }>;
}

/** What the server says about payments (GET /api/payments/config). Cached per page load. */
export interface PaymentsInfo {
  provider: "razorpay" | "mock";
  mode: "test" | "live" | null;
  key_id: string | null;
  /** "demo": Razorpay test payments for the in-browser demo bookings. "backend": real bookings in the database. */
  flow: "demo" | "backend" | null;
}
const MOCK_INFO: PaymentsInfo = { provider: "mock", mode: null, key_id: null, flow: null };
let infoPromise: Promise<PaymentsInfo> | null = null;
export function getPaymentsInfo(): Promise<PaymentsInfo> {
  if (infoPromise) return infoPromise;
  if (typeof window === "undefined") return Promise.resolve(MOCK_INFO);
  infoPromise = fetch("/api/payments/config", { headers: { Accept: "application/json" } })
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { data?: PaymentsInfo } | null) => j?.data ?? MOCK_INFO)
    .catch(() => MOCK_INFO);
  return infoPromise;
}
/** Tests only. */
export function resetPaymentsInfo(info?: PaymentsInfo) {
  infoPromise = info ? Promise.resolve(info) : null;
}

/** POST to this app's own demo payment routes (always same-origin, never the shared API base). */
async function demoApi<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new ServiceError("You seem to be offline. Check your connection and try again.", "network", 0);
  }
  const json = (await res.json().catch(() => null)) as { data?: T; error?: { message?: string; code?: string } } | null;
  if (!res.ok) throw new ServiceError(json?.error?.message ?? `Payment request failed (${res.status})`, res.status === 409 ? "conflict" : res.status === 422 ? "validation" : "unavailable", res.status);
  return json?.data as T;
}

interface DemoVerified { status: "captured" | "failed"; payment_id: string; amount_paise: number; method: string | null; message: string | null }

/**
 * MOCK booking store + payment provider. Without Razorpay keys the tester picks
 * the outcome in a labelled sheet. With rzp_test_ keys on the server, the same
 * demo bookings are paid through real Razorpay Checkout in test mode: the
 * server creates the order, checks the signature and Razorpay's record, and
 * refunds on cancellation. No real money either way.
 */
export const mockPayment: PaymentService = {
  provider: "mock",
  async createOrder(bookingId, purpose = "booking", extensionEndsAt, opts = {}) {
    await latency(300);
    const uid = requireUserId();
    const info = await getPaymentsInfo();
    const useRazorpay = info.provider === "razorpay" && info.flow === "demo" && info.mode === "test";
    // Validate and price first (the store is the "server" in mock mode).
    const priced = mutate((s) => {
      sweep(s);
      const b = s.bookings.find((x) => x.id === bookingId && x.driver_id === uid);
      if (!b) throw new ServiceError("Booking not found.", "not_found", 404);
      let amount = b.total_paise;
      let cash = 0;
      if (purpose === "booking") {
        if (b.status === "expired") throw new ServiceError("Your 10-minute hold expired. Pick the time again.", "conflict", 409);
        if (b.status !== "payment_pending") throw new ServiceError("This booking doesn't need payment.", "conflict", 409);
        b.payment_status = "pending";
        // ParkFee cash is held for this order (and released if it isn't paid).
        releaseCash(s, b.id);
        if (opts.useCash) cash = holdCash(s, uid, b.id, cashApplicable(cashBalance(s, uid), amount));
        amount -= cash;
      } else {
        if (b.status !== "active" || !extensionEndsAt) throw new ServiceError("Only an active parking session can be extended.", "conflict", 409);
        const l = findListing(b.listing_id)!;
        // The amount comes from the server-side quote, never from the browser.
        amount = buildQuote({ parkingId: l.id, hourlyPaise: l.hourly_paise, startsAt: b.ends_at, endsAt: extensionEndsAt, source: "mock" }).total_paise;
      }
      return { amount, cash, reference: b.reference, hold: purpose === "booking" ? b.hold_expires_at : null };
    });
    let orderId = `mock_order_${uuid().slice(0, 8)}`;
    if (useRazorpay) {
      try {
        const o = await demoApi<{ order_id: string }>("/api/payments/demo/orders", { amount_paise: priced.amount, purpose, booking_reference: priced.reference });
        orderId = o.order_id;
      } catch (e) {
        if (priced.cash) mutate((s) => releaseCash(s, bookingId));
        throw e;
      }
    }
    mutate((s) => void s.orders.push({ id: orderId, booking_id: bookingId, amount_paise: priced.amount, purpose, extension_ends_at: extensionEndsAt, status: "created", provider: useRazorpay ? "razorpay" : "mock", cashback_paise: priced.cash }));
    return {
      id: orderId, booking_id: bookingId, amount_paise: priced.amount, currency: "INR" as const,
      provider: useRazorpay ? ("razorpay" as const) : ("mock" as const), key_id: useRazorpay ? info.key_id : null, purpose,
      test_mode: true, hold_expires_at: priced.hold, cashback_paise: priced.cash,
    };
  },
  async confirm(order, response) {
    await latency(700);
    const uid = requireUserId();
    let verified: DemoVerified | null = null;
    if (response.provider === "razorpay") {
      if (!response.razorpay_payment_id || !response.razorpay_signature) throw new ServiceError("Payment details are incomplete.", "validation", 422);
      verified = await demoApi<DemoVerified>("/api/payments/demo/verify", { order_id: order.id, razorpay_payment_id: response.razorpay_payment_id, razorpay_signature: response.razorpay_signature });
    }
    const succeeded = verified ? verified.status === "captured" : response.mock_outcome === "success";
    const provider = verified ? ("razorpay" as const) : ("mock" as const);
    // The rush server turns the hold into a booking first. If the hold ran out
    // mid-payment, the time may already be someone else's: not booked, and a
    // Razorpay test payment is refunded in full.
    const held = load().bookings.find((x) => x.id === order.booking_id && x.driver_id === uid);
    if (succeeded && order.purpose === "booking" && held?.rush_hold_id && held.status === "payment_pending" && rushEnabled()) {
      try {
        await rushService.confirm(held.rush_hold_id);
      } catch (e) {
        const code = rushDetails(e).code;
        if (code !== "expired" && code !== "released") throw e;
        mutate((s) => {
          const b = s.bookings.find((x) => x.id === held.id);
          if (b && b.status === "payment_pending") { b.status = "expired"; b.payment_status = "failed"; b.hold_expires_at = new Date().toISOString(); }
          releaseCash(s, held.id);
        });
        if (verified) {
          await demoApi("/api/payments/demo/refunds", { payment_id: verified.payment_id, amount_paise: verified.amount_paise, reason: "late_payment" }).catch(() => {});
          throw new ServiceError("Your hold ran out before payment finished, so the time went back to other drivers and the payment is being refunded in full.", "conflict", 409);
        }
        throw new ServiceError("Your hold ran out before payment finished, so the time went back to other drivers. You weren't charged.", "conflict", 409);
      }
    }
    const out = mutate((s) => {
      sweep(s);
      const o = s.orders.find((x) => x.id === order.id);
      const b = s.bookings.find((x) => x.id === order.booking_id && x.driver_id === uid);
      if (!o || !b) throw new ServiceError("Payment order not found.", "not_found", 404);
      const l = findListing(b.listing_id)!;
      if (!succeeded) {
        o.status = "failed";
        if (o.purpose === "booking") {
          b.payment_status = "failed";
          releaseCash(s, b.id);
          notify(s, uid, { kind: "payment", title: "Not booked: payment failed", body: `${l.title} is still held for you until the 10-minute timer ends. Try paying again.`, href: `/checkout?booking=${b.id}` });
        }
        const message = verified ? (verified.message ?? "Payment failed. You weren't charged.") : "Mock payment declined (simulated). No money moved.";
        return { lateRefund: false, value: { result: { status: "failed" as const, provider, payment_id: verified?.payment_id ?? null, message }, booking: toBooking(b) } };
      }
      o.status = "paid";
      const paymentId = verified?.payment_id ?? `mock_pay_${uuid().slice(0, 8)}`;
      if (o.purpose === "booking") {
        if (b.status !== "payment_pending") {
          if (!verified) throw new ServiceError("Your hold expired before payment finished. In the real app this is refunded automatically.", "conflict", 409);
          return { lateRefund: true, value: null };
        }
        const now = Date.now();
        const deadline = b.needs_approval ? answerBy(now, b.starts_at) : null;
        if (deadline && Date.parse(deadline) <= now) {
          // Too close to the start for the owner to answer: not booked, given back.
          b.status = "expired";
          if (!verified) throw new ServiceError("It's too close to the start for the owner to answer. Pick a later time.", "conflict", 409);
          return { lateRefund: true, value: null };
        }
        b.payment_status = "captured";
        b.payment = { provider, payment_id: paymentId, method: verified?.method ?? null, test_mode: true };
        const cash = commitCash(s, b.id);
        if (cash) b.cashback_used_paise = cash;
        earnCashback(s, b);
        if (deadline) {
          // Pay first, then the owner answers (mock/requests.ts).
          b.status = "pending_approval";
          b.hold_expires_at = deadline;
          notify(s, uid, { kind: "booking", title: `Paid. Waiting for ${l.owner.first_name}`, body: `${l.owner.first_name} has ${RULES.ownerAnswerMinutes} minutes to accept ${l.title}. If they decline or don't answer, you get a full refund.`, href: `/bookings/${b.id}` });
        } else {
          b.status = "confirmed";
          b.hold_expires_at = null;
          notify(s, uid, { kind: "booking", title: "Booking confirmed", body: `${l.title}. The exact address and entry steps are now in your booking.`, href: `/bookings/${b.id}` });
        }
      } else if (o.extension_ends_at) {
        b.extensions.push({ id: uuid(), previous_ends_at: b.ends_at, new_ends_at: o.extension_ends_at, amount_paise: o.amount_paise, created_at: new Date().toISOString() });
        b.ends_at = o.extension_ends_at;
        notify(s, uid, { kind: "booking", title: "Parking extended", body: `You can stay until the new departure time.`, href: `/bookings/${b.id}/active` });
      }
      const message = verified ? "Razorpay test payment. No real money moved." : "Mock payment (simulated). No money moved.";
      return { lateRefund: false, value: { result: { status: "captured" as const, provider, payment_id: paymentId, message }, booking: toBooking(b) } };
    });
    if (out.lateRefund && verified) {
      // Money arrived after the hold ended: give it all back, like the real backend does.
      await demoApi("/api/payments/demo/refunds", { payment_id: verified.payment_id, amount_paise: verified.amount_paise, reason: "late_payment" }).catch(() => {});
      throw new ServiceError("Your hold expired before payment finished, so the payment is being refunded in full. Pick the time again.", "conflict", 409);
    }
    return out.value!;
  },
};

/**
 * Send the Razorpay test-mode refunds that a sweep or an owner's answer queued
 * (a declined or unanswered request, an owner's cancellation). Each is sent
 * once; one that fails stays queued for the next call. Mock mode only.
 */
let flushing: Promise<void> | null = null;
export function flushDemoRefunds(): Promise<void> {
  if (flushing) return flushing;
  const queued = load().demoRefunds ?? [];
  if (!queued.length || typeof window === "undefined") return Promise.resolve();
  flushing = (async () => {
    for (const r of queued) {
      try {
        await demoApi("/api/payments/demo/refunds", { payment_id: r.payment_id, amount_paise: r.amount_paise, reason: "owner_declined" });
      } catch (e) {
        // A duplicate (already refunded) is done too; anything else is retried next time.
        if (!(e instanceof ServiceError && e.status === 400)) continue;
      }
      mutate((s) => { s.demoRefunds = (s.demoRefunds ?? []).filter((x) => x.payment_id !== r.payment_id); });
    }
  })().finally(() => { flushing = null; });
  return flushing;
}

/**
 * Refund a demo booking that was paid through Razorpay test mode. Called by the
 * mock booking service when a paid booking is cancelled.
 */
export async function refundDemoPayment(paymentId: string, amountPaise: number) {
  return demoApi<{ refund_id: string; amount_paise: number; status: string }>("/api/payments/demo/refunds", { payment_id: paymentId, amount_paise: amountPaise, reason: "cancellation" });
}

export const sharedPayment: PaymentService = {
  provider: "razorpay",
  createOrder: (bookingId, purpose = "booking", extensionEndsAt) =>
    request<PaymentOrder>("/driver/payments/orders", { method: "POST", body: { booking_id: bookingId, purpose, extension_ends_at: extensionEndsAt } }),
  confirm: (order, response) =>
    request<{ result: PaymentResult; booking: Booking }>("/driver/payments/verify", { method: "POST", body: { order_id: order.id, ...response } }),
};

export const paymentService: PaymentService = APP_MODE === "shared" ? sharedPayment : mockPayment;

/**
 * Opens Razorpay Checkout for a server-created order. Resolves with the
 * handler's ids + signature (the server verifies them); rejects when the
 * driver closes the window. A failed attempt doesn't settle anything: Checkout
 * lets the driver retry inside the same window, and only closing it ends the
 * attempt (with the last failure reason, if there was one).
 */
export async function openRazorpayCheckout(order: PaymentOrder, prefill: { name?: string | null; email?: string | null; contact?: string | null }): Promise<ProviderResponse> {
  if (order.provider !== "razorpay" || !order.key_id) throw new ServiceError("Payments aren't configured yet.", "unavailable", 503);
  await new Promise<void>((resolve, reject) => {
    if ((window as unknown as { Razorpay?: unknown }).Razorpay) return resolve();
    const existing = document.querySelector<HTMLScriptElement>("script[data-razorpay-checkout]");
    const sc = existing ?? document.createElement("script");
    sc.addEventListener("load", () => resolve(), { once: true });
    sc.addEventListener("error", () => { sc.remove(); reject(new ServiceError("Couldn't load the payment window. Check your connection and try again.", "network", 0)); }, { once: true });
    if (!existing) {
      sc.src = "https://checkout.razorpay.com/v1/checkout.js";
      sc.async = true;
      sc.dataset.razorpayCheckout = "1";
      document.body.appendChild(sc);
    }
  });
  // Close Checkout when the booking hold runs out, so nobody pays for a released slot.
  const holdSeconds = order.hold_expires_at ? Math.floor((Date.parse(order.hold_expires_at) - Date.now()) / 1000) : null;
  if (holdSeconds !== null && holdSeconds < 30) throw new ServiceError("Your hold is about to expire. Pick the time again.", "conflict", 409);
  const contact = prefill.contact && /^\+?\d{10,15}$/.test(prefill.contact) ? (prefill.contact.startsWith("+") ? prefill.contact : `+91${prefill.contact.slice(-10)}`) : undefined;
  return new Promise((resolve, reject) => {
    let lastError: string | null = null;
    let settled = false;
    const done = (fn: () => void) => { if (!settled) { settled = true; fn(); } };
    const Rzp = (window as unknown as { Razorpay: new (o: object) => { open(): void; on(e: string, cb: (r: { error?: { description?: string } }) => void): void } }).Razorpay;
    const rzp = new Rzp({
      key: order.key_id,
      order_id: order.id,
      amount: order.amount_paise,
      currency: "INR",
      name: "ParkFee",
      description: order.purpose === "extension" ? "Parking extension" : "Parking booking",
      prefill: { name: prefill.name ?? undefined, email: prefill.email ?? undefined, contact },
      notes: { booking_id: order.booking_id, purpose: order.purpose },
      theme: { color: "#0e8459" },
      ...(holdSeconds !== null ? { timeout: holdSeconds } : {}),
      retry: { enabled: true },
      handler: (r: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => done(() => resolve({ provider: "razorpay", ...r })),
      modal: {
        confirm_close: true,
        ondismiss: () => done(() => reject(new ServiceError(lastError ? `Payment failed: ${lastError} You weren't charged.` : "Payment cancelled. You weren't charged.", "validation", lastError ? 402 : 400))),
      },
    });
    rzp.on("payment.failed", (r) => { lastError = r.error?.description?.replace(/\.?$/, ".") ?? "the bank declined it."; });
    rzp.open();
  });
}
