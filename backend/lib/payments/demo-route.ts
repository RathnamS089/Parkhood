import "server-only";
import { sameOrigin } from "@backend/lib/api";
import { rateLimit } from "@backend/lib/rate-limit";
import { paymentsConfig, razorpayFor } from "./config";
import { fail } from "./route-helpers";

/** Demo routes: mock app mode with rzp_test_ keys only, same origin, rate-limited per IP. */
export function demoContext(req: Request, limit = 20) {
  if (!sameOrigin(req)) return { ok: false as const, response: fail(403, "Cross-site request blocked") };
  const cfg = paymentsConfig();
  const rzp = razorpayFor(cfg);
  if (cfg.flow !== "demo" || cfg.mode !== "test" || !rzp) return { ok: false as const, response: fail(404, "Not found", "not_found") };
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  if (!rateLimit(`demo-pay:${ip}:${new URL(req.url).pathname}`, limit).ok) return { ok: false as const, response: fail(429, "Too many requests, slow down a little") };
  return { ok: true as const, rzp, cfg };
}
