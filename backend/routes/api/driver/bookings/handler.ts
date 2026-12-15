import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { createBooking, listBookings } from "@backend/lib/bookings/flow";
import { bookingDeps, bookingErrorResponse, idempotencyKey } from "@backend/lib/bookings/http";
import { expireRequests } from "@backend/lib/owner/flow";
import { backendContext, ok } from "@backend/lib/payments/route-helpers";

const schema = z.object({
  parking_id: z.uuid(),
  vehicle_id: z.uuid(),
  starts_at: z.iso.datetime({ offset: true }),
  ends_at: z.iso.datetime({ offset: true }),
  terms_version: z.string().min(1).max(64),
  rush_ticket_id: z.uuid().nullable().optional(),
});

/** The caller's bookings, newest start first. Requests the owner didn't answer in time are expired and refunded first. */
export async function GET(req: Request) {
  const ctx = await backendContext(req, { needRazorpay: false, limit: 60 });
  if (!ctx.ok) return ctx.response;
  try {
    await expireRequests(ctx, { driverId: ctx.user.id });
    return ok(await listBookings(bookingDeps(ctx), ctx.user.id));
  } catch (e) {
    return bookingErrorResponse(e, "list");
  }
}

/**
 * Book a space: a 10-minute payment hold. Instant-book spaces hold through
 * the rush line (so two drivers can never hold the same time) and are
 * confirmed once paid; on request-to-book spaces the driver pays first and
 * the owner then accepts or declines (a decline is refunded in full). The price is set here, never by the browser.
 * A retry with the same Idempotency-Key returns the same booking.
 */
export async function POST(req: Request) {
  const ctx = await backendContext(req, { needRazorpay: false, limit: 20 });
  if (!ctx.ok) return ctx.response;
  const key = idempotencyKey(req);
  if (!key.ok) return key.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  try {
    const booking = await createBooking(bookingDeps(ctx), { driverId: ctx.user.id, body: body.data, idempotencyKey: key.key });
    return ok(booking, { status: 201 });
  } catch (e) {
    return bookingErrorResponse(e, "create");
  }
}
