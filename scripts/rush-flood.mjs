#!/usr/bin/env node
/**
 * Flood test: hundreds of virtual drivers hit a running ParkFee server (mock
 * mode) over real HTTP at the same moment, all after one popular space and
 * day. Each one joins the line, waits its turn, reads the live timeline,
 * tries to hold a time, then pays, presses back, or lets the hold run out.
 *
 * At the end it checks, from the drivers' own receipts, that no two paid
 * bookings overlap, and compares with the server's audit. Exit code 1 if a
 * double booking is found.
 *
 *   npm run dev                                 # in one terminal (mock mode)
 *   npm run demo:flood -- --users 500           # in another
 *
 * Options: --base http://localhost:3000  --users 300  --space <listing id>
 *          --date YYYY-MM-DD (default tomorrow, IST)  --capacity 15
 *          --hold 30 (seconds)  --admit 20 (seconds)  --pay 0.6  --abandon 0.2
 * Open /demo/rush on the same server while it runs to watch the line.
 */
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]?.startsWith("--") ? "true" : all[i + 1]]] : acc), []));
const BASE = (args.base ?? "http://localhost:3000").replace(/\/$/, "");
const USERS = Number(args.users ?? 300);
const SPACE = args.space ?? "6b1f0c2e-8a4d-4c7e-9f00-000000000001";
const CAPACITY = Number(args.capacity ?? 15);
const HOLD_S = Number(args.hold ?? 30);
const ADMIT_S = Number(args.admit ?? 20);
const PAY = Number(args.pay ?? 0.6);
const ABANDON = Number(args.abandon ?? 0.2);
const DAY = args.date ?? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() + 86_400_000));
const SLOT = 30 * 60_000;
const dayStart = Date.parse(`${DAY}T00:00:00+05:30`);
const run = Date.now().toString(36);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (a, b) => a + Math.random() * (b - a);
const lat = { enter: [], snapshot: [], hold: [], confirm: [], release: [] };
const count = { requests: 0, http_errors: 0, admitted: 0, holds: 0, taken: 0, booked: 0, released: 0, let_expire: 0, gave_up: 0, timed_out: 0, late_pay_refused: 0 };
const receipts = [];

async function call(kind, path, { method = "GET", body, client } = {}) {
  const url = new URL(BASE + path);
  if (method === "GET") url.searchParams.set("client_id", client);
  const t0 = performance.now();
  count.requests++;
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json", origin: BASE },
    body: method === "POST" ? JSON.stringify({ client_id: client, ...body }) : undefined,
  }).catch((e) => ({ ok: false, status: 0, json: async () => ({ error: { message: e.message } }) }));
  if (lat[kind]) lat[kind].push(performance.now() - t0);
  const json = await res.json().catch(() => ({}));
  if (!res.ok && res.status !== 409) count.http_errors++;
  return { ok: res.ok, status: res.status, data: json.data, error: json.error };
}

function freeStarts(snap, len, now) {
  const ok = snap.slots.map((s, i) => s === "free" && (snap.base?.[i] ?? "free") === "free" && dayStart + i * SLOT >= now);
  const starts = [];
  for (let i = 0; i + len <= ok.length; i++) if (ok.slice(i, i + len).every(Boolean)) starts.push(i);
  const peak = starts.filter((i) => i >= 34 && i <= 42);
  return peak.length && Math.random() < 0.8 ? peak : starts;
}

async function driver(i) {
  const client = `flood-${run}-${i}`;
  await sleep(jitter(0, 3000) * Math.random()); // everyone piles in within ~3 s
  const enter = await call("enter", "/api/rush/enter", { method: "POST", client, body: { parking_id: SPACE, date: DAY } });
  if (!enter.ok) return;
  let ticket = enter.data;
  const deadline = Date.now() + 8 * 60_000;
  while (ticket.state === "waiting" && Date.now() < deadline) {
    await sleep(jitter(600, 1400));
    const s = await call("snapshot", `/api/rush/snapshot?parking_id=${SPACE}&date=${DAY}&ticket_id=${ticket.id}`, { client });
    if (s.ok && s.data.ticket) ticket = s.data.ticket;
  }
  if (ticket.state === "waiting") { count.timed_out++; await call("leave", "/api/rush/leave", { method: "POST", client, body: { ticket_id: ticket.id } }); return; }
  if (ticket.state !== "admitted") return;
  count.admitted++;
  let len = 2 + Math.floor(Math.random() * 4);
  for (let attempt = 0; attempt < 3; attempt++) {
    await sleep(jitter(300, 2500)); // looking at the timeline
    const s = await call("snapshot", `/api/rush/snapshot?parking_id=${SPACE}&date=${DAY}&ticket_id=${ticket.id}&include_base=1`, { client });
    if (!s.ok) return;
    let starts = freeStarts(s.data, len, Date.now());
    if (!starts.length && len > 2) { len = 2; starts = freeStarts(s.data, len, Date.now()); }
    if (!starts.length) break;
    const pick = starts[Math.floor(Math.random() * starts.length)];
    const starts_at = new Date(dayStart + pick * SLOT).toISOString(), ends_at = new Date(dayStart + (pick + len) * SLOT).toISOString();
    const h = await call("hold", "/api/rush/holds", { method: "POST", client, body: { ticket_id: ticket.id, parking_id: SPACE, starts_at, ends_at } });
    if (h.status === 409 && h.error?.code === "taken") { count.taken++; continue; }
    if (!h.ok) return;
    count.holds++;
    const r = Math.random();
    if (r < PAY) {
      await sleep(jitter(1000, Math.max(1500, HOLD_S * 600)));
      const c = await call("confirm", `/api/rush/holds/${h.data.hold.id}/confirm`, { method: "POST", client });
      if (c.ok) { count.booked++; receipts.push({ client, starts_at, ends_at }); } else count.late_pay_refused++;
    } else if (r < PAY + ABANDON) {
      await sleep(jitter(500, 4000));
      await call("release", `/api/rush/holds/${h.data.hold.id}/release`, { method: "POST", client });
      count.released++;
      await call("leave", "/api/rush/leave", { method: "POST", client, body: { ticket_id: ticket.id } });
    } else count.let_expire++;
    return;
  }
  count.gave_up++;
  await call("leave", "/api/rush/leave", { method: "POST", client, body: { ticket_id: ticket.id } });
}

function pct(a, p) {
  if (!a.length) return "–";
  const s = [...a].sort((x, y) => x - y);
  return `${s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))].toFixed(0)} ms`;
}

async function main() {
  console.log(`Flooding ${BASE} with ${USERS} drivers → space ${SPACE.slice(-4)} on ${DAY} (capacity ${CAPACITY}, holds ${HOLD_S} s)`);
  const cfg = await call("configure", "/api/rush/demo", { method: "POST", client: "flood-admin", body: { action: "configure", config: { parking_id: SPACE, date: DAY, capacity: CAPACITY, admit_seconds: ADMIT_S, hold_seconds: HOLD_S } } });
  if (!cfg.ok) { console.error("Couldn't configure the room:", cfg.error?.message ?? cfg.status, "(is the server running in mock mode?)"); process.exit(2); }
  const t0 = Date.now();
  const ticker = setInterval(() => process.stdout.write(`\r  ${((Date.now() - t0) / 1000).toFixed(0)} s · requests ${count.requests} · let in ${count.admitted} · holds ${count.holds} · clashes refused ${count.taken} · booked ${count.booked}   `), 1000);
  await Promise.all(Array.from({ length: USERS }, (_, i) => driver(i)));
  clearInterval(ticker);
  await sleep(HOLD_S * 1000 + 500); // let unpaid holds run out so the audit sees the final day
  const audit = await call("audit", "/api/rush/demo", { method: "POST", client: "flood-admin", body: { action: "audit", config: { parking_id: SPACE, date: DAY } } });

  // Independent check from the drivers' own receipts: no two paid bookings may overlap.
  let overlaps = 0;
  const rs = receipts.map((r) => [Date.parse(r.starts_at), Date.parse(r.ends_at)]).sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < rs.length; i++) if (rs[i][0] < rs[i - 1][1]) overlaps++;

  const st = audit.data?.stats ?? {};
  console.log(`\n\nDone in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${count.requests} requests (${count.http_errors} errors)`);
  console.table({
    "Drivers": USERS, "Let in": count.admitted, "Holds": count.holds, "Clashes refused (409)": count.taken, "Paid bookings": count.booked,
    "Released (pressed back)": count.released, "Let hold run out": count.let_expire, "Paid too late, refused": count.late_pay_refused,
    "Gave up (sold out)": count.gave_up, "Still in line at timeout": count.timed_out, "Peak line (server)": st.peak_waiting,
  });
  console.table({
    enter: { p50: pct(lat.enter, 50), p95: pct(lat.enter, 95) }, snapshot: { p50: pct(lat.snapshot, 50), p95: pct(lat.snapshot, 95) },
    hold: { p50: pct(lat.hold, 50), p95: pct(lat.hold, 95) }, confirm: { p50: pct(lat.confirm, 50), p95: pct(lat.confirm, 95) },
  });
  console.log(`Double bookings: ${overlaps} from receipts, ${st.double_bookings ?? "?"} from the server audit. Server has ${audit.data?.bookings?.length ?? "?"} paid bookings, receipts show ${receipts.length}.`);
  if (overlaps || st.double_bookings) { console.error("FAIL: double booking found"); process.exit(1); }
  console.log("PASS: zero double bookings");
}

main().catch((e) => { console.error(e); process.exit(2); });
