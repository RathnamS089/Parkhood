import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAuth, dbError, jsonError, parseJson, sameOrigin } from "@backend/lib/api";
import { reviewSchema } from "@shared/lib/listing";

/** Approve or reject a listing awaiting verification (public.review_listing checks admin). */
export async function POST(req: Request, ctx: RouteContext<"/api/admin/listings/[id]/review">) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-site request blocked");
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError(404, "Listing not found");
  const a = await apiAuth(req, { limit: 60 });
  if (!a.ok) return a.response;
  const body = await parseJson(req, reviewSchema);
  if (!body.ok) return body.response;
  const { error } = await a.supabase.rpc("review_listing", { p_property_id: id, p_approve: body.data.approve, p_notes: body.data.notes ?? null });
  if (error) return dbError(error);
  return NextResponse.json({ ok: true });
}
