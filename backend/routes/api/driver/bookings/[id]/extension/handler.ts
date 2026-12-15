import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { extendBooking } from "@backend/lib/bookings/flow";
import { bookingDeps, bookingErrorResponse } from "@backend/lib/bookings/http";
import { backendContext, fail, ok } from "@backend/lib/server-db";

const schema = z.object({ new_ends_at: z.iso.datetime({ offset: true }) });

/**
 * Extend a parking session to new_ends_at when the space is still free. The
 * server prices it again (same as /extension/check); the driver pays the
 * extra to the owner in cash, and the owner is told how much more to collect.
 */
export async function POST(req: Request, rc: RouteContext<"/api/driver/bookings/[id]/extension">) {
  const { id } = await rc.params;
  if (!z.uuid().safeParse(id).success) return fail(404, "Booking not found.", "not_found");
  const ctx = await backendContext(req, { limit: 20 });
  if (!ctx.ok) return ctx.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  try {
    return ok(await extendBooking(bookingDeps(ctx), { driverId: ctx.user.id, bookingId: id, newEndsAt: body.data.new_ends_at }));
  } catch (e) {
    return bookingErrorResponse(e, "extend");
  }
}
