"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ExternalLink, Play, RotateCcw, Square } from "lucide-react";
import { toast } from "sonner";
import { addDays, fmtTime, fromIST, istParts, relativeDay } from "@/driver/lib/time";
import { errorMessage } from "@/driver/services";
import { rushService } from "@/driver/services/rush";
import { MOCK_LISTINGS } from "@/driver/services/mock/fixtures";
import type { RushDemoReport, RushHistoryPoint } from "@/lib/rush/types";
import { cn } from "@/lib/utils";
import { AppHeader } from "../shell";
import { LiveDot } from "../rush";
import { Button, Card, ClientOnly, Segmented, Select } from "../ui";

const SPACES = MOCK_LISTINGS.filter((l) => l.instant_book);
const DRIVERS = [["100", "100"], ["300", "300"], ["1000", "1,000"]] as const;
const CAPACITY = [["5", "5"], ["12", "12"], ["25", "25"]] as const;
const HOLD = [["20", "20 s"], ["40", "40 s"], ["90", "90 s"]] as const;

function duration(s: number | null) {
  if (s == null) return "–";
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${s % 60} s`;
}

/**
 * Rush hour simulator (mock mode): hundreds of pretend drivers go after one
 * popular space at once, through the same line, holds and bookings the app
 * uses. Shows the line forming, holds, conflicts the engine refused, and the
 * double-booking audit, live.
 */
export function RushDemoScreen() {
  const [report, setReport] = useState<RushDemoReport | null>(null);
  const [space, setSpace] = useState(SPACES[0].id);
  const [today] = useState(() => istParts(Date.now()).date);
  const [date, setDate] = useState(() => addDays(today, 1));
  const [users, setUsers] = useState<(typeof DRIVERS)[number][0]>("300");
  const [capacity, setCapacity] = useState<(typeof CAPACITY)[number][0]>("12");
  const [hold, setHold] = useState<(typeof HOLD)[number][0]>("40");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    rushService.demo.report().then(setReport).catch(() => {});
    return rushService.demo.subscribe(setReport);
  }, []);

  // Follow the run that's on the server (e.g. started from another tab or the flood script).
  const cfg = report?.config;
  useEffect(() => {
    if (!cfg) return;
    /* eslint-disable react-hooks/set-state-in-effect -- mirrors the server's current run in the controls */
    setSpace(cfg.parking_id);
    setDate(cfg.date);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [cfg?.parking_id, cfg?.date]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(fn: () => Promise<RushDemoReport>) {
    setBusy(true);
    try { setReport(await fn()); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }
  const start = () => act(() => rushService.demo.start({ parking_id: space, date, users: Number(users), capacity: Number(capacity), hold_seconds: Number(hold), admit_seconds: Math.max(15, Math.round(Number(hold) * 0.6)) }));

  const s = report?.stats;
  const listing = SPACES.find((l) => l.id === (cfg?.parking_id ?? space));
  const running = Boolean(report?.running);
  const joinHref = `/parking/${cfg?.parking_id ?? space}/availability?start=${encodeURIComponent(fromIST(cfg?.date ?? date, "18:00").toISOString())}&end=${encodeURIComponent(fromIST(cfg?.date ?? date, "19:00").toISOString())}`;
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));

  return (
    <div className="pb-16">
      <AppHeader title="Rush hour simulator" subtitle="Hundreds of drivers go after one space at once" wide />
      <div className="mx-auto max-w-6xl space-y-6 px-4 md:px-6">
        <Card className="space-y-5 p-5">
          <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
            <label className="space-y-1.5"><span className="text-sm font-medium">Space</span>
              <Select value={space} onChange={(e) => setSpace(e.target.value)} disabled={running}>
                {SPACES.map((l) => <option key={l.id} value={l.id}>{l.title} · {l.approx_area}</option>)}
              </Select>
            </label>
            <label className="space-y-1.5"><span className="text-sm font-medium">Day</span>
              <ClientOnly fallback={<Select disabled><option>…</option></Select>}>
                <Select value={date} onChange={(e) => setDate(e.target.value)} disabled={running}>
                  {days.map((d) => <option key={d} value={d}>{relativeDay(d)}</option>)}
                </Select>
              </ClientOnly>
            </label>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5"><span className="text-sm font-medium">Drivers</span><Segmented label="Drivers" value={users} onChange={setUsers} options={DRIVERS.map(([value, label]) => ({ value, label }))} /></div>
            <div className="space-y-1.5"><span className="text-sm font-medium">Let in at once</span><Segmented label="Let in at once" value={capacity} onChange={setCapacity} options={CAPACITY.map(([value, label]) => ({ value, label }))} /></div>
            <div className="space-y-1.5"><span className="text-sm font-medium">Hold length</span><Segmented label="Hold length" value={hold} onChange={setHold} options={HOLD.map(([value, label]) => ({ value, label }))} /></div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {running
              ? <Button onClick={() => void act(rushService.demo.stop)} loading={busy} variant="outline"><Square />Stop</Button>
              : <Button onClick={() => void start()} loading={busy}><Play />Start the rush</Button>}
            <Button variant="ghost" onClick={() => void act(rushService.demo.reset)} disabled={busy || !cfg}><RotateCcw />Reset</Button>
            <Link href={joinHref} target="_blank" className="ml-auto inline-flex items-center gap-1.5 text-sm font-medium text-accent-text">
              Join the line yourself<ExternalLink className="size-3.5" />
            </Link>
          </div>
          <p className="text-[13px] text-muted-foreground">
            Simulated drivers run on this server and use the same line, holds and bookings as the app. Demo timing: holds last {hold} s instead of 10 min. Mock data only.
          </p>
        </Card>

        <section aria-label="Live results" className="space-y-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-[20px] font-semibold tracking-[-0.015em]">{listing?.title ?? "Pick a space"}</h2>
            {cfg && <span className="text-sm text-muted-foreground">{relativeDay(cfg.date)} · {report?.bots.total.toLocaleString("en-IN")} drivers</span>}
            {running && <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground"><LiveDot />Running</span>}
            {cfg && !running && <span className="text-sm text-muted-foreground">Finished</span>}
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat label="In line" value={s?.waiting ?? 0} />
            <Stat label="Choosing now" value={s?.shopping ?? 0} hint={cfg ? `of ${cfg.capacity} at once` : undefined} />
            <Stat label="On hold" value={s?.holding ?? 0} hint="paying now" />
            <Stat label="Booked" value={s?.booked ?? 0} hint={s?.open_slots ? `${Math.round((s.booked_slots / s.open_slots) * 100)}% of the day` : undefined} />
            <Stat label="Clashes refused" value={s?.conflicts_prevented ?? 0} hint="same time, someone else first" />
            <Stat label="Double bookings" value={s?.double_bookings ?? 0} good={(s?.double_bookings ?? 0) === 0} hint={(s?.double_bookings ?? 0) === 0 ? "Audit passed" : "Audit failed"} />
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
          <Card className="space-y-4 p-5">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="font-semibold">Drivers in line</h3>
              <span className="text-sm text-muted-foreground">Peak {s?.peak_waiting ?? 0}</span>
            </div>
            <LineChart points={report?.history ?? []} />
          </Card>
          <Card className="p-5">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <Fact label="Arrived" value={arrived(s?.arrivals ?? 0, report?.bots.total ?? 0)} />
              <Fact label="Let in" value={s?.admitted ?? 0} />
              <Fact label="Holds ran out" value={s?.holds_expired ?? 0} />
              <Fact label="Holds released" value={s?.holds_released ?? 0} />
              <Fact label="Turns ran out" value={s?.admissions_expired ?? 0} />
              <Fact label="Gave up, sold out" value={s?.gave_up ?? 0} />
              <Fact label="Average wait" value={duration(s?.avg_wait_seconds ?? null)} />
              <Fact label="Longest wait" value={duration(s?.max_wait_seconds ?? null)} />
            </dl>
          </Card>
        </div>

        <Card className="space-y-3 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h3 className="font-semibold">The day, live</h3>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
              {([["free", "Free"], ["held", "On hold"], ["booked", "Booked"], ["closed", "Closed or past"]] as const).map(([k, l]) => (
                <li key={k} className="inline-flex items-center gap-1.5"><span className={cn("size-3 rounded-sm", DAY_COLOR[k])} />{l}</li>
              ))}
            </ul>
          </div>
          <DayStrip slots={report?.slots ?? []} />
        </Card>

        <Card className="p-5">
          <h3 className="font-semibold">What just happened</h3>
          {report?.events.length ? (
            <ol className="mt-3 divide-y divide-border text-sm">
              {report.events.map((e, i) => (
                <li key={`${e.at}-${i}`} className="flex gap-3 py-2">
                  <span className="w-20 shrink-0 tabular-nums text-muted-foreground">{new Date(e.at).toLocaleTimeString("en-IN", { hour12: false })}</span>
                  <span className={cn(e.kind === "conflict" && "font-medium")}>{e.text}</span>
                </li>
              ))}
            </ol>
          ) : <p className="mt-2 text-sm text-muted-foreground">Start the rush to see drivers arrive.</p>}
        </Card>
      </div>
    </div>
  );
}

function Stat({ label, value, hint, good }: { label: string; value: number; hint?: string; good?: boolean }) {
  return (
    <Card className="p-4">
      <p className="text-[13px] text-muted-foreground">{label}</p>
      <p className="mt-1 flex items-center gap-2 text-[34px] font-semibold leading-none tracking-[-0.02em] tabular-nums">
        {value.toLocaleString("en-IN")}
        {good && <CheckCircle2 className="size-6 text-accent-text" aria-hidden />}
      </p>
      {hint && <p className={cn("mt-1.5 text-xs", good ? "font-medium text-accent-text" : "text-muted-foreground")}>{hint}</p>}
    </Card>
  );
}

/** "150 / 300" while simulated drivers arrive; real drivers who joined are counted on top. */
function arrived(n: number, bots: number) {
  if (n <= bots) return `${n} / ${bots}`;
  return <>{bots} <span className="text-xs font-normal text-muted-foreground">+ {n - bots} real</span></>;
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-[17px] font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

const DAY_COLOR = {
  free: "bg-[var(--slot-available)]",
  held: "bg-[var(--slot-held)]",
  booked: "bg-[var(--slot-booked)]",
  closed: "bg-[var(--slot-unavailable)] bg-[repeating-linear-gradient(135deg,transparent_0_4px,rgb(0_0_0/0.06)_4px_6px)]",
} as const;

function DayStrip({ slots }: { slots: RushDemoReport["slots"] }) {
  if (!slots.length) return <div className="h-12 rounded-lg bg-field" />;
  return (
    <div>
      <div className="flex gap-[2px]" role="img" aria-label={`Day status: ${slots.filter((x) => x.state === "booked").length} slots booked, ${slots.filter((x) => x.state === "held").length} on hold, ${slots.filter((x) => x.state === "free").length} free`}>
        {slots.map((x) => (
          <span key={x.starts_at} title={`${fmtTime(x.starts_at)} · ${x.state}`} className={cn("h-12 min-w-0 flex-1 rounded-[3px] transition-colors duration-300", DAY_COLOR[x.state], x.state === "held" && "pf-held")} />
        ))}
      </div>
      <div className="mt-1.5 flex text-[11px] text-muted-foreground" aria-hidden>
        {slots.map((x) => {
          const m = istParts(x.starts_at).minutesOfDay;
          return <span key={x.starts_at} className="min-w-0 flex-1 overflow-visible whitespace-nowrap">{m % 180 === 0 ? fmtTime(x.starts_at).replace(":00", "") : ""}</span>;
        })}
      </div>
    </div>
  );
}

const SERIES = "var(--chart-1)";

/** One series (drivers in line) over the run, with a hover crosshair. */
function LineChart({ points }: { points: RushHistoryPoint[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = 220, L = 40, R = 12, T = 12, B = 24;
  const geo = useMemo(() => {
    if (points.length < 2) return null;
    const t0 = points[0].t, t1 = points[points.length - 1].t;
    const maxY = Math.max(10, ...points.map((p) => p.waiting));
    const step = maxY <= 50 ? 10 : maxY <= 200 ? 50 : maxY <= 1000 ? 200 : 500;
    const top = Math.ceil(maxY / step) * step;
    const x = (t: number) => L + ((t - t0) / Math.max(1, t1 - t0)) * (w - L - R);
    const y = (v: number) => T + (1 - v / top) * (H - T - B);
    const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.waiting).toFixed(1)}`).join("");
    const area = `${line}L${x(t1).toFixed(1)},${y(0)}L${x(t0).toFixed(1)},${y(0)}Z`;
    const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step);
    const span = (t1 - t0) / 1000;
    const xt = span > 240 ? 60 : span > 60 ? 30 : 10;
    const xticks = Array.from({ length: Math.floor(span / xt) + 1 }, (_, i) => t0 + i * xt * 1000);
    return { x, y, line, area, ticks, xticks, t0 };
  }, [points, w]);

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!geo) return;
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(geo.x(points[i].t) - px) < Math.abs(geo.x(points[best].t) - px)) best = i;
    setHover(best);
  }
  const hp = hover != null ? points[hover] : null;

  return (
    <div ref={box} className="relative [--chart-1:#257de0] dark:[--chart-1:#338ced]">
      {!geo ? (
        <div className="grid h-[220px] place-items-center rounded-xl bg-field text-sm text-muted-foreground">The line chart fills in as drivers arrive.</div>
      ) : (
        <svg width={w} height={H} className="block touch-none select-none" onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label={`Drivers in line over time. Latest ${points.at(-1)!.waiting}, peak ${Math.max(...points.map((p) => p.waiting))}.`}>
          {geo.ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={w - R} y1={geo.y(v)} y2={geo.y(v)} stroke="currentColor" strokeOpacity={v === 0 ? 0.25 : 0.08} />
              <text x={L - 8} y={geo.y(v)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">{v}</text>
            </g>
          ))}
          {geo.xticks.map((t) => (
            <text key={t} x={geo.x(t)} y={H - 6} textAnchor="middle" className="fill-muted-foreground text-[11px] tabular-nums">{Math.round((t - geo.t0) / 1000)} s</text>
          ))}
          <path d={geo.area} fill={SERIES} fillOpacity={0.12} />
          <path d={geo.line} fill="none" stroke={SERIES} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {hp && (
            <g>
              <line x1={geo.x(hp.t)} x2={geo.x(hp.t)} y1={T} y2={H - B} stroke="currentColor" strokeOpacity={0.3} />
              <circle cx={geo.x(hp.t)} cy={geo.y(hp.waiting)} r={4.5} fill={SERIES} stroke="var(--card)" strokeWidth={2} />
            </g>
          )}
        </svg>
      )}
      {hp && geo && (
        <div className="pointer-events-none absolute top-2 rounded-xl border border-border bg-card px-3 py-2 text-xs shadow-[0_8px_30px_rgb(0_0_0/0.12)]" style={{ left: Math.min(Math.max(geo.x(hp.t) + 12, 0), w - 170) }}>
          <p className="font-medium tabular-nums">{Math.round((hp.t - geo.t0) / 1000)} s in</p>
          <p className="tabular-nums">{hp.waiting} in line</p>
          <p className="tabular-nums text-muted-foreground">{hp.shopping} choosing · {hp.holding} on hold · {hp.booked} booked</p>
        </div>
      )}
      <table className="sr-only">
        <caption>Drivers in line, last samples</caption>
        <thead><tr><th>Seconds in</th><th>In line</th><th>Choosing</th><th>Booked</th></tr></thead>
        <tbody>{points.slice(-10).map((p) => <tr key={p.t}><td>{geo ? Math.round((p.t - geo.t0) / 1000) : 0}</td><td>{p.waiting}</td><td>{p.shopping}</td><td>{p.booked}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
