import { handle } from "@backend/lib/owner-link/http";
import { driverPushSchema } from "@shared/lib/owner-link/schemas";
import { driverSync } from "@backend/lib/owner-link/store";

/**
 * Driver app (mock mode): send this browser's bookings on host spaces,
 * get back the host spaces and the owner's actions on those bookings.
 * Body: DriverPush. Returns DriverView.
 */
export const POST = (req: Request) => handle(req, driverPushSchema, (body) => driverSync(body));
