import "server-only";
import { APP_MODE } from "@shared/driver/config";
import { serverEnv } from "@backend/lib/env.server";
import { razorpayClient, type RazorpayClient } from "./razorpay";
import { resolvePaymentsConfig, type PaymentsConfig } from "./settings";

export { resolvePaymentsConfig, type PaymentsConfig } from "./settings";

export function paymentsConfig(): PaymentsConfig {
  return resolvePaymentsConfig(serverEnv, APP_MODE);
}

export function razorpayFor(cfg: PaymentsConfig): RazorpayClient | null {
  if (cfg.provider !== "razorpay" || !cfg.keyId || !serverEnv.RAZORPAY_KEY_SECRET) return null;
  return razorpayClient({
    keyId: cfg.keyId,
    keySecret: serverEnv.RAZORPAY_KEY_SECRET,
    // Test-only override; never for live keys.
    baseUrl: cfg.mode === "test" ? serverEnv.RAZORPAY_API_BASE_URL : undefined,
  });
}

export const keySecret = () => serverEnv.RAZORPAY_KEY_SECRET ?? "";
export const webhookSecret = () => serverEnv.RAZORPAY_WEBHOOK_SECRET ?? "";
