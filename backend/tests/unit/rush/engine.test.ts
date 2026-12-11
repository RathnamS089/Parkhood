import { describe, expect, it } from "vitest";
import { RushEngine, type BaseState } from "@backend/lib/rush/engine";
import { fromIST } from "@shared/driver/lib/time";

const DAY = "2027-01-15";
const P = "space-1";
const at = (hhmm: string) => fromIST(DAY, hhmm).getTime();

function setup(opts: { capacity?: number; base?: (t: number) => BaseState; buffer?: number; ghostMs?: number } = {}) {
  let now = at("09:00");
  let n = 0;
  const engine = new RushEngine({
    now: () => now,
    id: () => `id-${++n}`,
    baseState: (_p, t) => opts.base?.(t) ?? "free",
    bufferMs: () => (opts.buffer ?? 0) * 60_000,
    roomDefaults: () => ({ capacity: opts.capacity ?? 2, admitMs: 60_000, holdMs: 120_000, ghostMs: opts.ghostMs ?? 10 * 60_000 }),
  });
  return { engine, advance: (ms: number) => { now += ms; engine.tick(now); }, get now() { return now; } };
}

describe("rush engine: waiting room", () => {
  it("lets drivers straight in while the space is quiet, then queues them in arrival order", () => {
    const { engine } = setup({ capacity: 2 });
    const a = engine.enter(P, DAY, "a"), b = engine.enter(P, DAY, "b"), c = engine.enter(P, DAY, "c"), d = engine.enter(P, DAY, "d");
    expect([a.state, b.state]).toEqual(["admitted", "admitted"]);
    expect([c.state, c.position, d.state, d.position]).toEqual(["waiting", 1, "waiting", 2]);
    expect(engine.ticket(d.id, "d")!.waiting).toBe(2);
  });

  it("keeps your place when you reload (joining twice returns the same ticket)", () => {
    const { engine } = setup({ capacity: 1 });
    engine.enter(P, DAY, "a");
    const first = engine.enter(P, DAY, "b");
    const again = engine.enter(P, DAY, "b");
    expect(again.id).toBe(first.id);
    expect(again.position).toBe(1);
  });

  it("lets the next driver in when someone finishes, leaves, or their turn runs out", () => {
    const s = setup({ capacity: 1 });
    const { engine } = s;
    const a = engine.enter(P, DAY, "a");
    const b = engine.enter(P, DAY, "b");
    const c = engine.enter(P, DAY, "c");
    engine.leave(a.id, "a");
    expect(engine.ticket(b.id, "b")!.state).toBe("admitted");
    s.advance(61_000); // b never picked a time
    expect(engine.ticket(b.id, "b")!.state).toBe("expired");
    expect(engine.ticket(c.id, "c")!.state).toBe("admitted");
  });

  it("drops waiting drivers who closed the page", () => {
    const s = setup({ capacity: 1, ghostMs: 30_000 });
    const { engine } = s;
    engine.enter(P, DAY, "a");
    const ghost = engine.enter(P, DAY, "ghost");
    const alive = engine.enter(P, DAY, "alive");
    for (let i = 0; i < 4; i++) { s.advance(10_000); engine.touch(alive.id, "alive"); }
    expect(engine.ticket(alive.id, "alive")!.position).toBe(1);
    expect(engine.ticket(ghost.id, "ghost")!.state).toBe("left");
  });
});

describe("rush engine: holds", () => {
  it("refuses an overlapping hold and counts it as a conflict prevented", () => {
    const { engine } = setup({ capacity: 5 });
    const a = engine.enter(P, DAY, "a"), b = engine.enter(P, DAY, "b");
    const h = engine.hold({ ticketId: a.id, userId: "a", parkingId: P, start: at("18:00"), end: at("20:00") });
    expect(h.ok).toBe(true);
    const clash = engine.hold({ ticketId: b.id, userId: "b", parkingId: P, start: at("19:30"), end: at("21:00") });
    expect(clash).toMatchObject({ ok: false, code: "taken", blocker: "held" });
    if (!clash.ok && clash.code === "taken") expect(clash.slots).toEqual([39]); // 19:30 is slot 39
    expect(engine.hold({ ticketId: b.id, userId: "b", parkingId: P, start: at("20:00"), end: at("21:00") }).ok).toBe(true);
    expect(engine.stats(P, DAY).conflicts_prevented).toBe(1);
    expect(engine.stats(P, DAY).double_bookings).toBe(0);
  });

  it("respects the space's buffer between bookings", () => {
    const { engine } = setup({ capacity: 5, buffer: 15 });
    const a = engine.enter(P, DAY, "a"), b = engine.enter(P, DAY, "b");
    expect(engine.hold({ ticketId: a.id, userId: "a", parkingId: P, start: at("18:00"), end: at("19:00") }).ok).toBe(true);
    expect(engine.hold({ ticketId: b.id, userId: "b", parkingId: P, start: at("19:00"), end: at("20:00") }).ok).toBe(false);
    expect(engine.hold({ ticketId: b.id, userId: "b", parkingId: P, start: at("19:30"), end: at("20:00") }).ok).toBe(true);
  });

  it("refuses closed hours and existing bookings from the space itself", () => {
    const { engine } = setup({ capacity: 5, base: (t) => (t < at("06:00") ? "closed" : t >= at("12:00") && t < at("13:00") ? "booked" : "free") });
    const a = engine.enter(P, DAY, "a");
    expect(engine.hold({ ticketId: a.id, userId: "a", parkingId: P, start: at("05:00"), end: at("07:00") })).toMatchObject({ ok: false, blocker: "closed" });
    expect(engine.hold({ ticketId: a.id, userId: "a", parkingId: P, start: at("11:00"), end: at("12:30") })).toMatchObject({ ok: false, blocker: "booked" });
  });

  it("makes you wait your turn before holding while there's a line", () => {
    const { engine } = setup({ capacity: 1 });
    engine.enter(P, DAY, "a");
    const b = engine.enter(P, DAY, "b");
    expect(engine.hold({ ticketId: b.id, userId: "b", parkingId: P, start: at("18:00"), end: at("19:00") })).toMatchObject({ ok: false, code: "queue" });
  });

  it("puts an expired hold back on sale and lets the next driver in", () => {
    const s = setup({ capacity: 1 });
    const { engine } = s;
    const a = engine.enter(P, DAY, "a"), b = engine.enter(P, DAY, "b");
    const h = engine.hold({ ticketId: a.id, userId: "a", parkingId: P, start: at("18:00"), end: at("19:00") });
    expect(engine.snapshot(P, DAY, "b").slots[36]).toBe("held");
    s.advance(121_000);
    expect(engine.snapshot(P, DAY, "b").slots[36]).toBe("free");
    expect(engine.ticket(b.id, "b")!.state).toBe("admitted");
    if (h.ok) expect(engine.confirm(h.hold.id, "a")).toMatchObject({ ok: false, code: "expired" });
    expect(engine.stats(P, DAY).holds_expired).toBe(1);
  });

  it("turns a paid hold into a booking, and releasing gives the time back but keeps your turn", () => {
    const { engine } = setup({ capacity: 1 });
    const a = engine.enter(P, DAY, "a");
    const h1 = engine.hold({ ticketId: a.id, userId: "a", parkingId: P, start: at("18:00"), end: at("19:00") });
    if (!h1.ok) throw new Error("hold failed");
    const rel = engine.release(h1.hold.id, "a");
    expect(rel.ok && rel.ticket.state).toBe("admitted");
    expect(engine.snapshot(P, DAY, "a").slots[36]).toBe("free");
    const h2 = engine.hold({ ticketId: a.id, userId: "a", parkingId: P, start: at("18:30"), end: at("19:30") });
    if (!h2.ok) throw new Error("hold failed");
    expect(engine.snapshot(P, DAY, "a").mine).toEqual([37, 38]);
    expect(engine.snapshot(P, DAY, "other").slots[37]).toBe("held");
    expect(engine.confirm(h2.hold.id, "a")).toMatchObject({ ok: true, hold: { state: "booked" }, ticket: { state: "done" } });
    expect(engine.snapshot(P, DAY, "other").slots[37]).toBe("booked");
  });

  it("moving your hold to a new time releases the old one atomically", () => {
    const { engine } = setup({ capacity: 2 });
    const a = engine.enter(P, DAY, "a");
    engine.hold({ ticketId: a.id, userId: "a", parkingId: P, start: at("18:00"), end: at("19:00") });
    expect(engine.hold({ ticketId: a.id, userId: "a", parkingId: P, start: at("18:30"), end: at("19:30") }).ok).toBe(true);
    expect(engine.liveClaims(P)).toHaveLength(1);
  });

  it("never lets another driver confirm or release your hold", () => {
    const { engine } = setup();
    const a = engine.enter(P, DAY, "a");
    const h = engine.hold({ ticketId: a.id, userId: "a", parkingId: P, start: at("18:00"), end: at("19:00") });
    if (!h.ok) throw new Error("hold failed");
    expect(engine.confirm(h.hold.id, "mallory")).toMatchObject({ ok: false, code: "not_found" });
    expect(engine.release(h.hold.id, "mallory")).toMatchObject({ ok: false, code: "not_found" });
  });
});
