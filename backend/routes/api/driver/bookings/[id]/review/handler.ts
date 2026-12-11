import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { submitReview } from "@backend/lib/bookings/flow";
import { bookingDeps, bookingErrorResponse } from "@backend/lib/bookings/http";
import { backendContext, fail, ok } from "@backend/lib/payments/route-helpers";

const stars = z.number().int().min(1).max(5);
const schema = z.object({
  booking_id: z.uuid().optional(),
  parking_rating: stars,
  owner_rating: stars,
  comment: z.string().max(1000).nullable().optional(),
});

/** Rate the space and the owner, once, after checking out. */
export async function POST(req: Request, rc: RouteContext<"/api/driver/bookings/[id]/review">) {
  const { id } = await rc.params;
  if (!z.uuid().safeParse(id).success) return fail(404, "Booking not found.", "not_found");
  const ctx = await backendContext(req, { needRazorpay: false, limit: 10 });
  if (!ctx.ok) return ctx.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  if (body.data.booking_id && body.data.booking_id !== id) return fail(422, "booking_id doesn't match the booking in the address.", "validation");
  try {
    const review = await submitReview(bookingDeps(ctx), {
      driverId: ctx.user.id, bookingId: id, parkingRating: body.data.parking_rating, ownerRating: body.data.owner_rating, comment: body.data.comment ?? null,
    });
    return ok(review, { status: 201 });
  } catch (e) {
    return bookingErrorResponse(e, "review");
  }
}
