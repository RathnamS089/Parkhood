"use client";
import { useEffect, useMemo, useState } from "react";
import { motion, useAnimationControls, useMotionValue, useSpring, useTransform } from "framer-motion";

// Deterministic random so server and client draw the same street.
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const W = 1200;
const H = 420;

/** Low-rise Bengaluru street at night: flat roofs, water tanks, one driveway lit up for you. */
function buildStreet() {
  const rand = seeded(7);
  const houses: { x: number; w: number; h: number; tank: boolean; windows: { x: number; y: number; on: boolean }[] }[] = [];
  let x = -20;
  while (x < W) {
    const w = 120 + Math.round(rand() * 90);
    const h = 150 + Math.round(rand() * 150);
    const windows: { x: number; y: number; on: boolean }[] = [];
    const cols = Math.max(1, Math.floor((w - 30) / 42));
    const rows = Math.max(1, Math.floor((h - 90) / 48));
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++)
        windows.push({ x: x + 22 + c * 42, y: H - h + 26 + r * 48, on: rand() > 0.55 });
    houses.push({ x, w, h, tank: rand() > 0.45, windows });
    x += w + 10;
  }
  return houses;
}

const HOUSES = buildStreet();

export function StreetPoster() {
  const houses = HOUSES;
  const target = houses[Math.floor(houses.length * 0.55)];
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const sx = useSpring(px, { stiffness: 60, damping: 20 });
  const sy = useSpring(py, { stiffness: 60, damping: 20 });
  const moonX = useTransform(sx, (v) => v * 18);
  const moonY = useTransform(sy, (v) => v * 12);
  const streetX = useTransform(sx, (v) => v * -10);
  // Houses you point at switch their lights on; the lit driveway gets a car that drives in.
  const [lit, setLit] = useState<Set<number>>(() => new Set());
  const car = useAnimationControls();
  const driveIn = () => {
    void car.start({ x: [-(target.x + 220), 0], transition: { duration: 1.6, ease: [0.16, 1, 0.3, 1] } });
  };
  useEffect(() => {
    const t = setTimeout(driveIn, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stars = useMemo(() => {
    const r = seeded(11);
    return Array.from({ length: 60 }, (_, i) => ({ i, l: r() * 100, t: r() * 55, s: r() > 0.85 ? 4 : r() > 0.5 ? 2.5 : 1.5 }));
  }, []);

  return (
    <div
      className="relative aspect-[5/6] w-full cursor-pointer overflow-hidden rounded-[28px] bg-deep lg:aspect-square"
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        px.set((e.clientX - r.left) / r.width - 0.5);
        py.set((e.clientY - r.top) / r.height - 0.5);
      }}
      onPointerLeave={() => {
        px.set(0);
        py.set(0);
      }}
      onClick={driveIn}
      role="img"
      aria-label="Illustration: a street of houses at night. A car drives into the one driveway marked P. Point at houses to switch their lights on; click to replay."
    >
      {stars.map((s) => (
        <span key={s.i} aria-hidden className="absolute rounded-full bg-paper" style={{ left: `${s.l}%`, top: `${s.t}%`, width: s.s, height: s.s }} />
      ))}

      <motion.div aria-hidden className="absolute top-[9%] right-[12%] size-[30%]" style={{ x: moonX, y: moonY }}>
        <div className="absolute inset-0 rounded-full bg-pop" />
        <div className="pf-halftone pf-multiply absolute inset-0 rounded-full text-night/35" />
        <div className="absolute top-[-14%] left-[32%] size-[86%] rounded-full bg-deep" />
      </motion.div>

      <motion.div aria-hidden className="absolute bottom-0 left-1/2 aspect-[1200/420] w-[190%] -translate-x-1/2" style={{ x: streetX }}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice" className="absolute inset-0 h-full w-full">
          {houses.map((h, hi) => (
            <g key={h.x} onPointerEnter={() => setLit((prev) => new Set(prev).add(hi))}>
              <rect x={h.x} y={H - h.h} width={h.w} height={h.h} fill="var(--night)" />
              {h.tank && <rect x={h.x + h.w - 46} y={H - h.h - 22} width={30} height={23} rx={4} fill="var(--night)" />}
              {h.windows.map((w, i) => (
                <rect key={i} x={w.x} y={w.y} width={16} height={20} fill={w.on || lit.has(hi) ? "var(--sun)" : "#16305a"} style={{ transition: `fill .35s ease-out ${i * 40}ms` }} />
              ))}
            </g>
          ))}
          {/* Your driveway: gate open, marked P, glowing emerald. */}
          <rect x={target.x + 14} y={H - 72} width={target.w - 28} height={72} fill="var(--pop)" />
          <rect x={target.x + 14} y={H - 72} width={target.w - 28} height={72} className="pf-multiply" fill="url(#dots)" />
          <g transform={`translate(${target.x + target.w / 2 - 20} ${H - 120})`}>
            <rect width="40" height="40" rx="9" fill="var(--paper)" />
            <text x="20" y="30" textAnchor="middle" fontSize="30" fontWeight="900" fill="var(--ink)" fontFamily="var(--font-poster)">P</text>
          </g>
          {/* A car rolls into the lit driveway on load, and again when the poster is clicked. */}
          <motion.g
            initial={{ x: -(target.x + 220) }}
            animate={car}
          >
            <g transform={`translate(${target.x + target.w / 2 - 50} ${H - 56}) scale(1.5)`}>
              <rect x={0} y={6} width={66} height={22} rx={8} fill="var(--paper)" />
              <path d="M10 8 L20 -6 H46 L56 8 Z" fill="var(--paper)" />
              <rect x={22} y={-3} width={10} height={9} rx={2} fill="var(--deep)" />
              <rect x={35} y={-3} width={10} height={9} rx={2} fill="var(--deep)" />
              <circle cx={16} cy={29} r={7} fill="var(--ink)" />
              <circle cx={50} cy={29} r={7} fill="var(--ink)" />
              <rect x={60} y={12} width={6} height={5} rx={2} fill="var(--sun)" />
            </g>
          </motion.g>
          <defs>
            <pattern id="dots" width="7" height="7" patternUnits="userSpaceOnUse">
              <circle cx="3.5" cy="3.5" r="1.4" fill="var(--night)" opacity=".35" />
            </pattern>
          </defs>
        </svg>
      </motion.div>
    </div>
  );
}
