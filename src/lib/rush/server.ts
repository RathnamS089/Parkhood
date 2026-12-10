import "server-only";
import { RULES } from "@/driver/config";
import { baseSlotState, findListing } from "@/driver/services/mock/engine";
import { RushEngine } from "./engine";
import { RushSimulator } from "./simulator";

/**
 * One rush engine per server process (mock / demo backend). Kept on
 * globalThis so every route handler bundle and dev hot reload share it.
 * This is a single-process demo backend: on a serverless host each instance
 * would have its own line, which is why shared mode keeps the line and the
 * holds in Postgres instead (migration 20261210000011_booking_rush.sql).
 */
interface Runtime { engine: RushEngine; sim: RushSimulator; timer: ReturnType<typeof setInterval> }
const g = globalThis as unknown as { __parkfeeRush?: Runtime };

export function rushRuntime(): Runtime {
  if (!g.__parkfeeRush) {
    const engine = new RushEngine({
      slotMinutes: RULES.slotMinutes,
      baseState: (parkingId, t) => {
        const l = findListing(parkingId);
        return l ? baseSlotState(l, t) : "closed";
      },
      bufferMs: (parkingId) => (findListing(parkingId)?.buffer_minutes ?? 0) * 60_000,
      roomDefaults: () => ({ holdMs: RULES.holdMinutes * 60_000 }),
    });
    const sim = new RushSimulator(engine);
    const timer = setInterval(() => {
      engine.tick();
      sim.step();
    }, 200);
    (timer as { unref?: () => void }).unref?.();
    g.__parkfeeRush = { engine, sim, timer };
  }
  return g.__parkfeeRush;
}
