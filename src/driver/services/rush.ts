/**
 * rushService: the waiting room, live slot status and short holds for busy
 * spaces (see src/lib/rush). Always talks to this app's /api/rush routes:
 * in mock mode they run the in-process rush engine and tell browsers apart by
 * a random device id; in shared mode they use the signed-in user and Postgres.
 *
 * Deliberately doesn't use http.ts: rush timestamps come as "ms left" so a
 * wrong device clock (or a test's fake clock) never breaks a countdown.
 */
import type { HoldView, RushDemoConfig, RushDemoReport, RushSnapshot, TicketView } from "@/lib/rush/types";
import { ServiceError } from "./errors";
import { kv } from "./storage";

const DEVICE_KEY = "parkfee.rush.device";

/** False in unit tests and on the server: there is no rush server to talk to. */
export const rushEnabled = () =>
  typeof window !== "undefined" && typeof fetch === "function" && !(typeof process !== "undefined" && (process.env.VITEST || process.env.NODE_ENV === "test"));

export function rushClientId() {
  const store = kv();
  let id = store.get(DEVICE_KEY);
  if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
    id = (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, "");
    store.set(DEVICE_KEY, id);
  }
  return id;
}

export interface RushErrorDetails { code?: string; slots?: number[]; blocker?: "held" | "booked" | "closed"; ticket?: TicketView }

async function call<T>(path: string, init: { method?: "GET" | "POST"; body?: Record<string, unknown>; query?: Record<string, string | null | undefined> } = {}): Promise<T> {
  const url = new URL(`/api/rush${path}`, window.location.origin);
  const client_id = rushClientId();
  if ((init.method ?? "GET") === "GET") url.searchParams.set("client_id", client_id);
  for (const [k, v] of Object.entries(init.query ?? {})) if (v) url.searchParams.set(k, v);
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? "GET",
      headers: { Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}) },
      body: init.method === "POST" ? JSON.stringify({ client_id, ...init.body }) : undefined,
      credentials: "include",
      cache: "no-store",
    });
  } catch {
    throw new ServiceError("You seem to be offline. Check your connection and try again.", "network", 0);
  }
  const json = (await res.json().catch(() => null)) as { data?: T; error?: { message?: string; code?: string; details?: Record<string, unknown> } } | null;
  if (!res.ok) {
    const code = res.status === 409 ? "conflict" : res.status === 404 ? "not_found" : res.status === 422 ? "validation" : res.status === 401 ? "unauthenticated" : "unavailable";
    throw new ServiceError(json?.error?.message ?? `Request failed (${res.status})`, code, res.status, { code: json?.error?.code, ...(json?.error?.details ?? {}) } satisfies RushErrorDetails);
  }
  return json?.data as T;
}

export const rushService = {
  enter: (parkingId: string, date: string) => call<TicketView>("/enter", { method: "POST", body: { parking_id: parkingId, date } }),
  leave: (ticketId: string) => call<TicketView>("/leave", { method: "POST", body: { ticket_id: ticketId } }),
  snapshot: (parkingId: string, date: string, ticketId?: string | null) => call<RushSnapshot>("/snapshot", { query: { parking_id: parkingId, date, ticket_id: ticketId } }),
  hold: (input: { ticketId?: string | null; parkingId: string; starts_at: string; ends_at: string }) =>
    call<{ hold: HoldView; ticket: TicketView }>("/holds", { method: "POST", body: { ticket_id: input.ticketId ?? null, parking_id: input.parkingId, starts_at: input.starts_at, ends_at: input.ends_at } }),
  confirm: (holdId: string) => call<{ hold: HoldView; ticket: TicketView }>(`/holds/${encodeURIComponent(holdId)}/confirm`, { method: "POST" }),
  release: (holdId: string) => call<{ hold: HoldView; ticket: TicketView }>(`/holds/${encodeURIComponent(holdId)}/release`, { method: "POST" }),

  /**
   * Live updates (Server-Sent Events). Falls back to polling every 2 s where
   * EventSource isn't available. Returns an unsubscribe function.
   */
  subscribe(parkingId: string, date: string, ticketId: string | null, onSnapshot: (s: RushSnapshot) => void, onStatus?: (live: boolean) => void) {
    const q = new URLSearchParams({ parking_id: parkingId, date, client_id: rushClientId(), ...(ticketId ? { ticket_id: ticketId } : {}) });
    if (typeof EventSource === "undefined") {
      let stop = false;
      const poll = async () => {
        while (!stop) {
          try { onSnapshot(await rushService.snapshot(parkingId, date, ticketId)); onStatus?.(true); } catch { onStatus?.(false); }
          await new Promise((r) => setTimeout(r, 2000));
        }
      };
      void poll();
      return () => { stop = true; };
    }
    const es = new EventSource(`/api/rush/stream?${q}`);
    es.addEventListener("snapshot", (e) => {
      try { onSnapshot(JSON.parse((e as MessageEvent<string>).data) as RushSnapshot); onStatus?.(true); } catch { /* ignore a bad frame */ }
    });
    es.onerror = () => onStatus?.(false);
    return () => es.close();
  },

  demo: {
    report: () => call<RushDemoReport>("/demo"),
    start: (config: Partial<RushDemoConfig> & { parking_id: string }) => call<RushDemoReport>("/demo", { method: "POST", body: { action: "start", config } }),
    stop: () => call<RushDemoReport>("/demo", { method: "POST", body: { action: "stop" } }),
    reset: () => call<RushDemoReport>("/demo", { method: "POST", body: { action: "reset" } }),
    subscribe(onReport: (r: RushDemoReport) => void) {
      const es = new EventSource("/api/rush/demo/stream");
      es.addEventListener("snapshot", (e) => {
        try { onReport(JSON.parse((e as MessageEvent<string>).data) as RushDemoReport); } catch { /* ignore */ }
      });
      return () => es.close();
    },
  },
};

export function rushDetails(e: unknown): RushErrorDetails {
  return e instanceof ServiceError && e.details && typeof e.details === "object" ? (e.details as RushErrorDetails) : {};
}
