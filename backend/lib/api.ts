import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@backend/lib/supabase/server";
import { supabaseConfigured } from "@shared/lib/env";
import { rateLimit } from "@backend/lib/rate-limit";

export function jsonError(status: number, message: string, details?: unknown) {
  return NextResponse.json({ error: { message, details } }, { status });
}

export async function parseJson<T extends z.ZodType>(req: Request, schema: T) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return { ok: false as const, response: jsonError(400, "Request body must be JSON") };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return { ok: false as const, response: jsonError(422, "Invalid input", z.flattenError(parsed.error).fieldErrors) };
  }
  return { ok: true as const, data: parsed.data as z.infer<T> };
}

/** Authenticated API context: user-scoped Supabase client (RLS) + user id. */
export async function apiAuth(req: Request, opts: { limit?: number } = {}) {
  if (!supabaseConfigured) return { ok: false as const, response: jsonError(503, "Supabase is not configured") };
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { ok: false as const, response: jsonError(401, "Sign in required") };
  const rl = rateLimit(`${data.user.id}:${new URL(req.url).pathname}`, opts.limit ?? 60);
  if (!rl.ok) return { ok: false as const, response: jsonError(429, "Too many requests, slow down a little") };
  return { ok: true as const, supabase, user: data.user };
}

/** Same-origin check for state-changing requests (CSRF defence in depth). */
export function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return true; // non-browser clients
  return origin === new URL(req.url).origin;
}

export function dbError(error: { message: string; code?: string } | null) {
  if (!error) return jsonError(500, "Unexpected error");
  if (error.code === "42501") return jsonError(403, error.message);
  if (error.code === "23505") return jsonError(409, "That already exists");
  if (error.code === "23514" || error.code === "22P02") return jsonError(422, error.message);
  console.error("[db]", error);
  return jsonError(500, "Something went wrong on our side");
}
