import { NextResponse } from "next/server";
import { apiAuth, dbError, jsonError, sameOrigin } from "@backend/lib/api";

/** Start a new draft listing. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-site request blocked");
  const a = await apiAuth(req, { limit: 10 });
  if (!a.ok) return a.response;
  const { count } = await a.supabase
    .from("properties").select("id", { count: "exact", head: true })
    .eq("host_id", a.user.id).eq("status", "draft");
  if ((count ?? 0) >= 5) return jsonError(422, "Finish or delete one of your 5 drafts first");
  const { data, error } = await a.supabase
    .from("properties").insert({ host_id: a.user.id }).select("id").single();
  if (error) return error.code === "42501" ? jsonError(403, "Become a host first") : dbError(error);
  return NextResponse.json({ id: data.id }, { status: 201 });
}
