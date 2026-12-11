import { NextResponse } from "next/server";
import { z } from "zod";
import { dbError, jsonError } from "@backend/lib/api";
import { ownedListing } from "@backend/lib/listing-api";

export async function DELETE(req: Request, ctx: RouteContext<"/api/host/listings/[id]/exceptions/[exId]">) {
  const { id, exId } = await ctx.params;
  if (!z.uuid().safeParse(exId).success) return jsonError(404, "Not found");
  const o = await ownedListing(req, id, 30);
  if (!o.ok) return o.response;
  const { data, error } = await o.supabase.from("availability_exceptions").delete().eq("id", exId).eq("property_id", o.id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return jsonError(404, "Not found");
  return NextResponse.json({ ok: true });
}
