import { z } from "zod";
import { findListing } from "@shared/mock/slots";
import { rushRuntime } from "@backend/lib/rush/server";
import { body, dateStr, err, isShared, ok } from "@backend/lib/rush/http";
import { sameOrigin } from "@backend/lib/api";

/**
 * TEST HOOK for the Playwright rush test: reset the in-process engine, set up
 * a room with short timing, and audit it for overlaps. Mock mode under
 * `next dev` only (or with RUSH_TEST_HOOKS=1); a production server answers 404.
 */
const enabled = !isShared && (process.env.NODE_ENV !== "production" || process.env.RUSH_TEST_HOOKS === "1");

const Configure = z.object({
  parking_id: z.string().min(1).max(64),
  date: dateStr,
  capacity: z.number().int().min(1).max(500),
  admit_seconds: z.number().min(5).max(600),
  hold_seconds: z.number().min(10).max(900),
});

export async function POST(req: Request) {
  if (!enabled) return err(404, "Not found");
  if (!sameOrigin(req)) return err(403, "Cross-site request blocked");
  const b = await body(req);
  const { engine } = rushRuntime();
  switch (b.action) {
    case "reset_all":
      // Clears every line, hold and live booking on this server (engine state outlives a test run).
      engine.resetAll();
      return ok(null);
    case "configure": {
      const parsed = Configure.safeParse(b.config ?? {});
      if (!parsed.success) return err(422, "parking_id, date, capacity, admit_seconds and hold_seconds are required");
      if (!findListing(parsed.data.parking_id)?.instant_book) return err(422, "Pick an instant-book space");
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
    default:
      return err(422, "action must be reset_all, configure or audit");
  }
}
