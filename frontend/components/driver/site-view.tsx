"use client";
import { useState } from "react";
import { metres } from "@/driver/lib/fit";
import type { ParkingDetails } from "@shared/driver/types";

/** "How the place looks": a labelled site sketch drawn from the owner's measurements. */
export function SiteView({ p }: { p: ParkingDetails }) {
  return <SitePlan p={p} />;
}

/** Top-down sketch to scale: street, gate, bay with its measurements. Tilt for a 3D feel. */
export function SitePlan({ p }: { p: ParkingDetails }) {
  const [tilt, setTilt] = useState(true);
  const bay = p.site.spaces[0];
  if (!bay) return null;
  // 1 SVG unit = 1 cm. Lot: bay plus margins; street below.
  const margin = 120, street = 260;
  const W = Math.max(bay.width_cm + margin * 2, p.entrance.width_cm + margin * 2, 520);
  const H = bay.length_cm + margin + street;
  const bx = (W - bay.width_cm) / 2, by = margin * 0.6;
  const gx = (W - p.entrance.width_cm) / 2, gy = bay.length_cm + margin;
  // The bay's name fits inside the bay: shrink the type for long names on narrow bays.
  const labelSize = Math.min(44, Math.floor((bay.width_cm * 0.84) / (bay.label.length * 0.56)));
  return (
    <figure className="space-y-2">
      <div className="relative overflow-hidden rounded-2xl border border-border bg-[#e9eee9] dark:bg-[#1c2420]" style={{ perspective: "900px" }}>
        <button type="button" onClick={() => setTilt(!tilt)} className="absolute right-2 top-2 z-10 rounded-full bg-card/90 px-3 py-1 text-xs font-medium shadow">{tilt ? "Flat" : "Tilt 3D"}</button>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Site plan: ${bay.label}, ${metres(bay.length_cm)} long and ${metres(bay.width_cm)} wide, gate ${metres(p.entrance.width_cm)} wide`}
          className="mx-auto block h-72 w-full transition-transform duration-500 motion-reduce:transition-none" style={{ transform: tilt ? "rotateX(48deg) scale(0.92)" : "none", transformOrigin: "50% 70%" }}>
          {/* plot */}
          <rect x={20} y={10} width={W - 40} height={gy - 10} rx={18} fill="currentColor" className="text-[#d7ded6] dark:text-[#26302b]" />
          {/* house or building edge */}
          <rect x={30} y={18} width={Math.max(60, bx - 70)} height={bay.length_cm * 0.7} rx={10} fill="#9aa8a0" opacity={0.6} />
          {/* bay */}
          <rect x={bx} y={by} width={bay.width_cm} height={bay.length_cm} rx={14} fill="#0e8459" />
          <rect x={bx} y={by} width={bay.width_cm} height={bay.length_cm} rx={14} fill="none" stroke="#fff" strokeWidth={8} strokeDasharray="28 18" />
          {bay.covered && <rect x={bx - 14} y={by - 14} width={bay.width_cm + 28} height={bay.length_cm * 0.65} rx={10} fill="#000" opacity={0.18} />}
          <text x={W / 2} y={by + bay.length_cm / 2} textAnchor="middle" fontSize={labelSize} fontWeight={700} fill="#fff">{bay.label}</text>
          <text x={W / 2} y={by + bay.length_cm / 2 + labelSize + 8} textAnchor="middle" fontSize={Math.min(34, labelSize)} fill="#fff">{metres(bay.length_cm)} × {metres(bay.width_cm)}</text>
          {/* length dimension line */}
          <line x1={bx + bay.width_cm + 34} y1={by} x2={bx + bay.width_cm + 34} y2={by + bay.length_cm} stroke="currentColor" strokeWidth={5} className="text-foreground/60" />
          <text x={bx + bay.width_cm + 48} y={by + bay.length_cm / 2} fontSize={32} className="fill-foreground/70">{metres(bay.length_cm)}</text>
          {/* gate */}
          <rect x={20} y={gy - 8} width={gx - 20} height={16} fill="#5b6660" />
          <rect x={gx + p.entrance.width_cm} y={gy - 8} width={W - 20 - gx - p.entrance.width_cm} height={16} fill="#5b6660" />
          <text x={W / 2} y={gy + 52} textAnchor="middle" fontSize={32} className="fill-foreground/70">Gate {metres(p.entrance.width_cm)}</text>
          {/* street */}
          <rect x={0} y={gy + 80} width={W} height={street - 80} fill="#5b6660" opacity={0.85} />
          <line x1={0} y1={gy + 80 + (street - 80) / 2} x2={W} y2={gy + 80 + (street - 80) / 2} stroke="#f6d365" strokeWidth={8} strokeDasharray="40 30" />
        </svg>
      </div>
      <figcaption className="text-xs text-muted-foreground">Drawn to scale from the owner's measurements. {p.site.layout}</figcaption>
    </figure>
  );
}
