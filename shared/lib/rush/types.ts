/**
 * Shapes shared by the rush engine (server), the /api/rush routes and the
 * driver app. "Rush" = high-demand booking for one space and day, run like a
 * cinema seat sale: a virtual waiting room in front, short holds on the
 * chosen time, and live slot status for everyone looking at the same day.
 */

/** Where a driver is in the waiting room for one space and day. */
export type TicketState = "waiting" | "admitted" | "holding" | "done" | "left" | "expired";

export interface TicketView {
  id: string;
  parking_id: string;
  date: string;
  state: TicketState;
  /** 1 = next to be let in. Null once admitted. */
  position: number | null;
  /** Drivers waiting in total for this space and day. */
  waiting: number;
  /** Drivers choosing a time or holding one right now. */
  shopping: number;
  capacity: number;
  /** Rough wait in seconds while waiting. */
  eta_seconds: number | null;
  /** Time left to start a hold after being let in. */
  admit_ms_left: number | null;
  admit_expires_at: string | null;
  /** Length of a turn (time to pick a slot once let in). */
  admit_window_ms: number;
  hold_id: string | null;
  /** True when this room runs short test timing (set by the e2e test hook), so the turn bar shows even without a line. */
  demo: boolean;
}

/** Live state of one 30-minute slot from other drivers' holds and bookings. */
export type LiveSlotState = "free" | "held" | "booked";

export type HoldState = "held" | "booked" | "released" | "expired";

export interface HoldView {
  id: string;
  parking_id: string;
  starts_at: string;
  ends_at: string;
  state: HoldState;
  expires_at: string;
  /** Milliseconds left on the hold when the server answered (clock-skew safe). */
  ms_left: number;
  hold_seconds: number;
  ticket_id: string;
}

export interface RushSnapshot {
  server_now: string;
  parking_id: string;
  date: string;
  /** One entry per slot of the IST day, from midnight. */
  slots: LiveSlotState[];
  /** Slot indices covered by the caller's own live hold. */
  mine: number[];
  ticket: TicketView | null;
  hold: HoldView | null;
  version: number;
  /** Mock backend only, on request: the space's own closed hours and existing bookings. */
  base?: ("closed" | "booked" | "free")[];
}

export interface RushStats {
  arrivals: number;
  waiting: number;
  shopping: number;
  holding: number;
  booked: number;
  admitted: number;
  conflicts_prevented: number;
  holds_expired: number;
  holds_released: number;
  admissions_expired: number;
  gave_up: number;
  left: number;
  peak_waiting: number;
  avg_wait_seconds: number | null;
  max_wait_seconds: number | null;
  /** Overlapping live holds/bookings on the space. The engine refuses these, so it must stay 0. */
  double_bookings: number;
  /** Booked slots in the day / bookable slots in the day. */
  booked_slots: number;
  open_slots: number;
}

export interface RushEvent {
  at: string;
  kind: "arrive" | "admit" | "hold" | "conflict" | "book" | "release" | "expire" | "give_up" | "leave";
  text: string;
}

export interface RushHistoryPoint { t: number; waiting: number; shopping: number; holding: number; booked: number }
