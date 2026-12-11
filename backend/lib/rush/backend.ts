import "server-only";
import { fromIST } from "@shared/driver/lib/time";
import type { Who } from "./http";
import { rushRuntime } from "./server";
import type { LiveSlotState, RushSnapshot, TicketView } from "@shared/lib/rush/types";

/**
 * The waiting room and live slot view behind /api/rush, for both modes.
 * Mock: the in-process engine. Shared: Postgres functions from migration
 * 000011 (rush_enter, rush_ticket, rush_leave, rush_slot_states), called as
 * the signed-in user so auth.uid() decides whose ticket it is.
 */
export class RushBackendError extends Error {
  constructor(message: string, public status = 500) {
    super(message);
  }
}

async function rpc<T>(w: Who, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await w.supabase!.rpc(fn, args);
  if (error) {
    if (error.code === "42501") throw new RushBackendError(error.message, 403);
    if (error.code === "P0002") throw new RushBackendError("Not found", 404);
    throw new RushBackendError("Couldn't reach the waiting room. Try again.", 500);
  }
  return data as T;
}

export async function enterRoom(w: Who, parkingId: string, date: string): Promise<TicketView> {
  if (w.supabase) return rpc<TicketView>(w, "rush_enter", { p_property: parkingId, p_day: date });
  return rushRuntime().engine.enter(parkingId, date, w.userId, { label: "A driver" });
}

export async function leaveRoom(w: Who, ticketId: string): Promise<TicketView | null> {
  if (w.supabase) return rpc<TicketView | null>(w, "rush_leave", { p_ticket: ticketId });
  return rushRuntime().engine.leave(ticketId, w.userId);
}

export async function roomSnapshot(w: Who, parkingId: string, date: string, ticketId: string | null, withBase = false): Promise<RushSnapshot> {
  if (w.supabase) {
    const [live, ticket] = await Promise.all([
      rpc<{ slots: LiveSlotState[]; mine: number[]; version: number }>(w, "rush_slot_states", { p_property: parkingId, p_day: date }),
      ticketId ? rpc<TicketView | null>(w, "rush_ticket", { p_ticket: ticketId }) : Promise.resolve(null),
    ]);
    return { server_now: new Date().toISOString(), parking_id: parkingId, date, slots: live.slots, mine: live.mine, ticket, hold: null, version: live.version };
  }
  return rushRuntime().engine.snapshot(parkingId, date, w.userId, ticketId, withBase);
}

/** Change signal for the live stream (mock: the engine's own events; shared: polling). */
export function subscribeRoom(w: Who, parkingId: string, date: string, notify: () => void) {
  if (w.supabase) return () => {};
  const key = `${parkingId}:${date}`;
  return rushRuntime().engine.onChange((k) => { if (k === key) notify(); });
}

export function touchTicket(w: Who, ticketId: string | null) {
  if (!w.supabase && ticketId) rushRuntime().engine.touch(ticketId, w.userId);
}

export const validDay = (date: string) => !Number.isNaN(fromIST(date).getTime());
