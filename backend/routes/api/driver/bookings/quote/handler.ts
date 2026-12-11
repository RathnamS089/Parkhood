import { z } from "zod";
import { parseJson } from "@backend/lib/api";
import { quoteBooking } from "@backend/lib/bookings/flow";
import { bookingErrorResponse, quoteContext } from "@backend/lib/bookings/http";
import { ok } from "@backend/lib/payments/route-helpers";

const schema = z.object({
  parking_id: z.uuid(),
  starts_at: z.iso.datetime({ offset: true }),
  ends_at: z.iso.datetime({ offset: true }),
});

/** Server price for a window: parking fee, platform fee and GST (source "backend"). */
export async function POST(req: Request) {
  const ctx = await quoteContext(req);
  if (!ctx.ok) return ctx.response;
  const body = await parseJson(req, schema);
  if (!body.ok) return body.response;
  try {
    return ok(await quoteBooking(ctx.db, { parkingId: body.data.parking_id, startsAt: body.data.starts_at, endsAt: body.data.ends_at }));
  } catch (e) {
    return bookingErrorResponse(e, "quote");
  }
}
