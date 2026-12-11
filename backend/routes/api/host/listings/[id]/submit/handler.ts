import { NextResponse } from "next/server";
import { dbError, parseJson } from "@backend/lib/api";
import { ownedListing } from "@backend/lib/listing-api";
import { submitSchema } from "@shared/lib/listing";

/** Send a complete listing for admin verification (see public.submit_listing). */
export async function POST(req: Request, ctx: RouteContext<"/api/host/listings/[id]/submit">) {
  const o = await ownedListing(req, (await ctx.params).id, 10);
  if (!o.ok) return o.response;
  const body = await parseJson(req, submitSchema);
  if (!body.ok) return body.response;
  const { error } = await o.supabase.rpc("submit_listing", {
    p_property_id: o.id, p_document_paths: body.data.document_paths, p_notes: body.data.notes ?? null,
  });
  if (error) return dbError(error);
  return NextResponse.json({ ok: true, status: "pending_verification" });
}
