import { enterRoom, RushBackendError, validDay } from "@backend/lib/rush/backend";
import { body, dateStr, err, ok, parkingId, who } from "@backend/lib/rush/http";

/** Join the line for a space and day (idempotent: a reload keeps your place). */
export async function POST(req: Request) {
  const b = await body(req);
  const w = await who(req, b.client_id);
  if (!w.ok) return w.response;
  const p = parkingId.safeParse(b.parking_id), d = dateStr.safeParse(b.date);
  if (!p.success || !d.success || !validDay(d.data)) return err(422, "parking_id and date (YYYY-MM-DD) are required");
  try {
    return ok(await enterRoom(w, p.data, d.data));
  } catch (e) {
    return e instanceof RushBackendError ? err(e.status, e.message) : err(500, "Couldn't join the line");
  }
}
