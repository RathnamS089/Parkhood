import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { createBooking, listBookings } from "@backend/lib/bookings/flow";
import { bookingDeps, bookingErrorResponse, idempotencyKey } from "@backend/lib/bookings/http";
import { backendContext, ok } from "@backend/lib/payments/route-helpers";

const schema = z.object({
  parking_id: z.uuid(),
  vehicle_id: z.uuid(),
  starts_at: z.iso.datetime({ offset: true }),
  ends_at: z.iso.datetime({ offset: true }),
  terms_version: z.string().min(1).max(64),
  rush_ticket_id: z.uuid().nullable().optional(),
});

/** The caller's bookings, newest start first. */
export async function GET(req: Request) {
  const ctx = await backendContext(req, { needRazorpay: false, limit: 60 });
  if (!ctx.ok) return ctx.response;
  try {
    return ok(await listBookings(bookingDeps(ctx), ctx.user.id));
  } catch (e) {
    return bookingErrorResponse(e, "list");
  }
}

/**
 * Book a space. Instant-book spaces become a 10-minute payment hold (through
 * the rush line, so two drivers can never hold the same time); others become
 * a request the owner accepts. The price is set here, never by the browser.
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
