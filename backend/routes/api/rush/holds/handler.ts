import { rushRuntime } from "@backend/lib/rush/server";
import { body, err, holdError, isShared, ok, parkingId, who } from "@backend/lib/rush/http";

/**
 * MOCK backend: hold a time for a few minutes while the driver pays, like a
 * cinema seat. Refused (409 "taken") if any part overlaps someone else's
 * hold or booking, or (409 "queue") while the driver is still in line.
 * In shared mode the hold is the booking itself: POST /driver/bookings
 * (Postgres function booking_hold_create).
 */
export async function POST(req: Request) {
  if (isShared) return err(404, "In shared mode, holds are created by POST /driver/bookings");
  const b = await body(req);
  const w = await who(req, b.client_id);
  if (!w.ok) return w.response;
  const p = parkingId.safeParse(b.parking_id);
  const start = Date.parse(String(b.starts_at)), end = Date.parse(String(b.ends_at));
  if (!p.success || Number.isNaN(start) || Number.isNaN(end)) return err(422, "parking_id, starts_at and ends_at are required");
  const r = rushRuntime().engine.hold({ ticketId: typeof b.ticket_id === "string" ? b.ticket_id : null, userId: w.userId, parkingId: p.data, start, end });
  return r.ok ? ok({ hold: r.hold, ticket: r.ticket }) : holdError(r);
}
