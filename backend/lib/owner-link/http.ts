import "server-only";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { LinkError } from "./store";

/**
 * Shared bits for the /api/owner-link routes. The link only runs in mock
 * mode: in shared mode both apps read and write Supabase instead, so every
 * route answers 404 there.
 *
 * The owner app runs on its own origin (localhost:3001 in development), so
 * these routes answer CORS requests from localhost and 127.0.0.1 on any
 * port, plus any origin listed in OWNER_APP_ORIGINS (comma separated).
 * Like the rest of mock mode, who is asking is simulated, not authenticated.
 */
export const linkEnabled = () =>
  process.env.NEXT_PUBLIC_APP_MODE !== "shared" &&
  // Anyone who can reach these routes can publish to them, so a production build
  // (a public mock demo, say) keeps them off unless OWNER_LINK=on asks for them.
  (process.env.NODE_ENV !== "production" || process.env.OWNER_LINK === "on");

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** Origins the owner app may call from: localhost on any port, plus OWNER_APP_ORIGINS. Also used by /api/owner. */
export function allowedOrigin(origin: string | null) {
  if (!origin) return null;
  const extra = (process.env.OWNER_APP_ORIGINS ?? "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
  return LOCAL.test(origin) || extra.includes(origin) ? origin : null;
}

function cors(req: Request, res: NextResponse) {
  const origin = allowedOrigin(req.headers.get("origin"));
  if (origin) {
    res.headers.set("Access-Control-Allow-Origin", origin);
    res.headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.headers.set("Access-Control-Allow-Headers", "Content-Type");
    res.headers.set("Access-Control-Max-Age", "600");
    res.headers.append("Vary", "Origin");
  }
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export const linkOk = (req: Request, data: unknown) => cors(req, NextResponse.json(data));
export const linkErr = (req: Request, status: number, message: string) => cors(req, NextResponse.json({ message }, { status }));

export function preflight(req: Request) {
  if (!linkEnabled()) return new NextResponse(null, { status: 404 });
  return cors(req, new NextResponse(null, { status: 204 }));
}

/** 25 MB covers a few listings with their photos inlined. */
const MAX_BODY = 25 * 1024 * 1024;

/** Runs a link route: mode check, cross-site check, body parsing and error mapping. */
export async function handle<T>(req: Request, schema: z.ZodType<T> | null, fn: (body: T) => unknown): Promise<NextResponse> {
  if (!linkEnabled()) return new NextResponse(null, { status: 404 });
  const origin = req.headers.get("origin");
  // Same-origin calls (the driver app) carry this app's origin; anything else must be allowed above.
  const own = origin && new URL(req.url).origin === origin;
  if (origin && !own && !allowedOrigin(origin)) return NextResponse.json({ message: "Origin not allowed" }, { status: 403 });
  let body: T = undefined as T;
  if (schema) {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return linkErr(req, 413, "Too much data in one request.");
    const raw = await req.json().catch(() => undefined);
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return linkErr(req, 422, parsed.error.issues[0]?.message ?? "Invalid request");
    body = parsed.data;
  }
  try {
    return linkOk(req, await fn(body));
  } catch (e) {
    if (e instanceof LinkError) return linkErr(req, e.status, e.message);
    console.error("[owner-link]", e);
    return linkErr(req, 500, "The owner link couldn't do that.");
  }
}
