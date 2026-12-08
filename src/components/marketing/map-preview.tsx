"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Footprints, Umbrella, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

type Vehicle = "bike" | "hatch" | "suv";
interface Spot {
  id: string;
  x: number;
  y: number;
  price: number;
  walk: number;
  covered: boolean;
  ev: boolean;
  fits: Vehicle[];
  bookedFrom?: number; // hour (24h) the slot is already taken from
}

// Illustrative example spots for the landing page only. Not real listings.
const SPOTS: Spot[] = [
  { id: "a", x: 300, y: 150, price: 40, walk: 3, covered: true, ev: false, fits: ["bike", "hatch", "suv"] },
  { id: "b", x: 455, y: 115, price: 30, walk: 6, covered: false, ev: false, fits: ["bike", "hatch"], bookedFrom: 20 },
  { id: "c", x: 520, y: 260, price: 50, walk: 4, covered: true, ev: true, fits: ["hatch", "suv"] },
  { id: "d", x: 210, y: 285, price: 25, walk: 8, covered: false, ev: false, fits: ["bike"] },
  { id: "e", x: 395, y: 330, price: 45, walk: 5, covered: true, ev: false, fits: ["hatch", "suv"], bookedFrom: 18 },
  { id: "f", x: 130, y: 120, price: 35, walk: 9, covered: false, ev: true, fits: ["bike", "hatch", "suv"], bookedFrom: 22 },
];
const DEST = { x: 360, y: 225 };
const TIMES = [18, 20, 22] as const;
const VEHICLES: [Vehicle, string][] = [["bike", "Bike"], ["hatch", "Hatchback"], ["suv", "SUV"]];

function Chip({ on, children, onClick }: { on: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cn("rounded-full border-2 px-3.5 py-1.5 text-sm font-semibold transition-colors active:scale-95",
        on ? "border-foreground bg-primary text-primary-foreground" : "border-foreground/25 hover:border-foreground")}>
      {children}
    </button>
  );
}

/** Interactive illustration of search: pick a time and vehicle, see which spots are free and fit. */
export function MapPreview() {
  const [hour, setHour] = useState<number>(18);
  const [vehicle, setVehicle] = useState<Vehicle>("hatch");
  const [selected, setSelected] = useState<string | null>("a");

  const ok = (s: Spot) => s.fits.includes(vehicle) && !(s.bookedFrom !== undefined && hour >= s.bookedFrom);
  const available = SPOTS.filter(ok).length;
  const sel = SPOTS.find((s) => s.id === selected) ?? null;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="relative overflow-hidden rounded-[28px] bg-[#dfe7e2] dark:bg-[#0c1d38]">
        <svg viewBox="0 0 640 420" className="block h-auto w-full" role="img" aria-label="Example map of parking spots around a destination">
          {/* Blocks */}
          {[[40, 40, 150, 120], [220, 30, 170, 90], [420, 30, 180, 120], [40, 200, 130, 180], [250, 160, 70, 50], [440, 180, 160, 70], [200, 300, 150, 90], [440, 290, 160, 100]].map(([x, y, w, h], i) => (
            <rect key={i} x={x} y={y} width={w} height={h} rx={14} className="fill-[#c9d6ce] dark:fill-[#132a4c]" />
          ))}
          {/* Park */}
          <rect x={250} y={225} width={70} height={55} rx={14} className="fill-[#a8dcc4] dark:fill-[#124235]" />
          {/* Metro line */}
          <path d="M-10 395 C 200 360, 380 300, 650 170" fill="none" stroke="var(--pop)" strokeWidth={7} strokeLinecap="round" opacity={0.85} />
          <circle cx={560} cy={212} r={9} fill="var(--paper)" stroke="var(--ink)" strokeWidth={3} />
          <text x={560} y={238} textAnchor="middle" className="fill-ink font-mono text-[11px] dark:fill-paper">Metro</text>
          {/* 500 m radius */}
          <circle cx={DEST.x} cy={DEST.y} r={170} fill="none" stroke="var(--ink)" strokeDasharray="6 8" strokeWidth={2} opacity={0.35} className="dark:stroke-paper" />
          {/* Destination */}
          <g transform={`translate(${DEST.x} ${DEST.y})`}>
            <motion.circle r={22} fill="var(--pop)" opacity={0.25} animate={{ r: [16, 28, 16] }} transition={{ duration: 2.4, repeat: Infinity }} />
            <circle r={10} fill="var(--ink)" stroke="var(--paper)" strokeWidth={3} />
          </g>
        </svg>

        {/* Price markers as real buttons over the SVG */}
        {SPOTS.map((s) => {
          const free = ok(s);
          return (
            <motion.button
              key={s.id}
              type="button"
              onClick={() => setSelected(s.id)}
              aria-label={`Example spot, ₹${s.price} per hour, ${s.walk} minute walk, ${free ? "available" : "not available"}`}
              aria-pressed={selected === s.id}
              className={cn(
                "absolute -translate-x-1/2 -translate-y-full rounded-full border-2 px-2.5 py-1 font-display text-lg font-black leading-none shadow-[2px_3px_0_var(--ink)] transition-colors",
                selected === s.id ? "z-10 border-ink bg-ink text-paper dark:border-paper dark:bg-paper dark:text-ink" : free ? "border-ink bg-pop text-ink" : "border-ink/30 bg-paper/80 text-ink/35 line-through shadow-none dark:bg-night/80 dark:text-paper/35",
              )}
              style={{ left: `${(s.x / 640) * 100}%`, top: `${(s.y / 420) * 100}%` }}
              animate={{ scale: selected === s.id ? 1.12 : free ? 1 : 0.9 }}
              whileHover={{ y: -4 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: "spring", stiffness: 400, damping: 22 }}
            >
              ₹{s.price}
            </motion.button>
          );
        })}
        <p className="absolute bottom-3 left-4 rounded-full bg-paper/90 px-2.5 py-1 font-mono text-[11px] text-ink dark:bg-night/90 dark:text-paper">Example data, not live listings</p>
      </div>

      <div className="flex flex-col gap-5">
        <div>
          <p className="mb-2 font-mono text-xs text-muted-foreground">Arriving at</p>
          <div className="flex flex-wrap gap-2">
            {TIMES.map((t) => <Chip key={t} on={hour === t} onClick={() => setHour(t)}>{t - 12} PM</Chip>)}
          </div>
        </div>
        <div>
          <p className="mb-2 font-mono text-xs text-muted-foreground">Your vehicle</p>
          <div className="flex flex-wrap gap-2">
            {VEHICLES.map(([v, l]) => <Chip key={v} on={vehicle === v} onClick={() => setVehicle(v)}>{l}</Chip>)}
          </div>
        </div>
        <p className="font-display text-4xl font-black leading-none" aria-live="polite">
          <motion.span key={available} initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="inline-block text-accent-text">{available}</motion.span> of {SPOTS.length} free and fit
        </p>
        <AnimatePresence mode="wait">
          {sel && (
            <motion.div key={sel.id + hour + vehicle} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}
              className="rounded-[20px] bg-card p-5">
              <div className="flex items-baseline justify-between">
                <p className="font-display text-3xl font-black leading-none">₹{sel.price}<span className="font-sans text-sm font-medium text-muted-foreground"> / hour</span></p>
                <span className={cn("rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold", ok(sel) ? "bg-accent-soft text-accent-text" : "bg-muted text-muted-foreground")}>
                  {ok(sel) ? "Available" : !sel.fits.includes(vehicle) ? "Doesn't fit" : "Booked"}
                </span>
              </div>
              <ul className="mt-4 space-y-2 text-sm">
                <li className="flex items-center gap-2"><Footprints className="size-4 text-accent-text" aria-hidden />{sel.walk} min walk to your destination</li>
                <li className="flex items-center gap-2"><Umbrella className="size-4 text-accent-text" aria-hidden />{sel.covered ? "Covered" : "Open air"}</li>
                {sel.ev && <li className="flex items-center gap-2"><Zap className="size-4 text-accent-text" aria-hidden />EV charging</li>}
              </ul>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
