import { z } from "zod";
import { dbFail } from "@backend/lib/owner/listings";
import { ownerContext, ownerError, ownerFail, ownerOk, ownerPreflight } from "@backend/lib/owner/http";

const schema = z.object({ message: z.string().trim().min(5).max(4000), bookingId: z.uuid().optional() });

/** A message to ParkFee support (a support ticket), optionally about one of the owner's bookings. */
export async function POST(req: Request) {
  const ctx = await ownerContext(req, { limit: 5 });
  if (!ctx.ok) return ctx.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return ownerFail(req, 422, "Write at least a few words so support can help.", "validation");
  const { message, bookingId } = parsed.data;
  try {
    if (bookingId) {
      const { data } = await ctx.supabase.from("bookings").select("id").eq("id", bookingId).eq("host_id", ctx.hostId).maybeSingle();
      if (!data) return ownerFail(req, 404, "This booking could not be found.", "not_found");
    }
    const firstLine = message.split("\n")[0].trim();
    const subject = (firstLine.length > 3 ? firstLine : "Message from the owner app").slice(0, 150);
    const { data: ticket, error } = await ctx.supabase.from("support_tickets")
      .insert({ user_id: ctx.hostId, booking_id: bookingId ?? null, category: bookingId ? "booking" : "listing", subject })
      .select("id").single();
    if (error) throw dbFail(error);
    const { error: e2 } = await ctx.supabase.from("support_messages").insert({ ticket_id: ticket.id, author_id: ctx.hostId, body: message });
    if (e2) throw dbFail(e2);
    return ownerOk(req, undefined);
  } catch (e) {
    return ownerError(req, e, "support");
  }
}
export const OPTIONS = ownerPreflight;
