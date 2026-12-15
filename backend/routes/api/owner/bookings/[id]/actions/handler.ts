import { z } from "zod";
import { answerRequest } from "@backend/lib/owner/flow";
import { ownerContext, ownerError, ownerFail, ownerOk, ownerPreflight } from "@backend/lib/owner/http";

const schema = z.object({
  action: z.enum(["approve", "reject", "check_in", "depart", "approve_extension", "reject_extension", "cancel"]),
  reason: z.string().max(500).optional(),
  details: z.string().max(1000).optional(),
});

/**
 * The owner answers a paid booking request: `approve` confirms it, `reject`
 * declines it and refunds the driver in full. Returns the booking as the
 * owner app shows it. The other owner-app actions (check-in with the
 * driver's code, departure, cancel) aren't built for shared mode yet.
 */
export async function POST(req: Request, rc: RouteContext<"/api/owner/bookings/[id]/actions">) {
  const { id } = await rc.params;
  if (!z.uuid().safeParse(id).success) return ownerFail(req, 404, "This booking could not be found.", "not_found");
  const ctx = await ownerContext(req, { limit: 20 });
  if (!ctx.ok) return ctx.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return ownerFail(req, 422, "Choose accept or decline.", "validation");
  const { action, reason, details } = parsed.data;
  if (action !== "approve" && action !== "reject") {
    return ownerFail(req, 501, "Only accepting and declining requests works with the shared backend so far.", "not_built");
  }
  try {
    const booking = await answerRequest(ctx, {
      hostId: ctx.hostId, bookingId: id, accept: action === "approve",
      reason: [reason?.trim(), details?.trim()].filter(Boolean).join(": ") || null,
    });
    return ownerOk(req, booking);
  } catch (e) {
    return ownerError(req, e, "answer");
  }
}
export const OPTIONS = ownerPreflight;
