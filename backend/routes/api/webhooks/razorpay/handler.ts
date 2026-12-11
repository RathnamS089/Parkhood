import { createHash } from "node:crypto";
import { paymentsConfig, razorpayFor, webhookSecret } from "@backend/lib/payments/config";
import { handleWebhookEvent, type WebhookEvent } from "@backend/lib/payments/flow";
import { verifyWebhookSignature } from "@backend/lib/payments/razorpay";
import { adminDb, fail, ok } from "@backend/lib/payments/route-helpers";
import { supabaseConfigured } from "@shared/lib/env";
import { serverEnv } from "@backend/lib/env.server";

/**
 * Razorpay webhook (Dashboard → Settings → Webhooks). Subscribe to
 * payment.captured, payment.failed, order.paid, refund.processed and
 * refund.failed (payment.authorized too if auto-capture is off).
 *
 * The source of truth for payments: it confirms bookings even when the
 * driver closed the tab before Checkout's success handler ran. Every delivery
 * is signature-checked on the raw body, de-duplicated by x-razorpay-event-id,
 * and processed idempotently. Non-2xx makes Razorpay retry.
 */
export async function POST(req: Request) {
  const secret = webhookSecret();
  if (!secret) return fail(503, "RAZORPAY_WEBHOOK_SECRET is not configured", "unavailable");
  const raw = Buffer.from(await req.arrayBuffer());
  if (!verifyWebhookSignature(raw, req.headers.get("x-razorpay-signature"), secret)) {
    return fail(401, "Invalid signature", "bad_signature");
  }
  let event: WebhookEvent;
  try {
    event = JSON.parse(raw.toString("utf8")) as WebhookEvent;
  } catch {
    return fail(400, "Body must be JSON");
  }

  const cfg = paymentsConfig();
  // Demo deployments keep bookings in the browser: nothing to update here.
  if (cfg.flow !== "backend" || !supabaseConfigured || !serverEnv.SUPABASE_SERVICE_ROLE_KEY) {
    return ok({ status: "ignored", reason: "no booking database in this deployment" });
  }
  const rzp = razorpayFor(cfg);
  if (!rzp) return fail(503, "Razorpay keys are not configured", "unavailable");

  const eventId = req.headers.get("x-razorpay-event-id") || `sha256:${createHash("sha256").update(raw).digest("hex")}`;
  const db = adminDb();
  const fresh = await db.call<boolean>("webhook_event_claim", {
    p_event_id: eventId, p_provider: "razorpay", p_type: event.event ?? "unknown", p_payload: event,
  });
  if (!fresh) return ok({ status: "duplicate" });
  try {
    const outcome = await handleWebhookEvent({ db, rzp }, event);
    await db.call("webhook_event_done", { p_event_id: eventId, p_error: null });
    return ok({ status: "processed", outcome });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`[payments] webhook ${event.event} ${eventId} failed: ${message}`);
    await db.call("webhook_event_done", { p_event_id: eventId, p_error: message }).catch(() => {});
    return fail(500, "Webhook processing failed; Razorpay will retry.", "retry");
  }
}
