import { handle, preflight } from "@backend/lib/owner-link/http";
import { driverNoteSchema } from "@shared/lib/owner-link/schemas";
import { driverNote } from "@backend/lib/owner-link/store";

/** Driver app (mock mode): a message to the owner, or an issue report, on a booking the link already has. */
export const POST = (req: Request) => handle(req, driverNoteSchema, (body) => driverNote(body));
export const OPTIONS = preflight;
