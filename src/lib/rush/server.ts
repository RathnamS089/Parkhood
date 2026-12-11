import "server-only";
import { RULES } from "@/driver/config";
import { baseSlotState, findListing } from "@/driver/services/mock/engine";
import { RushEngine } from "./engine";

/**
 * One rush engine per server process (mock mode backend). Kept on
 * globalThis so every route handler bundle and dev hot reload share it.
 * This is a single-process mock backend: on a serverless host each instance
 * would have its own line, which is why shared mode keeps the line and the
 * holds in Postgres instead (migration 20261210000011_booking_rush.sql).
 */
interface Runtime { engine: RushEngine; timer: ReturnType<typeof setInterval> }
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
    const timer = setInterval(() => engine.tick(), 200);
    (timer as { unref?: () => void }).unref?.();
    g.__parkfeeRush = { engine, timer };
  }
  return g.__parkfeeRush;
}
