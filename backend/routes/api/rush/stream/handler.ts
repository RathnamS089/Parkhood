import { roomSnapshot, subscribeRoom, touchTicket, validDay } from "@backend/lib/rush/backend";
import { dateStr, err, eventStream, isShared, parkingId, who } from "@backend/lib/rush/http";

/**
 * Live updates for one space and day as Server-Sent Events: slot states
 * (free / held / booked), the caller's place in line and their hold. Pushed
 * on every change in mock mode; polled from Postgres every 1.5 s in shared mode.
 * An open stream also keeps a waiting driver's place in line.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const w = await who(req, q.get("client_id"));
  if (!w.ok) return w.response;
  const p = parkingId.safeParse(q.get("parking_id")), d = dateStr.safeParse(q.get("date"));
  if (!p.success || !d.success || !validDay(d.data)) return err(422, "parking_id and date (YYYY-MM-DD) are required");
  const ticketId = q.get("ticket_id");
  return eventStream(req, () => roomSnapshot(w, p.data, d.data, ticketId), {
    subscribe: (notify) => subscribeRoom(w, p.data, d.data, notify),
    everyMs: isShared ? 1500 : 2000,
    throttleMs: 200,
    onTick: () => touchTicket(w, ticketId),
  });
}
