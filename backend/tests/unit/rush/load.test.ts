/**
 * Load-style tests for the rush engine: thousands of drivers flood one space.
 * Each test checks the result independently of the engine's own audit:
 * every pair of live holds/bookings is compared, so a single overlap fails.
 */
import { describe, expect, it } from "vitest";
import { RushEngine, type BaseState } from "@backend/lib/rush/engine";
import { RushSimulator, rng } from "./simulator";
import { fromIST } from "@shared/driver/lib/time";

const DAY = "2027-01-15";
const P = "popular-space";
const SLOT = 30 * 60_000;

function overlaps(claims: { start: number; end: number; blockedEnd: number }[]) {
  let n = 0;
  for (let i = 0; i < claims.length; i++) {
    for (let j = i + 1; j < claims.length; j++) {
      const a = claims[i], b = claims[j];
      if (a.start < b.blockedEnd && b.start < a.blockedEnd) n++;
    }
  }
  return n;
}

function engineAt(clock: { now: number }, base: (t: number) => BaseState = () => "free", bufferMin = 0) {
  return new RushEngine({ now: () => clock.now, baseState: (_p, t) => base(t), bufferMs: () => bufferMin * 60_000 });
}

describe("rush load: no double bookings", () => {
  it("2,000 drivers grabbing random windows in a random order: every overlap is refused", () => {
    const clock = { now: fromIST(DAY, "08:00").getTime() };
    const engine = engineAt(clock, () => "free", 15);
    engine.configure(P, DAY, { capacity: 2_000, holdMs: 60 * 60_000, admitMs: 60 * 60_000 });
    const rand = rng(42);
    const dayStart = fromIST(DAY).getTime();
    let ok = 0, refused = 0;
    const tickets = Array.from({ length: 2_000 }, (_, i) => engine.enter(P, DAY, `u${i}`));
    for (let i = 0; i < tickets.length; i++) {
      const start = dayStart + Math.floor(rand() * 44) * SLOT;
      const len = 1 + Math.floor(rand() * 4);
      const r = engine.hold({ ticketId: tickets[i].id, userId: `u${i}`, parkingId: P, start, end: start + len * SLOT });
      if (r.ok) {
        ok++;
        if (rand() < 0.5) engine.confirm(r.hold.id, `u${i}`);
      } else refused++;
    }
    const live = engine.liveClaims(P);
    expect(ok + refused).toBe(2_000);
    expect(refused).toBeGreaterThan(1_900); // a 24 h day only fits so many
    expect(live.length).toBe(ok);
    expect(overlaps(live)).toBe(0);
    expect(engine.stats(P, DAY).conflicts_prevented).toBe(refused);
    expect(engine.stats(P, DAY).double_bookings).toBe(0);
  });

  it("everyone wants 7 PM: exactly one driver gets it, the rest are refused", async () => {
    const clock = { now: fromIST(DAY, "08:00").getTime() };
    const engine = engineAt(clock);
    engine.configure(P, DAY, { capacity: 500 });
    const start = fromIST(DAY, "19:00").getTime();
    // Fire 500 "requests" concurrently, as the route handlers would.
    const results = await Promise.all(Array.from({ length: 500 }, async (_, i) => {
      await Promise.resolve();
      const t = engine.enter(P, DAY, `u${i}`);
      return engine.hold({ ticketId: t.id, userId: `u${i}`, parkingId: P, start, end: start + 2 * SLOT });
    }));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.code === "taken")).toHaveLength(499);
  });

  it("a full simulated rush (1,000 drivers, short holds, payers, quitters and no-pays) ends with zero double bookings", () => {
    const clock = { now: fromIST(DAY, "07:00").getTime() };
    // Space open 06:00–24:00 with some existing bookings, like the mock listings.
    const dayStart = fromIST(DAY).getTime();
    const base = (t: number): BaseState => {
      const i = Math.round((t - fromIST(new Date(t + 5.5 * 3_600_000).toISOString().slice(0, 10)).getTime()) / SLOT);
      if (i < 12) return "closed";
      return [20, 21, 30, 31, 32].includes(i) && t >= dayStart && t < dayStart + 86_400_000 ? "booked" : "free";
    };
    const engine = engineAt(clock, base, 15);
    const sim = new RushSimulator(engine, () => clock.now, 7);
    sim.start({ parking_id: P, date: DAY, users: 1_000, arrival_seconds: 30, capacity: 15, admit_seconds: 20, hold_seconds: 30, pay_rate: 0.55, abandon_rate: 0.25 });
    let peakWaiting = 0;
    let maxShopping = 0;
    for (let step = 0; step < 20_000 && sim.running; step++) {
      clock.now += 100;
      engine.tick(clock.now);
      sim.step();
      const s = engine.snapshot(P, DAY);
      if (step % 10 === 0) {
        const st = engine.stats(P, DAY);
        peakWaiting = Math.max(peakWaiting, st.waiting);
        maxShopping = Math.max(maxShopping, st.shopping);
        expect(overlaps(engine.liveClaims(P))).toBe(0);
      }
      expect(s.slots).toHaveLength(48);
    }
    const st = engine.stats(P, DAY);
    expect(sim.running).toBe(false);
    expect(st.arrivals).toBe(1_000);
    expect(peakWaiting).toBeGreaterThan(100); // the line really formed
    expect(maxShopping).toBeLessThanOrEqual(15); // never more inside than capacity
    expect(st.booked).toBeGreaterThan(5);
    expect(st.conflicts_prevented).toBeGreaterThan(0);
    expect(st.holds_expired).toBeGreaterThan(0);
    expect(st.double_bookings).toBe(0);
    const booked = engine.liveClaims(P).filter((c) => c.state === "booked");
    expect(booked).toHaveLength(st.booked);
    expect(overlaps(booked)).toBe(0);
    // No booking sits on the space's own booked or closed time.
    for (const c of booked) for (let t = c.start; t < c.end; t += SLOT) expect(base(t)).toBe("free");
  });
});
