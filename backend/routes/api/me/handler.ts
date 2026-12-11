import { NextResponse } from "next/server";
import { apiAuth, dbError, jsonError, parseJson, sameOrigin } from "@backend/lib/api";
import { profileUpdateSchema } from "@shared/lib/validation";

export async function GET(req: Request) {
  const a = await apiAuth(req);
  if (!a.ok) return a.response;
  const [{ data: profile, error }, { data: roles }] = await Promise.all([
    a.supabase.from("profiles").select("*").eq("id", a.user.id).single(),
    a.supabase.from("user_roles").select("role"),
  ]);
  if (error) return dbError(error);
  return NextResponse.json({ profile, roles: (roles ?? []).map((r) => r.role) });
}

export async function PATCH(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-site request blocked");
  const a = await apiAuth(req, { limit: 30 });
  if (!a.ok) return a.response;
  const body = await parseJson(req, profileUpdateSchema);
  if (!body.ok) return body.response;
  const { data, error } = await a.supabase.from("profiles").update(body.data).eq("id", a.user.id).select("*").single();
  if (error) return dbError(error);
  return NextResponse.json({ profile: data });
}
