"use client";
import { useEffect, useRef, useState } from "react";
import { Box, Map as MapIcon } from "lucide-react";
import { hasGoogleMaps } from "@shared/driver/config";
import { metres } from "@/driver/lib/fit";
import type { LatLng, ParkingDetails } from "@shared/driver/types";
import { cn } from "@/lib/utils";
import { loadGoogle } from "./map-view";

/**
 * "How the place looks": Google's photorealistic 3D map (Map3DElement, Maps
 * JavaScript API `maps3d` library) when a key is set, centred on the
 * approximate location only, never the gate. Without a key, a labelled
 * site sketch drawn from the owner's measurements, with a tilt toggle.
 */
export function SiteView({ p }: { p: ParkingDetails }) {
  const [view, setView] = useState<"3d" | "plan">(hasGoogleMaps ? "3d" : "plan");
  return (
    <div className="space-y-2">
      {hasGoogleMaps && (
        <div className="flex items-center gap-1 rounded-full bg-muted p-1 text-sm" role="tablist" aria-label="Site view">
          <Tab active={view === "3d"} onClick={() => setView("3d")}><Box className="size-4" />3D map</Tab>
          <Tab active={view === "plan"} onClick={() => setView("plan")}><MapIcon className="size-4" />Site plan</Tab>
        </div>
      )}
      {view === "3d" && hasGoogleMaps ? <Google3D at={p.approx_location} /> : <SitePlan p={p} />}
    </div>
  );
}

function Tab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" role="tab" aria-selected={active} onClick={onClick} className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 font-medium transition-colors", active ? "bg-card shadow-sm" : "text-muted-foreground")}>{children}</button>;
}

type Maps3D = { Map3DElement: new (o: object) => HTMLElement };
function Google3D({ at }: { at: LatLng }) {
  const el = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let node: HTMLElement | null = null;
    let cancelled = false;
    loadGoogle()
      .then(async (g) => {
        const lib = (await (g.maps as unknown as { importLibrary(n: string): Promise<unknown> }).importLibrary("maps3d")) as Maps3D;
        if (cancelled || !el.current) return;
        node = new lib.Map3DElement({ center: { lat: at.lat, lng: at.lng, altitude: 0 }, range: 320, tilt: 62, heading: 25, mode: "HYBRID" });
        node.style.width = "100%";
        node.style.height = "100%";
        el.current.append(node);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => { cancelled = true; node?.remove(); };
  }, [at.lat, at.lng]);
  if (failed) return <p className="rounded-2xl border border-border p-4 text-sm text-muted-foreground">The 3D map couldn't load. Check that the Map Tiles API is enabled for your Google Maps key.</p>;
  return (
    <div className="space-y-1">
      <div ref={el} className="h-72 overflow-hidden rounded-2xl border border-border bg-muted" aria-label="3D map of the area" />
      <p className="text-xs text-muted-foreground">Approximate area. The exact spot is shown after booking.</p>
    </div>
  );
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
