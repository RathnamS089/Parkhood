import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAuth, jsonError, sameOrigin } from "@backend/lib/api";
import type { createClient } from "@backend/lib/supabase/server";
import type { HoldResult } from "./engine";

/**
 * Shared bits for the /api/rush routes.
 * - Mock mode (default): the in-process rush engine. Drivers are told apart
 *   by a random per-browser id (`client_id`), like the rest of mock mode:
 *   simulated, not authenticated.
 * - Shared mode: the signed-in Supabase user, and the line lives in Postgres.
 */
export const isShared = process.env.NEXT_PUBLIC_APP_MODE === "shared";

export const clientId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "Invalid client id");
export const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
export const parkingId = z.string().min(1).max(64);

export function ok(data: unknown, init?: ResponseInit) {
  return NextResponse.json({ data, server_now: new Date().toISOString() }, init);
}

export function err(status: number, message: string, code?: string, details?: unknown) {
  return NextResponse.json({ error: { message, code, details }, server_now: new Date().toISOString() }, { status });
}

export function holdError(r: Exclude<HoldResult, { ok: true }>) {
  if (r.code === "taken") return err(409, r.message, "taken", { slots: r.slots, blocker: r.blocker });
  if (r.code === "queue") return err(409, r.message, "queue", { ticket: r.ticket });
  if (r.code === "not_found") return err(404, r.message, "not_found");
  if (r.code === "invalid") return err(422, r.message, "invalid");
  return err(409, r.message, r.code);
}

/** Who is asking: the mock client id, or the signed-in user in shared mode. */
export type Who = { ok: true; userId: string; supabase?: Awaited<ReturnType<typeof createClient>> };

export async function who(req: Request, rawClientId: unknown): Promise<Who | { ok: false; response: Response }> {
  if (req.method !== "GET" && !sameOrigin(req)) return { ok: false, response: jsonError(403, "Cross-site request blocked") };
  if (isShared) {
    const a = await apiAuth(req, { limit: 240 });
    if (!a.ok) return a;
    return { ok: true, userId: a.user.id, supabase: a.supabase };
  }
  const c = clientId.safeParse(rawClientId);
  if (!c.success) return { ok: false, response: err(422, "Missing or invalid client_id") };
  return { ok: true, userId: `client:${c.data}` };
}

export async function body(req: Request) {
  try {
    return (await req.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * Server-Sent Events: sends `produce()` now, whenever `subscribe` signals a
 * change (at most every `throttleMs`), and every `everyMs` regardless.
 * Ends when the browser disconnects.
 */
export function eventStream(req: Request, produce: () => unknown | Promise<unknown>, opts: { subscribe?: (notify: () => void) => () => void; everyMs?: number; throttleMs?: number; onTick?: () => void } = {}) {
  const enc = new TextEncoder();
  let closed = false;
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let last = 0;
      let pending: ReturnType<typeof setTimeout> | null = null;
      const send = async () => {
        if (closed) return;
        last = Date.now();
        try {
          const data = await produce();
          if (!closed) controller.enqueue(enc.encode(`event: snapshot\ndata: ${JSON.stringify(data)}\n\n`));
        } catch (e) {
          if (!closed) controller.enqueue(enc.encode(`event: problem\ndata: ${JSON.stringify({ message: e instanceof Error ? e.message : "error" })}\n\n`));
        }
      };
      const schedule = () => {
        if (pending || closed) return;
        const wait = Math.max(0, (opts.throttleMs ?? 250) - (Date.now() - last));
        pending = setTimeout(() => { pending = null; void send(); }, wait);
      };
      const unsubscribe = opts.subscribe?.(schedule) ?? (() => {});
      const timer = setInterval(() => { opts.onTick?.(); void send(); }, opts.everyMs ?? 2000);
      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(timer);
        if (pending) clearTimeout(pending);
        unsubscribe();
        try { controller.close(); } catch { /* already closed */ }
      };
      req.signal.addEventListener("abort", cleanup);
      controller.enqueue(enc.encode("retry: 2000\n\n"));
      void send();
    },
    cancel() {
      cleanup();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" },
  });
}
