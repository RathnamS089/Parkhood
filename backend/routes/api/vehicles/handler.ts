import { NextResponse } from "next/server";
import { apiAuth, dbError, jsonError, parseJson, sameOrigin } from "@backend/lib/api";
import { vehicleSchema, withEv } from "@shared/lib/validation";

export async function GET(req: Request) {
  const a = await apiAuth(req);
  if (!a.ok) return a.response;
  const { data, error } = await a.supabase.from("vehicles").select("*").order("created_at");
  if (error) return dbError(error);
  return NextResponse.json({ vehicles: data });
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-site request blocked");
  const a = await apiAuth(req, { limit: 20 });
  if (!a.ok) return a.response;
  const body = await parseJson(req, vehicleSchema);
  if (!body.ok) return body.response;
  const { count } = await a.supabase.from("vehicles").select("id", { count: "exact", head: true });
  if ((count ?? 0) >= 10) return jsonError(422, "You can save up to 10 vehicles");
  const makeDefault = body.data.is_default || (count ?? 0) === 0;
  if (makeDefault) await a.supabase.from("vehicles").update({ is_default: false }).eq("owner_id", a.user.id);
  const { data, error } = await a.supabase
    .from("vehicles")
    .insert({ ...withEv(body.data), is_default: makeDefault, owner_id: a.user.id })
    .select("*")
    .single();
  if (error) return error.code === "23505" ? jsonError(409, "This vehicle is already saved") : dbError(error);
  return NextResponse.json({ vehicle: data }, { status: 201 });
}
