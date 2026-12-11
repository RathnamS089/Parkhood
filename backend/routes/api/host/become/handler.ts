import { NextResponse } from "next/server";
import { apiAuth, dbError, jsonError, sameOrigin } from "@backend/lib/api";

/** Self-service host signup: adds the host role. Listing publication still needs admin verification. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "Cross-site request blocked");
  const a = await apiAuth(req, { limit: 10 });
  if (!a.ok) return a.response;
  const { error } = await a.supabase.rpc("become_host");
  if (error) return dbError(error);
  const { error: modeErr } = await a.supabase.rpc("set_active_mode", { p_mode: "host" });
  if (modeErr) return dbError(modeErr);
  const { data: cfg } = await a.supabase.from("platform_config").select("value").eq("key", "terms_version").single();
  await a.supabase.from("consent_records").insert({
    user_id: a.user.id,
    consent_type: "host_agreement",
    version: String(cfg?.value ?? "unknown"),
    granted: true,
  });
  return NextResponse.json({ ok: true });
}
