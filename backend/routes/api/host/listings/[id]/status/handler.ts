import { NextResponse } from "next/server";
import { dbError, jsonError, parseJson } from "@backend/lib/api";
import { ownedListing } from "@backend/lib/listing-api";
import { statusChangeSchema } from "@shared/lib/listing";

/**
 * Host-side status changes: pause/resume a verified listing, withdraw a
 * pending one back to draft, or archive. The database guard enforces which
 * transitions are allowed and blocks archiving with upcoming bookings.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/host/listings/[id]/status">) {
  const o = await ownedListing(req, (await ctx.params).id, 20);
  if (!o.ok) return o.response;
  const body = await parseJson(req, statusChangeSchema);
  if (!body.ok) return body.response;
  if (body.data.status === o.property.status) return NextResponse.json({ ok: true });
  const { error } = await o.supabase.from("properties").update({ status: body.data.status }).eq("id", o.id);
  if (error) {
    if (error.code === "42501") return jsonError(422, "That status change is not allowed for this listing");
    return dbError(error);
  }
  return NextResponse.json({ ok: true, status: body.data.status });
}
