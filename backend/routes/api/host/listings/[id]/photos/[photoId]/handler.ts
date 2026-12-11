import { NextResponse } from "next/server";
import { z } from "zod";
import { dbError, jsonError } from "@backend/lib/api";
import { ownedListing } from "@backend/lib/listing-api";

export async function DELETE(req: Request, ctx: RouteContext<"/api/host/listings/[id]/photos/[photoId]">) {
  const { id, photoId } = await ctx.params;
  if (!z.uuid().safeParse(photoId).success) return jsonError(404, "Photo not found");
  const o = await ownedListing(req, id, 40);
  if (!o.ok) return o.response;
  const { data, error } = await o.supabase.from("parking_images").delete().eq("id", photoId).eq("property_id", o.id).select("storage_path");
  if (error) return dbError(error);
  if (!data?.length) return jsonError(404, "Photo not found");
  await o.supabase.storage.from("listing-photos").remove([data[0].storage_path]);
  return NextResponse.json({ ok: true });
}
