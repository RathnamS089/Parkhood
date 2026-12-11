import { NextResponse } from "next/server";
import { dbError, parseJson } from "@backend/lib/api";
import { ownedListing } from "@backend/lib/listing-api";
import { exceptionSchema } from "@shared/lib/listing";

/**
 * Block time off (or open extra time). Blocking time that a live booking
 * holds is refused by the database with a message naming the booking.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/host/listings/[id]/exceptions">) {
  const o = await ownedListing(req, (await ctx.params).id, 30);
  if (!o.ok) return o.response;
  const body = await parseJson(req, exceptionSchema);
  if (!body.ok) return body.response;
  const { data, error } = await o.supabase
    .from("availability_exceptions")
    .insert({ property_id: o.id, kind: body.data.kind, during: `[${body.data.starts_at},${body.data.ends_at})`, reason: body.data.reason ?? null })
    .select("id, kind, during, reason").single();
  if (error) return dbError(error);
  return NextResponse.json({ exception: data }, { status: 201 });
}
