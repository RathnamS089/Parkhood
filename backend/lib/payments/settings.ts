import { keyMode, type RazorpayMode } from "./razorpay";

/**
 * Which payment provider this deployment uses. Razorpay switches on when both
 * RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are set; otherwise the labelled mock
 * provider keeps working.
 *
 * flow:
 *   "backend" (NEXT_PUBLIC_APP_MODE=shared) bookings live in Supabase; orders,
 *             verification, webhooks and refunds update the database.
 *   "demo"    (mock app mode) bookings live in the browser's demo store, so the
 *             server can't know the price. Allowed only with rzp_test_ keys, so
 *             a demo can never take real money.
 */
export interface PaymentsConfig {
  provider: "razorpay" | "mock";
  mode: RazorpayMode | null;
  keyId: string | null;
  flow: "backend" | "demo" | null;
  webhookConfigured: boolean;
  /** Why Razorpay is off even though keys are set. */
  problem: string | null;
}

export function resolvePaymentsConfig(
  env: { RAZORPAY_KEY_ID?: string; RAZORPAY_KEY_SECRET?: string; RAZORPAY_WEBHOOK_SECRET?: string },
  appMode: "mock" | "shared",
): PaymentsConfig {
  const keyId = env.RAZORPAY_KEY_ID || null;
  const secret = env.RAZORPAY_KEY_SECRET || null;
  const mode = keyMode(keyId);
  const webhookConfigured = Boolean(env.RAZORPAY_WEBHOOK_SECRET);
  const off = (problem: string | null): PaymentsConfig => ({ provider: "mock", mode: null, keyId: null, flow: null, webhookConfigured, problem });
  if (!keyId && !secret) return off(null);
  if (!keyId || !secret) return off("Set both RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.");
  if (!mode) return off("RAZORPAY_KEY_ID should start with rzp_test_ or rzp_live_.");
  if (appMode !== "shared" && mode === "live") return off("Live Razorpay keys need NEXT_PUBLIC_APP_MODE=shared: demo bookings can't take real money.");
  return { provider: "razorpay", mode, keyId, flow: appMode === "shared" ? "backend" : "demo", webhookConfigured, problem: null };
}
