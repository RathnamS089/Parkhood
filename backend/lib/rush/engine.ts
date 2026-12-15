/**
 * Rush engine: the waiting room, slot holds and live slot status for
 * high-demand spaces, in one in-memory object. Every operation runs to
 * completion synchronously, so two requests can never both claim a slot:
 * the second one sees the first one's hold and is refused (a "conflict
 * prevented"). Postgres does the same job in shared mode with the
 * bookings_no_overlap exclusion constraint (see migration 000011).
 *
 * Used by the mock/demo backend (one Next.js server process) and by the
 * load tests. No I/O here: the clock, ids and the space's base availability
 * are injected.
 */
import { fmtTime, fromIST, istParts } from "@shared/driver/lib/time";
import type { HoldState, HoldView, LiveSlotState, RushEvent, RushHistoryPoint, RushSnapshot, RushStats, TicketState, TicketView } from "@shared/lib/rush/types";

export interface RoomConfig {
  /** Most drivers choosing or holding at once; the rest wait in line. */
  capacity: number;
  /** Time a driver gets to start a hold once let in. */
  admitMs: number;
  /** How long a hold blocks the time while the driver pays. */
  holdMs: number;
  /** A waiting driver who stops checking in this long (tab closed) loses their place. */
  ghostMs: number;
  demo: boolean;
}

export const DEFAULT_ROOM: RoomConfig = { capacity: 10, admitMs: 3 * 60_000, holdMs: 10 * 60_000, ghostMs: 45_000, demo: false };

/** What the space itself says about a slot, before anyone's live hold. */
export type BaseState = "closed" | "booked" | "free";

export interface EngineDeps {
  now?: () => number;
  id?: () => string;
  slotMinutes?: number;
  /** Longest window one hold may cover, in slots. */
  maxSlots?: number;
  baseState?: (parkingId: string, slotStart: number) => BaseState;
  bufferMs?: (parkingId: string) => number;
  roomDefaults?: (parkingId: string, date: string) => Partial<RoomConfig>;
}

interface Ticket {
  id: string;
  room: Room;
  userId: string;
  label: string;
  bot: boolean;
  seq: number;
  state: TicketState;
  createdAt: number;
  lastSeen: number;
  admittedAt: number | null;
  admitExpiresAt: number | null;
  holdId: string | null;
}

interface Claim {
  id: string;
  parkingId: string;
  room: Room;
  userId: string;
  ticketId: string;
  label: string;
  start: number;
  end: number;
  blockedEnd: number;
  state: HoldState;
  createdAt: number;
  expiresAt: number;
  holdMs: number;
}

interface Counters {
  arrivals: number; admitted: number; conflicts: number; holdsExpired: number; holdsReleased: number;
  admissionsExpired: number; gaveUp: number; left: number; booked: number; peakWaiting: number;
}

interface Room {
  key: string;
  parkingId: string;
  date: string;
  config: RoomConfig;
  seq: number;
  queue: Ticket[];
  active: Set<Ticket>;
  byUser: Map<string, Ticket>;
  version: number;
  counters: Counters;
  waits: number[];
  sessionAvgMs: number | null;
  admissions: number[];
  history: RushHistoryPoint[];
  lastSample: number;
  events: RushEvent[];
}

export type HoldResult =
  | { ok: true; hold: HoldView; ticket: TicketView }
  | { ok: false; code: "taken"; message: string; slots: number[]; blocker: "held" | "booked" | "closed" }
  | { ok: false; code: "queue"; message: string; ticket: TicketView }
  | { ok: false; code: "invalid" | "not_found" | "expired" | "released"; message: string };

const EVENT_CAP = 80;
const HISTORY_CAP = 300;

export class RushEngine {
  private readonly now: () => number;
  private readonly newId: () => string;
  readonly slotMs: number;
  readonly maxSlots: number;
  private readonly base: (parkingId: string, slotStart: number) => BaseState;
  private readonly buffer: (parkingId: string) => number;
  private readonly roomDefaults: (parkingId: string, date: string) => Partial<RoomConfig>;
  private rooms = new Map<string, Room>();
  private tickets = new Map<string, Ticket>();
  private claims = new Map<string, Claim>();
  /** Live (held or booked) claims per space, for overlap checks. */
  private live = new Map<string, Claim[]>();
  private held = new Set<Claim>();
  private listeners = new Set<(roomKey: string) => void>();
  private dirty = new Set<string>();
  private flushScheduled = false;
  private counter = 0;

  constructor(deps: EngineDeps = {}) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.id ?? (() => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `id-${Date.now()}-${++this.counter}-${Math.random().toString(36).slice(2)}`));
    this.slotMs = (deps.slotMinutes ?? 30) * 60_000;
    this.maxSlots = deps.maxSlots ?? 48;
    this.base = deps.baseState ?? (() => "free");
    this.buffer = deps.bufferMs ?? (() => 0);
    this.roomDefaults = deps.roomDefaults ?? (() => ({}));
  }

  // ---------------------------------------------------------------- rooms

  static roomKey(parkingId: string, date: string) {
    return `${parkingId}:${date}`;
  }

  private room(parkingId: string, date: string): Room {
    const key = RushEngine.roomKey(parkingId, date);
    let r = this.rooms.get(key);
    if (!r) {
      r = {
        key, parkingId, date, config: { ...DEFAULT_ROOM, ...this.roomDefaults(parkingId, date) }, seq: 0, queue: [], active: new Set(), byUser: new Map(),
        version: 0, counters: { arrivals: 0, admitted: 0, conflicts: 0, holdsExpired: 0, holdsReleased: 0, admissionsExpired: 0, gaveUp: 0, left: 0, booked: 0, peakWaiting: 0 },
        waits: [], sessionAvgMs: null, admissions: [], history: [], lastSample: 0, events: [],
      };
      this.rooms.set(key, r);
    }
    return r;
  }

  configure(parkingId: string, date: string, patch: Partial<RoomConfig>) {
    const r = this.room(parkingId, date);
    r.config = { ...r.config, ...patch };
    this.admit(r, this.now());
    this.bump(r);
    return { ...r.config };
  }

  config(parkingId: string, date: string): RoomConfig {
    return { ...this.room(parkingId, date).config };
  }

  /** Forget everything about one space and day (demo reset). */
  resetRoom(parkingId: string, date: string) {
    const key = RushEngine.roomKey(parkingId, date);
    const r = this.rooms.get(key);
    if (!r) return;
    for (const t of [...this.tickets.values()]) if (t.room === r) this.tickets.delete(t.id);
    for (const c of [...this.claims.values()]) {
      if (c.room !== r) continue;
      this.claims.delete(c.id);
      this.held.delete(c);
      const list = this.live.get(c.parkingId);
      if (list) this.live.set(c.parkingId, list.filter((x) => x !== c));
    }
    this.rooms.delete(key);
    this.mark(key);
  }

  resetAll() {
    const keys = [...this.rooms.keys()];
    this.rooms.clear(); this.tickets.clear(); this.claims.clear(); this.live.clear(); this.held.clear();
    keys.forEach((k) => this.mark(k));
  }

  onChange(fn: (roomKey: string) => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private mark(key: string) {
    this.dirty.add(key);
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    queueMicrotask(() => {
      this.flushScheduled = false;
      const keys = [...this.dirty];
      this.dirty.clear();
      for (const k of keys) for (const fn of this.listeners) fn(k);
    });
  }

  private bump(r: Room) {
    r.version++;
    this.mark(r.key);
  }

  private log(r: Room, kind: RushEvent["kind"], text: string, now: number) {
    r.events.push({ at: new Date(now).toISOString(), kind, text });
    if (r.events.length > EVENT_CAP) r.events.splice(0, r.events.length - EVENT_CAP);
  }

  // ----------------------------------------------------------- waiting room

  /** Join (or rejoin) the line for a space and day. Idempotent per driver: a reload keeps your place. */
  enter(parkingId: string, date: string, userId: string, opts: { label?: string; bot?: boolean } = {}): TicketView {
    const now = this.now();
    this.tick(now);
    const r = this.room(parkingId, date);
    const existing = r.byUser.get(userId);
    if (existing && (existing.state === "waiting" || existing.state === "admitted" || existing.state === "holding")) {
      existing.lastSeen = now;
      return this.view(existing, now);
    }
    const t: Ticket = {
      id: this.newId(), room: r, userId, label: opts.label ?? "A driver", bot: !!opts.bot, seq: ++r.seq, state: "waiting",
      createdAt: now, lastSeen: now, admittedAt: null, admitExpiresAt: null, holdId: null,
    };
    this.tickets.set(t.id, t);
    r.byUser.set(userId, t);
    r.queue.push(t);
    r.counters.arrivals++;
    this.admit(r, now);
    r.counters.peakWaiting = Math.max(r.counters.peakWaiting, r.queue.length);
    if (!t.bot || r.counters.arrivals % 25 === 0) this.log(r, "arrive", t.bot ? `${r.counters.arrivals} drivers have arrived` : `${t.label} joined`, now);
    this.bump(r);
    return this.view(t, now);
  }

  /** Keep a waiting driver's place (the page is still open). */
  touch(ticketId: string, userId?: string) {
    const t = this.tickets.get(ticketId);
    if (t && (!userId || t.userId === userId)) t.lastSeen = this.now();
  }

  ticket(ticketId: string, userId: string): TicketView | null {
    const now = this.now();
    this.tick(now);
    const t = this.tickets.get(ticketId);
    if (!t || t.userId !== userId) return null;
    t.lastSeen = now;
    return this.view(t, now);
  }

  /** Leave the line or give up a turn. A live hold is kept: it's released or paid on its own. */
  leave(ticketId: string, userId: string, reason: "left" | "gave_up" = "left"): TicketView | null {
    const now = this.now();
    this.tick(now);
    const t = this.tickets.get(ticketId);
    if (!t || t.userId !== userId) return null;
    const r = t.room;
    if (t.state === "waiting") {
      r.queue.splice(r.queue.indexOf(t), 1);
      t.state = "left";
      r.counters.left++;
    } else if (t.state === "admitted") {
      this.finish(t, "left", now);
      if (reason === "gave_up") r.counters.gaveUp++; else r.counters.left++;
      if (reason === "gave_up" && (!t.bot || r.counters.gaveUp % 10 === 1)) this.log(r, "give_up", `${t.label} gave up: no free time left that fits`, now);
    } else return this.view(t, now);
    this.admit(r, now);
    this.bump(r);
    return this.view(t, now);
  }

  private admit(r: Room, now: number) {
    while (r.active.size < r.config.capacity && r.queue.length) {
      const t = r.queue.shift()!;
      t.state = "admitted";
      t.admittedAt = now;
      t.admitExpiresAt = now + r.config.admitMs;
      r.active.add(t);
      r.counters.admitted++;
      r.waits.push(now - t.createdAt);
      if (r.waits.length > 500) r.waits.shift();
      r.admissions.push(now);
      if (r.admissions.length > 200) r.admissions.shift();
      if (!t.bot) this.log(r, "admit", `${t.label} was let in`, now);
    }
  }

  private finish(t: Ticket, state: TicketState, now: number) {
    const r = t.room;
    r.active.delete(t);
    t.state = state;
    t.admitExpiresAt = null;
    if (t.admittedAt != null) {
      const d = now - t.admittedAt;
      r.sessionAvgMs = r.sessionAvgMs == null ? d : r.sessionAvgMs * 0.8 + d * 0.2;
    }
  }

  private eta(t: Ticket, position: number, now: number) {
    const r = t.room;
    const recent = r.admissions.filter((a) => a > now - 30_000);
    if (recent.length >= 3) {
      const span = Math.max(5_000, now - recent[0]);
      return Math.ceil((position * span) / recent.length / 1000);
    }
    const session = r.sessionAvgMs ?? r.config.admitMs / 2 + r.config.holdMs / 4;
    return Math.ceil((position * session) / Math.max(1, r.config.capacity) / 1000);
  }

  private view(t: Ticket, now: number): TicketView {
    const r = t.room;
    const position = t.state === "waiting" ? r.queue.indexOf(t) + 1 : null;
    return {
      id: t.id, parking_id: r.parkingId, date: r.date, state: t.state, position,
      waiting: r.queue.length, shopping: r.active.size, capacity: r.config.capacity,
      eta_seconds: position ? this.eta(t, position, now) : null,
      admit_ms_left: t.state === "admitted" && t.admitExpiresAt ? Math.max(0, t.admitExpiresAt - now) : null,
      admit_expires_at: t.state === "admitted" && t.admitExpiresAt ? new Date(t.admitExpiresAt).toISOString() : null,
      admit_window_ms: r.config.admitMs, hold_id: t.holdId, demo: r.config.demo,
    };
  }

  // ------------------------------------------------------------------ holds

  private blocker(parkingId: string, start: number, end: number, ignore?: Claim): { slots: number[]; kind: "held" | "booked" | "closed" } | null {
    const buf = this.buffer(parkingId);
    const taken = new Set<number>();
    let booked = false, held = false, closed = false;
    for (let t = start; t < end; t += this.slotMs) {
      const b = this.base(parkingId, t);
      if (b === "free") continue;
      taken.add(t);
      if (b === "closed") closed = true; else booked = true;
    }
    for (const c of this.live.get(parkingId) ?? []) {
      if (c === ignore || !(start < c.blockedEnd && c.start < end + buf)) continue;
      if (c.state === "booked") booked = true; else held = true;
      for (let t = start; t < end; t += this.slotMs) if (t < c.blockedEnd && t + this.slotMs + buf > c.start) taken.add(t);
    }
    if (!taken.size && !booked && !held) return null;
    return { slots: [...taken].sort((a, b) => a - b), kind: booked ? "booked" : held ? "held" : closed ? "closed" : "booked" };
  }

  /**
   * Hold [start, end) for the driver. Needs a turn from the waiting room
   * (joined automatically when the space isn't busy). Refuses any overlap
   * with another live hold, a booking or closed hours.
   */
  hold(input: { ticketId?: string | null; userId: string; parkingId: string; start: number; end: number }): HoldResult {
    const now = this.now();
    this.tick(now);
    const { userId, parkingId, start, end } = input;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return { ok: false, code: "invalid", message: "Departure must be after arrival." };
    if (start % this.slotMs || end % this.slotMs) return { ok: false, code: "invalid", message: "Times must be on 30-minute steps." };
    if ((end - start) / this.slotMs > this.maxSlots) return { ok: false, code: "invalid", message: "That's longer than one hold can cover." };
    const date = istParts(start).date;
    let t = input.ticketId ? this.tickets.get(input.ticketId) : undefined;
    if (t && t.userId !== userId) t = undefined;
    if (!t || t.room.parkingId !== parkingId || t.room.date !== date || !["waiting", "admitted", "holding"].includes(t.state)) {
      this.enter(parkingId, date, userId);
      t = this.room(parkingId, date).byUser.get(userId)!;
    }
    const r = t.room;
    t.lastSeen = now;
    if (t.state === "waiting") return { ok: false, code: "queue", message: "You're in the waiting line for this space. We'll let you in shortly.", ticket: this.view(t, now) };
    const previous = t.holdId ? this.claims.get(t.holdId) : undefined;
    const replace = previous && previous.state === "held" ? previous : undefined;
    const blocked = this.blocker(parkingId, start, end, replace);
    if (blocked) {
      r.counters.conflicts++;
      if (!t.bot || r.counters.conflicts % 5 === 1) {
        this.log(r, "conflict", `${t.label} was stopped from double-booking ${fmtTime(blocked.slots[0] ?? start)}: ${blocked.kind === "held" ? "someone is booking it" : blocked.kind === "booked" ? "already booked" : "closed"}`, now);
      }
      this.bump(r);
      const dayStart = fromIST(r.date).getTime();
      return {
        ok: false, code: "taken", blocker: blocked.kind,
        message: blocked.kind === "held" ? "Someone is booking part of that time right now. Pick another time, or wait: it frees up if they don't finish."
          : blocked.kind === "booked" ? "Someone just booked part of that time. Pick another time." : "The space is closed for part of that time.",
        slots: blocked.slots.map((s) => Math.round((s - dayStart) / this.slotMs)),
      };
    }
    if (replace) this.drop(replace, "released", now);
    const c: Claim = {
      id: this.newId(), parkingId, room: r, userId, ticketId: t.id, label: t.label, start, end, blockedEnd: end + this.buffer(parkingId),
      state: "held", createdAt: now, expiresAt: now + r.config.holdMs, holdMs: r.config.holdMs,
    };
    this.claims.set(c.id, c);
    this.held.add(c);
    const list = this.live.get(parkingId) ?? [];
    list.push(c);
    this.live.set(parkingId, list);
    if (t.state === "admitted") t.state = "holding";
    t.holdId = c.id;
    t.admitExpiresAt = null;
    if (!t.bot || this.held.size % 5 === 1) this.log(r, "hold", `${t.label} is holding ${fmtTime(start)}–${fmtTime(end)}`, now);
    this.bump(r);
    return { ok: true, hold: this.holdView(c, now), ticket: this.view(t, now) };
  }

  private drop(c: Claim, state: "released" | "expired", now: number) {
    c.state = state;
    this.held.delete(c);
    const list = this.live.get(c.parkingId);
    if (list) {
      const i = list.indexOf(c);
      if (i >= 0) list.splice(i, 1);
    }
    if (state === "expired") c.room.counters.holdsExpired++;
    c.expiresAt = Math.min(c.expiresAt, now);
  }

  /** Payment went through: the hold becomes a booking. Fails if the hold already ran out. */
  confirm(holdId: string, userId: string): HoldResult {
    const now = this.now();
    this.tick(now);
    const c = this.claims.get(holdId);
    if (!c || c.userId !== userId) return { ok: false, code: "not_found", message: "Hold not found." };
    const t = this.tickets.get(c.ticketId);
    if (c.state === "expired") return { ok: false, code: "expired", message: "Your hold ran out before the booking went through. Pick the time again." };
    if (c.state === "released") return { ok: false, code: "released", message: "This hold was released. Pick the time again." };
    if (c.state === "held") {
      c.state = "booked";
      this.held.delete(c);
      c.room.counters.booked++;
      if (t && t.holdId === c.id && t.state === "holding") this.finish(t, "done", now);
      this.admit(c.room, now);
      if (!t?.bot || c.room.counters.booked % 3 === 1) this.log(c.room, "book", `${c.label} booked ${fmtTime(c.start)}–${fmtTime(c.end)}`, now);
      this.bump(c.room);
    }
    return { ok: true, hold: this.holdView(c, now), ticket: t ? this.view(t, now) : this.emptyTicket(c) };
  }

  /**
   * Give the time back (the driver pressed back or changed the time). They
   * keep their turn for a fresh admission window so they can pick again.
   */
  release(holdId: string, userId: string): HoldResult {
    const now = this.now();
    this.tick(now);
    const c = this.claims.get(holdId);
    if (!c || c.userId !== userId) return { ok: false, code: "not_found", message: "Hold not found." };
    const t = this.tickets.get(c.ticketId);
    if (c.state === "held") {
      this.drop(c, "released", now);
      c.room.counters.holdsReleased++;
      if (t && t.holdId === c.id && t.state === "holding") {
        t.state = "admitted";
        t.admitExpiresAt = now + c.room.config.admitMs;
        t.holdId = null;
      }
      if (!t?.bot || c.room.counters.holdsReleased % 3 === 1) this.log(c.room, "release", `${c.label} released ${fmtTime(c.start)}–${fmtTime(c.end)}`, now);
      this.bump(c.room);
    }
    return { ok: true, hold: this.holdView(c, now), ticket: t ? this.view(t, now) : this.emptyTicket(c) };
  }

  getHold(holdId: string, userId: string): HoldView | null {
    const now = this.now();
    this.tick(now);
    const c = this.claims.get(holdId);
    return c && c.userId === userId ? this.holdView(c, now) : null;
  }

  private holdView(c: Claim, now: number): HoldView {
    return {
      id: c.id, parking_id: c.parkingId, starts_at: new Date(c.start).toISOString(), ends_at: new Date(c.end).toISOString(), state: c.state,
      expires_at: new Date(c.expiresAt).toISOString(), ms_left: c.state === "held" ? Math.max(0, c.expiresAt - now) : 0,
      hold_seconds: Math.round(c.holdMs / 1000), ticket_id: c.ticketId,
    };
  }

  private emptyTicket(c: Claim): TicketView {
    return { id: c.ticketId, parking_id: c.parkingId, date: c.room.date, state: "done", position: null, waiting: c.room.queue.length, shopping: c.room.active.size, capacity: c.room.config.capacity, eta_seconds: null, admit_ms_left: null, admit_expires_at: null, admit_window_ms: c.room.config.admitMs, hold_id: c.id, demo: c.room.config.demo };
  }

  // ------------------------------------------------------------------- time

  /** Expire holds and turns, drop drivers who closed the page, let the next ones in. */
  tick(now = this.now()) {
    for (const c of [...this.held]) {
      if (c.expiresAt > now) continue;
      this.drop(c, "expired", now);
      const t = this.tickets.get(c.ticketId);
      if (t && t.holdId === c.id && t.state === "holding") this.finish(t, "expired", now);
      if (!t?.bot || c.room.counters.holdsExpired % 3 === 1) this.log(c.room, "expire", `${c.label}'s hold on ${fmtTime(c.start)} ran out and went back on sale`, now);
      this.bump(c.room);
    }
    for (const r of this.rooms.values()) {
      let changed = false;
      for (const t of [...r.active]) {
        if (t.state === "admitted" && t.admitExpiresAt != null && t.admitExpiresAt <= now) {
          this.finish(t, "expired", now);
          r.counters.admissionsExpired++;
          changed = true;
        }
      }
      if (r.queue.some((t) => t.lastSeen < now - r.config.ghostMs)) {
        r.queue = r.queue.filter((t) => {
          if (t.lastSeen >= now - r.config.ghostMs) return true;
          t.state = "left";
          r.counters.left++;
          return false;
        });
        changed = true;
      }
      const before = r.active.size;
      this.admit(r, now);
      if (changed || r.active.size !== before) this.bump(r);
      if (now - r.lastSample >= 1000 && (r.queue.length || r.active.size || r.history.length)) {
        r.lastSample = now;
        const point = { t: now, waiting: r.queue.length, shopping: r.active.size, holding: [...r.active].filter((x) => x.state === "holding").length, booked: r.counters.booked };
        const last = r.history.at(-1);
        if (!last || last.waiting || last.shopping || point.waiting || point.shopping) {
          r.history.push(point);
          if (r.history.length > HISTORY_CAP) r.history.shift();
        }
      }
    }
  }

  // -------------------------------------------------------------- reading

  /** Live status of every slot of the day from holds and bookings, plus the caller's ticket and hold. */
  snapshot(parkingId: string, date: string, userId?: string | null, ticketId?: string | null, withBase = false): RushSnapshot {
    const now = this.now();
    this.tick(now);
    const r = this.room(parkingId, date);
    const dayStart = fromIST(date).getTime();
    const n = Math.round(86_400_000 / this.slotMs);
    const slots: LiveSlotState[] = Array.from({ length: n }, () => "free");
    const mine: number[] = [];
    let t = ticketId ? this.tickets.get(ticketId) : undefined;
    if (t && t.userId !== userId) t = undefined;
    if (!t && userId) t = r.byUser.get(userId);
    if (t) t.lastSeen = now;
    const myHold = t?.holdId ? this.claims.get(t.holdId) : undefined;
    for (const c of this.live.get(parkingId) ?? []) {
      const from = Math.max(0, Math.floor((c.start - dayStart) / this.slotMs));
      const to = Math.min(n, Math.ceil((c.blockedEnd - dayStart) / this.slotMs));
      for (let i = from; i < to; i++) {
        if (c === myHold && c.state === "held") { if (dayStart + i * this.slotMs < c.end) mine.push(i); continue; }
        if (c.state === "booked") slots[i] = "booked";
        else if (slots[i] === "free") slots[i] = "held";
      }
    }
    return {
      server_now: new Date(now).toISOString(), parking_id: parkingId, date, slots, mine,
      ticket: t ? this.view(t, now) : null, hold: myHold ? this.holdView(myHold, now) : null, version: r.version,
      ...(withBase ? { base: slots.map((_, i) => this.base(parkingId, dayStart + i * this.slotMs)) } : {}),
    };
  }

  version(parkingId: string, date: string) {
    return this.rooms.get(RushEngine.roomKey(parkingId, date))?.version ?? 0;
  }

  /** Overlapping live holds/bookings, and bookings over the space's own booked or closed time. */
  audit(parkingId: string) {
    const list = [...(this.live.get(parkingId) ?? [])].sort((a, b) => a.start - b.start);
    let overlaps = 0;
    let maxEnd = -Infinity;
    for (const c of list) {
      if (c.start < maxEnd) overlaps++;
      maxEnd = Math.max(maxEnd, c.blockedEnd);
      for (let t = c.start; t < c.end; t += this.slotMs) if (this.base(parkingId, t) !== "free") { overlaps++; break; }
    }
    return overlaps;
  }

  /** Every live hold/booking on a space, for tests and audits. */
  liveClaims(parkingId: string) {
    return (this.live.get(parkingId) ?? []).map((c) => ({ id: c.id, userId: c.userId, start: c.start, end: c.end, blockedEnd: c.blockedEnd, state: c.state }));
  }

  stats(parkingId: string, date: string): RushStats {
    const now = this.now();
    this.tick(now);
    const r = this.room(parkingId, date);
    const dayStart = fromIST(date).getTime();
    const n = Math.round(86_400_000 / this.slotMs);
    let open = 0, bookedSlots = 0;
    const live = this.live.get(parkingId) ?? [];
    for (let i = 0; i < n; i++) {
      const t = dayStart + i * this.slotMs;
      const b = this.base(parkingId, t);
      if (b === "closed") continue;
      open++;
      if (b === "booked" || live.some((c) => c.state === "booked" && c.start <= t && t < c.end)) bookedSlots++;
    }
    const waits = r.waits;
    return {
      arrivals: r.counters.arrivals, waiting: r.queue.length, shopping: r.active.size,
      holding: [...r.active].filter((t) => t.state === "holding").length, booked: r.counters.booked, admitted: r.counters.admitted,
      conflicts_prevented: r.counters.conflicts, holds_expired: r.counters.holdsExpired, holds_released: r.counters.holdsReleased,
      admissions_expired: r.counters.admissionsExpired, gave_up: r.counters.gaveUp, left: r.counters.left, peak_waiting: r.counters.peakWaiting,
      avg_wait_seconds: waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length / 1000) : null,
      max_wait_seconds: waits.length ? Math.round(Math.max(...waits) / 1000) : null,
      double_bookings: this.audit(parkingId), booked_slots: bookedSlots, open_slots: open,
    };
  }

  history(parkingId: string, date: string) {
    return [...(this.rooms.get(RushEngine.roomKey(parkingId, date))?.history ?? [])];
  }

  events(parkingId: string, date: string) {
    return [...(this.rooms.get(RushEngine.roomKey(parkingId, date))?.events ?? [])].reverse();
  }

  /**
   * Every line with someone in it, a live hold or activity today, for the
   * read-only admin view. Driver ids stay out: holds carry the ticket label only.
   */
  overview() {
    const now = this.now();
    this.tick(now);
    const out = [];
    for (const r of this.rooms.values()) {
      const holds = [...this.held].filter((c) => c.room === r && c.state === "held");
      if (!r.queue.length && !r.active.size && !holds.length && !r.counters.arrivals) continue;
      const waits = r.waits;
      out.push({
        parking_id: r.parkingId, date: r.date, capacity: r.config.capacity,
        turn_seconds: Math.round(r.config.admitMs / 1000), hold_seconds: Math.round(r.config.holdMs / 1000),
        waiting: r.queue.length, choosing: [...r.active].filter((t) => t.state === "admitted").length, holding: holds.length,
        booked_today: r.counters.booked, arrivals: r.counters.arrivals, peak_waiting: r.counters.peakWaiting,
        avg_wait_seconds: waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length / 1000) : null,
        holds: holds.map((c) => ({ id: c.id, label: c.label, starts_at: new Date(c.start).toISOString(), ends_at: new Date(c.end).toISOString(), expires_at: new Date(c.expiresAt).toISOString() })),
        events: r.events.slice(-8).reverse().map((e) => ({ at: e.at, kind: e.kind, text: e.text })),
      });
    }
    return out.sort((a, b) => b.waiting + b.holding + b.choosing - (a.waiting + a.holding + a.choosing) || a.date.localeCompare(b.date));
  }

  /** Used by the simulator: a room's internal counter for drivers who gave up before being let in. */
  countGaveUp(parkingId: string, date: string) {
    this.room(parkingId, date).counters.gaveUp++;
  }

  baseState(parkingId: string, slotStart: number) {
    return this.base(parkingId, slotStart);
  }
}
