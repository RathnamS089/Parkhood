import { NextResponse } from "next/server";
import { dbError, jsonError, parseJson } from "@backend/lib/api";
import { ownedListing } from "@backend/lib/listing-api";
import { photoCreateSchema } from "@shared/lib/listing";

/**
 * Register a photo the browser has already uploaded to the public
 * listing-photos bucket under <user_id>/<listing_id>/.
 */
export async function POST(req: Request, ctx: RouteContext<"/api/host/listings/[id]/photos">) {
  const o = await ownedListing(req, (await ctx.params).id, 40);
  if (!o.ok) return o.response;
  const body = await parseJson(req, photoCreateSchema);
  if (!body.ok) return body.response;
  const prefix = `${o.user.id}/${o.id}/`;
  if (!body.data.storage_path.startsWith(prefix) || body.data.storage_path.includes("..")) {
    return jsonError(422, "Photo must be uploaded to this listing's folder");
  }
  const { count } = await o.supabase.from("parking_images").select("id", { count: "exact", head: true }).eq("property_id", o.id);
  if ((count ?? 0) >= 12) return jsonError(422, "Up to 12 photos per listing");
  const { data, error } = await o.supabase
    .from("parking_images")
    .insert({ property_id: o.id, storage_path: body.data.storage_path, kind: body.data.kind, caption: body.data.caption ?? null, sort_order: count ?? 0 })
    .select("*").single();
  if (error) return dbError(error);
  return NextResponse.json({ image: data }, { status: 201 });
}
