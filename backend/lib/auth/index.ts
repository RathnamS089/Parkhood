import "server-only";
import { cache } from "react";
import { redirect, notFound } from "next/navigation";
import { createClient } from "@backend/lib/supabase/server";
import { supabaseConfigured } from "@shared/lib/env";
import type { AppRole, Profile } from "@shared/types/db";

export interface SessionContext {
  userId: string;
  email: string | null;
  profile: Profile;
  roles: AppRole[];
}

/** Current user + profile + roles, or null. Memoised per request. */
export const getSession = cache(async (): Promise<SessionContext | null> => {
  if (!supabaseConfigured) return null;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const [{ data: profile }, { data: roles }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", auth.user.id).single<Profile>(),
    supabase.from("user_roles").select("role"),
  ]);
  if (!profile) return null;
  return {
    userId: auth.user.id,
    email: auth.user.email ?? null,
    profile,
    roles: (roles ?? []).map((r: { role: AppRole }) => r.role),
  };
});

export async function requireSession(next?: string): Promise<SessionContext> {
  const s = await getSession();
  if (!s) redirect(`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  return s;
}

/** Signed in AND has accepted current terms + finished driver onboarding. */
export async function requireOnboarded(next?: string): Promise<SessionContext> {
  const s = await requireSession(next);
  if (!s.profile.terms_accepted_at || !s.profile.driver_onboarded_at) redirect("/onboarding");
  return s;
}

/** Onboarded AND holds the host role; anyone else is sent to "Become a host". */
export async function requireHost(next = "/host"): Promise<SessionContext> {
  const s = await requireOnboarded(next);
  if (!s.roles.includes("host")) redirect("/host/start");
  return s;
}

export async function requireAdmin(): Promise<SessionContext> {
  const s = await requireSession("/admin");
  if (!s.roles.includes("admin")) notFound();
  return s;
}

/** Only allow same-site relative redirects (prevents open redirects). */
export function safeNext(next: string | null | undefined, fallback = "/"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
