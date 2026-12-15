import { ownerCaller, ownerFail, ownerOk, ownerPreflight } from "@backend/lib/owner/http";
import { rateLimit } from "@backend/lib/rate-limit";

/**
 * Who is signed in to the owner app, and whether they may host. The owner app
 * asks this after every sign-in (email, Google through Firebase, or a session
 * it already had) instead of trusting anything stored in the browser.
 *   GET  -> { user, roles, host, verification, suspended }
 *   POST -> turns on hosting for this account (the host role and a hosts row),
 *           the same as "Become a host" in the driver app; returns the GET body.
 * Bare JSON, like the rest of /api/owner.
 */

async function describe(req: Request) {
  const caller = await ownerCaller(req);
  if (!caller.ok) return caller;
  const { user, supabase } = caller.who;
  const [{ data: profile }, { data: roles }, { data: host }] = await Promise.all([
    supabase.from("profiles").select("full_name, phone, avatar_url, suspended_at").eq("id", user.id).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", user.id),
    supabase.from("hosts").select("verification_status").eq("user_id", user.id).maybeSingle(),
  ]);
  const roleList = (roles ?? []).map((r: { role: string }) => r.role);
  return {
    ok: true as const,
    caller,
    body: {
      user: {
        id: user.id,
        email: user.email ?? null,
        name: (profile?.full_name as string | null) ?? (user.user_metadata?.full_name as string | undefined) ?? null,
        phone: (profile?.phone as string | null) ?? null,
        avatarUrl: (profile?.avatar_url as string | null) ?? null,
      },
      roles: roleList,
      host: Boolean(host) && roleList.includes("host"),
      verification: (host?.verification_status as string | undefined) ?? "not_started",
      suspended: Boolean(profile?.suspended_at),
    },
  };
}

export async function GET(req: Request) {
  const d = await describe(req);
  if (!d.ok) return d.response;
  return ownerOk(req, d.body);
}

export async function POST(req: Request) {
  const d = await describe(req);
  if (!d.ok) return d.response;
  const { user, supabase } = d.caller.who;
  if (!rateLimit(`${user.id}:owner-session-post`, 10).ok) return ownerFail(req, 429, "Too many requests, slow down a little", "rate_limited");
  if (d.body.suspended) return ownerFail(req, 403, "This account is suspended. Contact ParkFee support to appeal.", "forbidden");
  if (d.body.host) return ownerOk(req, d.body);
  const { error } = await supabase.rpc("become_host");
  if (error) {
    console.error("[owner] become_host", error);
    return ownerFail(req, 500, "Hosting couldn't be turned on. Try again.");
  }
  const { data: cfg } = await supabase.from("platform_config").select("value").eq("key", "terms_version").maybeSingle();
  await supabase.from("consent_records").insert({ user_id: user.id, consent_type: "host_agreement", version: String(cfg?.value ?? "unknown"), granted: true });
  const again = await describe(req);
  return again.ok ? ownerOk(req, again.body) : again.response;
}

export const OPTIONS = ownerPreflight;
