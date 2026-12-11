import { RushBackendError, roomSnapshot, validDay } from "@backend/lib/rush/backend";
import { dateStr, err, ok, parkingId, who } from "@backend/lib/rush/http";

/** Live slot states for a space and day, plus the caller's ticket and hold. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const w = await who(req, q.get("client_id"));
  if (!w.ok) return w.response;
  const p = parkingId.safeParse(q.get("parking_id")), d = dateStr.safeParse(q.get("date"));
  if (!p.success || !d.success || !validDay(d.data)) return err(422, "parking_id and date (YYYY-MM-DD) are required");
  try {
    return ok(await roomSnapshot(w, p.data, d.data, q.get("ticket_id"), q.get("include_base") === "1"));
  } catch (e) {
    return e instanceof RushBackendError ? err(e.status, e.message) : err(500, "Couldn't load live availability");
  }
}
