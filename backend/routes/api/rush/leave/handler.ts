import { leaveRoom, RushBackendError } from "@backend/lib/rush/backend";
import { body, err, ok, who } from "@backend/lib/rush/http";

/** Leave the line, or give up a turn that hasn't started a hold. */
export async function POST(req: Request) {
  const b = await body(req);
  const w = await who(req, b.client_id);
  if (!w.ok) return w.response;
  if (typeof b.ticket_id !== "string") return err(422, "ticket_id is required");
  try {
    const t = await leaveRoom(w, b.ticket_id);
    return t ? ok(t) : err(404, "Ticket not found");
  } catch (e) {
    return e instanceof RushBackendError ? err(e.status, e.message) : err(500, "Couldn't leave the line");
  }
}
