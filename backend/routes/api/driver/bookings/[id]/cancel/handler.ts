import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { cancelBooking } from "@backend/lib/bookings/flow";
import { bookingDeps, bookingErrorResponse } from "@backend/lib/bookings/http";
import { backendContext, fail, ok } from "@backend/lib/server-db";

const schema = z.object({ reason: z.string().max(500).default("") });

/**
 * Driver cancellation. Free: the driver pays the owner in cash on arrival,
 * so nothing was paid and nothing is refunded (docs/cash-payments.md). A
 * request the owner hasn't answered is withdrawn; a confirmed booking can be
 * cancelled until it starts. The owner is told.
 */
export async function POST(req: Request, rc: RouteContext<"/api/driver/bookings/[id]/cancel">) {
  const { id } = await rc.params;
  if (!z.uuid().safeParse(id).success) return fail(404, "Booking not found.", "not_found");
  const ctx = await backendContext(req, { limit: 10 });
  if (!ctx.ok) return ctx.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  try {
    return ok(await cancelBooking(bookingDeps(ctx), { driverId: ctx.user.id, bookingId: id, reason: body.data.reason }));
  } catch (e) {
    return bookingErrorResponse(e, "cancel");
  }
}
