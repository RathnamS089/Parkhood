import { z } from "zod";
import { findListing } from "@/driver/services/mock/engine";
import { rushRuntime } from "@/lib/rush/server";
import { DEFAULT_DEMO, defaultDemoDate } from "@/lib/rush/simulator";
import { body, dateStr, err, isShared, ok } from "@/lib/rush/http";
import { sameOrigin } from "@/lib/api";

/**
 * MOCK ONLY: the rush simulator. Starts hundreds of pretend drivers on one
 * space and day, and reports the line, holds, conflicts and the double-booking
 * audit. Mock data only; never available in shared mode.
 */
const Start = z.object({
  parking_id: z.string().min(1).max(64),
  date: dateStr.optional(),
  users: z.number().int().min(1).max(5000).default(DEFAULT_DEMO.users),
  arrival_seconds: z.number().min(0).max(600).default(DEFAULT_DEMO.arrival_seconds),
  capacity: z.number().int().min(1).max(500).default(DEFAULT_DEMO.capacity),
  admit_seconds: z.number().min(5).max(600).default(DEFAULT_DEMO.admit_seconds),
  hold_seconds: z.number().min(10).max(900).default(DEFAULT_DEMO.hold_seconds),
  pay_rate: z.number().min(0).max(1).default(DEFAULT_DEMO.pay_rate),
  abandon_rate: z.number().min(0).max(1).default(DEFAULT_DEMO.abandon_rate),
});

export async function GET() {
  if (isShared) return err(404, "The rush demo runs in mock mode only");
  return ok(rushRuntime().sim.report());
}

export async function POST(req: Request) {
  if (isShared) return err(404, "The rush demo runs in mock mode only");
  if (!sameOrigin(req)) return err(403, "Cross-site request blocked");
  const b = await body(req);
  const { sim, engine } = rushRuntime();
  switch (b.action) {
    case "start": {
      const parsed = Start.safeParse(b.config ?? {});
      if (!parsed.success) return err(422, "Invalid demo settings", "invalid", z.flattenError(parsed.error).fieldErrors);
      const l = findListing(parsed.data.parking_id);
      if (!l) return err(404, "Unknown space");
      if (!l.instant_book) return err(422, "Pick an instant-book space: request-to-book spaces don't sell time first come, first served");
      sim.start({ ...parsed.data, date: parsed.data.date ?? defaultDemoDate(), pay_rate: parsed.data.pay_rate, abandon_rate: Math.min(parsed.data.abandon_rate, 1 - parsed.data.pay_rate) });
      return ok(sim.report());
    }
    case "configure": {
      // Fresh room with demo timing, without simulated drivers (used by scripts/rush-flood.mjs).
      const parsed = Start.pick({ parking_id: true, date: true, capacity: true, admit_seconds: true, hold_seconds: true }).safeParse(b.config ?? {});
      if (!parsed.success || !parsed.data.date) return err(422, "parking_id, date, capacity, admit_seconds and hold_seconds are required");
      if (!findListing(parsed.data.parking_id)?.instant_book) return err(422, "Pick an instant-book space");
      if (sim.config?.parking_id === parsed.data.parking_id && sim.config.date === parsed.data.date) sim.reset();
      engine.resetRoom(parsed.data.parking_id, parsed.data.date);
      const config = engine.configure(parsed.data.parking_id, parsed.data.date, {
        capacity: parsed.data.capacity, admitMs: parsed.data.admit_seconds * 1000, holdMs: parsed.data.hold_seconds * 1000, ghostMs: 20_000, demo: true,
      });
      return ok({ capacity: config.capacity, admit_ms: config.admitMs, hold_ms: config.holdMs });
    }
    case "audit": {
      const pid = String((b.config as { parking_id?: string } | undefined)?.parking_id ?? "");
      const date = String((b.config as { date?: string } | undefined)?.date ?? "");
      if (!findListing(pid) || !dateStr.safeParse(date).success) return err(422, "parking_id and date are required");
      return ok({ stats: engine.stats(pid, date), bookings: engine.liveClaims(pid).filter((c) => c.state === "booked").map((c) => ({ starts_at: new Date(c.start).toISOString(), ends_at: new Date(c.end).toISOString(), blocked_until: new Date(c.blockedEnd).toISOString() })) });
    }
    case "stop":
      sim.stop();
      return ok(sim.report());
    case "reset":
      sim.reset();
      return ok(sim.report());
    case "reset_all":
      // Clears every line, hold and live booking on this server (used by the e2e tests).
      sim.reset();
      engine.resetAll();
      return ok(sim.report());
    default:
      return err(422, "action must be start, stop, reset, reset_all, configure or audit");
  }
}
