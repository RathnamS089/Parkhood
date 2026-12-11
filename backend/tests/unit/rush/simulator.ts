/**
 * TEST HELPER (not shipped in the app). Rush simulator: hundreds of pretend drivers going after one popular space
 * on one day, through the same engine calls the real app makes. Each bot
 * joins the line, waits its turn, looks at the timeline (a few seconds out of
 * date, like a real person), tries to hold a time, and then pays, presses
 * back, or lets the hold run out. Collisions are the point: the engine must
 * refuse every overlapping hold.
 */
import { fromIST, istParts } from "@shared/driver/lib/time";
import type { RushEngine } from "@backend/lib/rush/engine";
import type { RushEvent, RushHistoryPoint, RushStats } from "@shared/lib/rush/types";

type BotState = "pending" | "waiting" | "browsing" | "holding" | "done";
type Outcome = "pay" | "abandon" | "expire";

interface Bot {
  id: string;
  label: string;
  state: BotState;
  arriveAt: number;
  nextAt: number;
  ticketId: string | null;
  holdId: string | null;
  attempts: number;
  slots: number;
  patienceUntil: number;
  outcome: Outcome;
  /** Free start slots as the bot last saw them (a few seconds stale). */
  stale: number[];
}

export const DEFAULT_DEMO: Omit<RushDemoConfig, "parking_id" | "date"> = {
  users: 300, arrival_seconds: 20, capacity: 12, admit_seconds: 25, hold_seconds: 40, pay_rate: 0.6, abandon_rate: 0.2,
};

/** Small seeded RNG so a run can be repeated in tests. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class RushSimulator {
  config: RushDemoConfig | null = null;
  running = false;
  startedAt: number | null = null;
  private bots: Bot[] = [];
  private run = 0;
  private random: () => number;

  constructor(private engine: RushEngine, private now: () => number = Date.now, seed = Date.now()) {
    this.random = rng(seed);
  }

  start(cfg: RushDemoConfig) {
    this.stop();
    const now = this.now();
    this.config = cfg;
    this.run++;
    this.engine.resetRoom(cfg.parking_id, cfg.date);
    this.engine.configure(cfg.parking_id, cfg.date, {
      capacity: cfg.capacity, admitMs: cfg.admit_seconds * 1000, holdMs: cfg.hold_seconds * 1000, ghostMs: 20_000, demo: true,
    });
    this.bots = Array.from({ length: cfg.users }, (_, i) => {
      // Front-loaded arrivals: most drivers pile in as the "sale" opens.
      const arriveAt = now + Math.round(cfg.arrival_seconds * 1000 * Math.pow(this.random(), 1.8));
      const r = this.random();
      return {
        id: `bot-${this.run}-${i}`, label: `Driver ${String(i + 1).padStart(3, "0")}`, state: "pending" as BotState, arriveAt, nextAt: arriveAt,
        ticketId: null, holdId: null, attempts: 0, slots: 2 + Math.floor(this.random() * 5),
        patienceUntil: 0, outcome: (r < cfg.pay_rate ? "pay" : r < cfg.pay_rate + cfg.abandon_rate ? "abandon" : "expire") as Outcome, stale: [],
      };
    });
    this.running = true;
    this.startedAt = now;
  }

  /** Stop the bots. Their live holds are released; bookings they paid for stay. */
  stop() {
    if (!this.config) return;
    for (const b of this.bots) {
      if (b.state === "holding" && b.holdId) this.engine.release(b.holdId, b.id);
      if (b.ticketId && b.state !== "done") this.engine.leave(b.ticketId, b.id);
      b.state = "done";
    }
    this.running = false;
  }

  reset() {
    this.stop();
    if (this.config) this.engine.resetRoom(this.config.parking_id, this.config.date);
    this.bots = [];
    this.config = null;
    this.startedAt = null;
  }

  /** Free time windows of `len` slots on the day, as start indices, from the engine's live view. */
  private freeStarts(len: number, now: number): number[] {
    const cfg = this.config!;
    const dayStart = fromIST(cfg.date).getTime();
    const snap = this.engine.snapshot(cfg.parking_id, cfg.date);
    const ok = snap.slots.map((s, i) => {
      const t = dayStart + i * this.engine.slotMs;
      return s === "free" && t >= now && this.engine.baseState(cfg.parking_id, t) === "free";
    });
    const starts: number[] = [];
    for (let i = 0; i + len <= ok.length; i++) {
      let all = true;
      for (let k = 0; k < len && all; k++) all = ok[i + k];
      if (all) starts.push(i);
    }
    return starts;
  }

  /** Drivers prefer the evening rush (5–9 PM), then anything else. */
  private pick(starts: number[]): number {
    const peak = starts.filter((i) => i >= 34 && i <= 42);
    const pool = peak.length && this.random() < 0.8 ? peak : starts;
    return pool[Math.floor(this.random() * pool.length)];
  }

  step() {
    if (!this.running || !this.config) return;
    const now = this.now();
    const cfg = this.config;
    const { parking_id: pid, date } = cfg;
    let live = 0;
    for (const b of this.bots) {
      if (b.state === "done") continue;
      live++;
      if (b.state === "waiting" && b.ticketId) this.engine.touch(b.ticketId, b.id);
      if (b.nextAt > now) continue;
      switch (b.state) {
        case "pending": {
          const t = this.engine.enter(pid, date, b.id, { label: b.label, bot: true });
          b.ticketId = t.id;
          b.patienceUntil = now + 90_000 + this.random() * 90_000;
          b.state = "waiting";
          b.nextAt = now + 300;
          break;
        }
        case "waiting": {
          const t = this.engine.ticket(b.ticketId!, b.id);
          if (!t || t.state === "left" || t.state === "expired") { b.state = "done"; break; }
          if (t.state === "admitted") {
            b.state = "browsing";
            // The timeline they look at is a snapshot: by the time they tap, it may be out of date.
            b.stale = this.freeStarts(b.slots, now);
            b.nextAt = now + 1200 + this.random() * 3500;
            b.attempts = 0;
          } else if (now > b.patienceUntil) {
            this.engine.leave(b.ticketId!, b.id);
            b.state = "done";
          } else b.nextAt = now + 700;
          break;
        }
        case "browsing": {
          const t = this.engine.ticket(b.ticketId!, b.id);
          if (!t || t.state !== "admitted") { b.state = "done"; break; }
          let starts = b.stale;
          if (!starts.length || b.attempts > 0) starts = this.freeStarts(b.slots, now);
          if (!starts.length && b.slots > 2) { b.slots = 2; starts = this.freeStarts(2, now); }
          if (!starts.length) { this.engine.leave(b.ticketId!, b.id, "gave_up"); b.state = "done"; break; }
          const i = this.pick(starts);
          const dayStart = fromIST(date).getTime();
          const start = dayStart + i * this.engine.slotMs;
          const res = this.engine.hold({ ticketId: b.ticketId, userId: b.id, parkingId: pid, start, end: start + b.slots * this.engine.slotMs });
          if (res.ok) {
            b.holdId = res.hold.id;
            b.state = "holding";
            const payIn = 2500 + this.random() * Math.max(1000, cfg.hold_seconds * 1000 * 0.5);
            b.nextAt = b.outcome === "expire" ? now + cfg.hold_seconds * 1000 + 500 : now + Math.min(payIn, cfg.hold_seconds * 1000 - 1000);
          } else if (res.code === "taken" && ++b.attempts < 3) {
            b.nextAt = now + 400 + this.random() * 1200;
          } else {
            if (res.code === "taken") this.engine.leave(b.ticketId!, b.id, "gave_up");
            b.state = "done";
          }
          break;
        }
        case "holding": {
          if (b.outcome === "pay") this.engine.confirm(b.holdId!, b.id);
          else if (b.outcome === "abandon") { this.engine.release(b.holdId!, b.id); this.engine.leave(b.ticketId!, b.id); }
          else this.engine.tick(now);
          b.state = "done";
          break;
        }
      }
    }
    if (!live && this.running) this.running = false;
  }

  report(): RushDemoReport {
    const now = this.now();
    const cfg = this.config;
    const counts = { total: this.bots.length, pending: 0, active: 0, finished: 0 };
    for (const b of this.bots) {
      if (b.state === "pending") counts.pending++;
      else if (b.state === "done") counts.finished++;
      else counts.active++;
    }
    if (!cfg) {
      return { server_now: new Date(now).toISOString(), config: null, running: false, started_at: null, bots: counts, stats: emptyStats(), history: [], events: [], slots: [] };
    }
    return {
      server_now: new Date(now).toISOString(), config: cfg, running: this.running, started_at: this.startedAt ? new Date(this.startedAt).toISOString() : null,
      bots: counts, stats: this.engine.stats(cfg.parking_id, cfg.date), history: this.engine.history(cfg.parking_id, cfg.date),
      events: this.engine.events(cfg.parking_id, cfg.date).slice(0, 14), slots: daySlots(this.engine, cfg.parking_id, cfg.date, now),
    };
  }
}

/** The whole day for the demo view: closed and past time, existing bookings, live holds. */
export function daySlots(engine: RushEngine, parkingId: string, date: string, now: number) {
  const dayStart = fromIST(date).getTime();
  const snap = engine.snapshot(parkingId, date);
  return snap.slots.map((live, i) => {
    const t = dayStart + i * engine.slotMs;
    const base = engine.baseState(parkingId, t);
    const state = base === "closed" || t + engine.slotMs <= now ? "closed" as const : base === "booked" || live === "booked" ? "booked" as const : live === "held" ? "held" as const : "free" as const;
    return { starts_at: new Date(t).toISOString(), state };
  });
}

export function emptyStats() {
  return {
    arrivals: 0, waiting: 0, shopping: 0, holding: 0, booked: 0, admitted: 0, conflicts_prevented: 0, holds_expired: 0, holds_released: 0,
    admissions_expired: 0, gave_up: 0, left: 0, peak_waiting: 0, avg_wait_seconds: null, max_wait_seconds: null, double_bookings: 0, booked_slots: 0, open_slots: 0,
  };
}

/** Default demo day: tomorrow in Bengaluru, so the whole evening is still ahead. */
export function defaultDemoDate(now = Date.now()) {
  return istParts(now + 86_400_000).date;
}

export interface RushDemoConfig {
  parking_id: string;
  date: string;
  users: number;
  /** Arrivals spread over this many seconds (front-loaded, like a sale opening). */
  arrival_seconds: number;
  capacity: number;
  admit_seconds: number;
  hold_seconds: number;
  /** Share of drivers who pay once they hold. */
  pay_rate: number;
  /** Share who press back and release the hold; the rest let it run out. */
  abandon_rate: number;
}

export interface RushDemoReport {
  server_now: string;
  config: RushDemoConfig | null;
  running: boolean;
  started_at: string | null;
  bots: { total: number; pending: number; active: number; finished: number };
  stats: RushStats;
  history: RushHistoryPoint[];
  events: RushEvent[];
  /** Base day (closed hours and existing bookings) merged with live holds. */
  slots: { starts_at: string; state: "closed" | "free" | "held" | "booked" }[];
}
