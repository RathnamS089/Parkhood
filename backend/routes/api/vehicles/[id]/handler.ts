import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAuth, dbError, jsonError, parseJson, sameOrigin } from "@backend/lib/api";
import { vehicleSchema, withEv } from "@shared/lib/validation";

const idSchema = z.uuid();

export async function PATCH(req: Request, ctx: RouteContext<"/api/vehicles/[id]">) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-site request blocked");
  const { id } = await ctx.params;
  if (!idSchema.safeParse(id).success) return jsonError(404, "Vehicle not found");
  const a = await apiAuth(req, { limit: 30 });
  if (!a.ok) return a.response;
  const body = await parseJson(req, vehicleSchema.partial());
  if (!body.ok) return body.response;
  if (body.data.is_default) await a.supabase.from("vehicles").update({ is_default: false }).eq("owner_id", a.user.id);
  const { data, error } = await a.supabase.from("vehicles").update(withEv(body.data)).eq("id", id).select("*").maybeSingle();
  if (error) return dbError(error);
  if (!data) return jsonError(404, "Vehicle not found");
  return NextResponse.json({ vehicle: data });
}

export async function DELETE(req: Request, ctx: RouteContext<"/api/vehicles/[id]">) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-site request blocked");
  const { id } = await ctx.params;
  if (!idSchema.safeParse(id).success) return jsonError(404, "Vehicle not found");
  const a = await apiAuth(req, { limit: 30 });
  if (!a.ok) return a.response;
  const { data, error } = await a.supabase.from("vehicles").delete().eq("id", id).select("id, is_default");
  if (error) return dbError(error);
  if (!data?.length) return jsonError(404, "Vehicle not found");
  if (data[0].is_default) {
    const { data: next } = await a.supabase.from("vehicles").select("id").order("created_at").limit(1);
    if (next?.[0]) await a.supabase.from("vehicles").update({ is_default: true }).eq("id", next[0].id);
  }
  return NextResponse.json({ ok: true });
}
