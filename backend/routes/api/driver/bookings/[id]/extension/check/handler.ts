import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { checkExtension } from "@backend/lib/bookings/flow";
import { bookingDeps, bookingErrorResponse } from "@backend/lib/bookings/http";
import { backendContext, fail, ok } from "@backend/lib/server-db";

const schema = z.object({ new_ends_at: z.iso.datetime({ offset: true }) });

/**
 * Can this parking session run until new_ends_at, and what does the extra
 * time cost? POST /driver/bookings/:id/extension then extends it; the extra
 * is paid to the owner in cash.
 */
export async function POST(req: Request, rc: RouteContext<"/api/driver/bookings/[id]/extension/check">) {
  const { id } = await rc.params;
  if (!z.uuid().safeParse(id).success) return fail(404, "Booking not found.", "not_found");
  const ctx = await backendContext(req, { limit: 60 });
  if (!ctx.ok) return ctx.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  try {
    return ok(await checkExtension(bookingDeps(ctx), { driverId: ctx.user.id, bookingId: id, newEndsAt: body.data.new_ends_at }));
  } catch (e) {
    return bookingErrorResponse(e, "extension check");
  }
}
