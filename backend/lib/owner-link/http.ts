import "server-only";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { LinkError } from "./store";

/**
 * Shared bits for the /api/owner-link routes: in mock mode, Host mode and the
 * driver side keep their demo data in the browser, and this small server
 * store carries live spaces and bookings between the two, also across
 * browsers and devices. In shared mode both read and write Supabase instead,
 * so every route answers 404 there. Same origin only. Like the rest of mock
 * mode, who is asking is simulated, not authenticated.
 */
export const linkEnabled = () =>
  process.env.NEXT_PUBLIC_APP_MODE !== "shared" &&
  // Anyone who can reach these routes can publish to them, so a production build
  // (a public mock demo, say) keeps them off unless OWNER_LINK=on asks for them.
  (process.env.NODE_ENV !== "production" || process.env.OWNER_LINK === "on");

const noStore = (res: NextResponse) => {
  res.headers.set("Cache-Control", "no-store");
  return res;
};

export const linkOk = (data: unknown) => noStore(NextResponse.json(data));
export const linkErr = (status: number, message: string) => noStore(NextResponse.json({ message }, { status }));

/** 25 MB covers a few listings with their photos inlined. */
const MAX_BODY = 25 * 1024 * 1024;

/** Runs a link route: mode check, cross-site check, body parsing and error mapping. */
export async function handle<T>(req: Request, schema: z.ZodType<T> | null, fn: (body: T) => unknown): Promise<NextResponse> {
  if (!linkEnabled()) return new NextResponse(null, { status: 404 });
  const origin = req.headers.get("origin");
  if (origin && new URL(req.url).origin !== origin) return linkErr(403, "Origin not allowed");
  let body: T = undefined as T;
  if (schema) {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return linkErr(413, "Too much data in one request.");
    const raw = await req.json().catch(() => undefined);
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return linkErr(422, parsed.error.issues[0]?.message ?? "Invalid request");
    body = parsed.data;
  }
  try {
    return linkOk(await fn(body));
  } catch (e) {
    if (e instanceof LinkError) return linkErr(e.status, e.message);
    console.error("[owner-link]", e);
    return linkErr(500, "The owner link couldn't do that.");
  }
}
