import { z } from "zod";
import { setOwnerListingStatus } from "@backend/lib/owner/listings";
import { ownerContext, ownerError, ownerFail, ownerOk, ownerPreflight } from "@backend/lib/owner/http";

const schema = z.object({ status: z.enum(["live", "paused", "archived"]) });

/** Pause, resume (approved spaces only) or archive (not while drivers have upcoming bookings). Returns the Listing. */
export async function POST(req: Request, rc: RouteContext<"/api/owner/parking/[id]/status">) {
  const { id } = await rc.params;
  const ctx = await ownerContext(req, { limit: 20 });
  if (!ctx.ok) return ctx.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return ownerFail(req, 422, "Choose live, paused or archived.", "validation");
  try {
    return ownerOk(req, await setOwnerListingStatus(ctx.supabase, ctx.hostId, id, parsed.data.status));
  } catch (e) {
    return ownerError(req, e, "status");
  }
}
export const OPTIONS = ownerPreflight;
