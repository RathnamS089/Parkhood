import type { z } from "zod";
import { API_BASE_URL } from "@shared/driver/config";
import { syncServerClock } from "@shared/driver/lib/time";
import { ServiceError } from "./errors";

/**
 * Shared-backend adapter. Every call:
 * - sends the Supabase access token as a Bearer token (the backend checks the
 *   driver role itself; nothing here is trusted as authorisation)
 * - parses `{ data, server_now }` envelopes and syncs the server clock
 * - turns non-2xx responses into ServiceError with the backend's message
 * See docs/driver-api-contract.md.
 */
type TokenProvider = () => Promise<string | null>;
let tokenProvider: TokenProvider = async () => null;
export function setTokenProvider(fn: TokenProvider) {
  tokenProvider = fn;
}

const CODE_BY_STATUS: Record<number, ServiceError["code"]> = { 401: "unauthenticated", 403: "forbidden", 404: "not_found", 409: "conflict", 422: "validation" };

export async function request<T>(
  path: string,
  init: { method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown; query?: Record<string, string | number | boolean | undefined | null>; schema?: z.ZodType<T>; idempotencyKey?: string } = {},
): Promise<T> {
  const url = new URL(`${API_BASE_URL}${path}`, typeof window === "undefined" ? "http://localhost" : window.location.origin);
  for (const [k, v] of Object.entries(init.query ?? {})) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  const token = await tokenProvider();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;

  let res: Response;
  try {
    res = await fetch(url, { method: init.method ?? "GET", headers, body: init.body === undefined ? undefined : JSON.stringify(init.body), credentials: "include" });
  } catch {
    throw new ServiceError("You seem to be offline. Check your connection and try again.", "network", 0);
  }
  const json = (await res.json().catch(() => null)) as { data?: unknown; server_now?: string; error?: { message?: string; code?: string; details?: unknown } } | null;
  if (json?.server_now) syncServerClock(json.server_now);
  if (!res.ok) {
    throw new ServiceError(json?.error?.message ?? `Request failed (${res.status})`, CODE_BY_STATUS[res.status] ?? (res.status >= 500 ? "unavailable" : "unknown"), res.status, json?.error?.details);
  }
  const data = json && "data" in json ? json.data : json;
  if (init.schema) {
    const parsed = init.schema.safeParse(data);
    if (!parsed.success) throw new ServiceError("The server sent data this app doesn't understand.", "unknown", 500, parsed.error.issues);
    return parsed.data;
  }
  return data as T;
}
