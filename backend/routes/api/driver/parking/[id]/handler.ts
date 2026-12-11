import { z } from "zod";
import { driverReadContext, loadParkingDetails } from "@backend/lib/driver-parking-data";
import { fail, ok } from "@backend/lib/payments/route-helpers";

/** One published listing for the driver's details page. No exact address. */
export async function GET(req: Request, rc: RouteContext<"/api/driver/parking/[id]">) {
  const { id } = await rc.params;
  if (!z.uuid().safeParse(id).success) return fail(404, "This parking space isn't available any more.", "not_found");
  const a = await driverReadContext(req, 120);
  if (!a.ok) return fail(a.status, a.message);
  try {
    const details = await loadParkingDetails(a.supabase, id);
    return details ? ok(details, { headers: { "cache-control": "private, no-store" } }) : fail(404, "This parking space isn't available any more.", "not_found");
  } catch (e) {
    console.error("[driver parking]", e instanceof Error ? e.message : e);
    return fail(500, "Couldn't load this space. Try again.", "server_error");
  }
}
