"use client";
/**
 * Map-first layout shared by the home and search-results screens.
 *
 * The map fills the screen. Controls float over it as Liquid Glass (the search
 * field, trip and filter buttons, zoom and locate), so the glass has the map to
 * bend. Content sits in a plain panel: a side panel on desktop (lg and up) and
 * a sheet you drag up on phones and tablets.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { animate, motion, useDragControls, useMotionValue, useReducedMotion } from "framer-motion";
import { Building2, Car, Clock, Hospital, LocateFixed, MapPin, Minus, Plus, ShoppingBag, TrainFront } from "lucide-react";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator } from "@/components/liquid-glass/glass-button-group";
import { GlassCard } from "@/components/liquid-glass/glass-card";
import { GlassSearch, type GlassSearchItem, type GlassSearchLayer } from "@/components/liquid-glass/glass-search";
import { hasGoogleMaps } from "@/driver/config";
import { PLACE_CATEGORY_LABEL, VEHICLE_LABEL } from "@/driver/lib/labels";
import { fmtTime, formatMinutes, istParts, relativeDay } from "@/driver/lib/time";
import { placesService, recentSearches } from "@/driver/services";
import type { LatLng, Place, PlaceCategory, Vehicle, VehicleType } from "@/driver/types";
import { cn } from "@/lib/utils";
import { MapView, type MapController, type Pin } from "./map-view";
import { VehicleChips } from "./trip-controls";
import { ClientOnly, Sheet } from "./ui";

/** Desktop layout (side panel) from 1024 px; below that the sheet. */
export function useDesktop() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setDesktop(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return desktop;
}

/**
 * Clear glass paints the map behind it from the DOM, but cannot see the CSS
 * filter that darkens the tiles in dark mode. There the controls are tinted
 * dark glass instead, so a light map never shows through them.
 */
export { useGlass } from "./glass";
import { useGlass } from "./glass";

/* ------------------------------ Place search ------------------------------ */

const LAYERS: { cat: PlaceCategory; label: string; Icon: typeof MapPin }[] = [
  { cat: "metro", label: "Metro stations", Icon: TrainFront },
  { cat: "hospital", label: "Hospitals", Icon: Hospital },
  { cat: "shopping", label: "Shopping", Icon: ShoppingBag },
  { cat: "office", label: "Offices", Icon: Building2 },
];

/**
 * Destination search in glass. Typing looks through every place; the four
 * droplets that bud off the empty field narrow it to metro stations, hospitals,
 * shopping or offices, and list the popular ones.
 */
export function PlaceSearch({ onSelect, placeholder = "Where are you going?", className }: { onSelect: (p: Place) => void; placeholder?: string; className?: string }) {
  const glass = useGlass();
  const [layer, setLayer] = useState<string | null>(null);
  const known = useRef(new Map<string, Place>());
  const layers = useMemo<GlassSearchLayer[]>(() => {
    const item = (p: Place): GlassSearchItem => ({ value: p.id, label: p.name, description: [PLACE_CATEGORY_LABEL[p.category], p.secondary].filter(Boolean).join(" · ") });
    // Remembers what a search returned, so a chosen result can be resolved (runs in the search, not in render).
    const keep = (ps: Place[]) => { ps.forEach((p) => known.current.set(p.id, p)); return ps.map(item); };
    return [
      ...LAYERS.map(({ cat, label, Icon }) => ({
        value: cat, label, icon: <Icon />,
        // Only the chosen layer answers, so a place is never listed twice.
        items: layer === cat ? placesService.popular(cat).map(item) : [],
        search: layer === cat ? async (q: string) => (q.trim() ? keep((await placesService.autocomplete(q)).filter((p) => p.category === cat)) : []) : undefined,
      })),
      {
        value: "places", label: "Places", icon: <MapPin />,
        search: async (q: string) => keep(q.trim() ? await placesService.autocomplete(q) : recentSearches.list().map((r) => r.place)),
      },
    ];
  }, [layer]);

  return (
    <GlassSearch
      label="Destination"
      placeholder={placeholder}
      layers={layers}
      onLayerChange={setLayer}
      tempo="quick"
      material={glass.material}
      empty={hasGoogleMaps ? "No places found" : "Not in the offline place list. Try an area, metro station, hospital or mall."}
      onAction={async (it) => {
        const p = known.current.get(it.value) ?? LAYERS.flatMap((l) => placesService.popular(l.cat)).find((x) => x.id === it.value);
        if (!p) return;
        const resolved = await placesService.resolve(p);
        recentSearches.add(resolved);
        onSelect(resolved);
      }}
      className={cn(glass.tint, className)}
    />
  );
}

/* ------------------------------ Trip buttons ------------------------------ */

export function tripTimeLabel(start: string, end: string) {
  const sameDay = istParts(start).date === istParts(end).date;
  return `${relativeDay(istParts(start).date)}, ${fmtTime(start)} – ${sameDay ? "" : `${relativeDay(istParts(end).date)} `}${fmtTime(end)}`;
}

/** When and which vehicle, as glass buttons over the map. */
export function TripButtons({ start, end, onTime, vehicles, vehicleId, vehicleType, onVehicle, size = "md" }: {
  start: string; end: string; onTime: () => void;
  vehicles: Vehicle[] | undefined; vehicleId: string | null; vehicleType: VehicleType | null;
  onVehicle: (v: { id: string | null; type: VehicleType | null }) => void;
  size?: "md" | "lg";
}) {
  const glass = useGlass();
  const [open, setOpen] = useState(false);
  const v = vehicles?.find((x) => x.id === vehicleId);
  const vLabel = v ? `${v.model ?? VEHICLE_LABEL[v.type]} · ${v.registration_number.slice(-4)}` : vehicleType ? VEHICLE_LABEL[vehicleType] : "Any vehicle";
  const mins = (Date.parse(end) - Date.parse(start)) / 60_000;
  return (
    <>
      <GlassButton size={size} icon={<Clock />} iconPosition="start" onClick={onTime} material={glass.material} aria-label={`Parking time: ${tripTimeLabel(start, end)}, ${formatMinutes(mins)}. Change`} className={cn("shrink-0 whitespace-nowrap", glass.tint)}>
        {tripTimeLabel(start, end)}
      </GlassButton>
      <GlassButton size={size} icon={<Car />} iconPosition="start" onClick={() => setOpen(true)} material={glass.material} aria-label={`Vehicle: ${vLabel}. Change`} className={cn("shrink-0 whitespace-nowrap", glass.tint)}>
        {vLabel}
      </GlassButton>
      <Sheet open={open} onOpenChange={setOpen} title="Which vehicle are you parking?" description="Spaces that can't fit it are left out.">
        <div className="flex flex-wrap gap-2 [&>div]:mx-0 [&>div]:flex-wrap [&>div]:px-0">
          <VehicleChips vehicles={vehicles} value={vehicleId} type={vehicleType} onChange={(x) => { onVehicle(x); setOpen(false); }} />
        </div>
      </Sheet>
    </>
  );
}

/** A filter as a glass toggle: clear when off, emerald when on. */
export function FilterButton({ on, children, icon, className, ...rest }: { on: boolean } & Omit<React.ComponentProps<typeof GlassButton>, "material" | "size" | "iconPosition">) {
  const glass = useGlass();
  return (
    <GlassButton
      size="md"
      icon={icon}
      iconPosition="start"
      aria-pressed={on}
      material={on ? "tinted" : glass.material}
      className={cn("shrink-0 whitespace-nowrap", on ? "bg-primary text-primary-foreground" : glass.tint, className)}
      {...rest}
    >
      {children}
    </GlassButton>
  );
}

/* ------------------------------ Map controls ------------------------------ */

function MapControls({ controller, onLocate, compact, is3d, onToggle3d }: { controller: React.RefObject<MapController | null>; onLocate?: () => void; compact?: boolean; is3d: boolean; onToggle3d: () => void }) {
  const glass = useGlass();
  const locate = () => (onLocate ? onLocate() : controller.current?.recenter());
  const locateLabel = onLocate ? "Use my location" : "Back to the results";
  // Phones pinch to zoom: they get the locate button alone.
  if (compact) {
    return (
      <GlassButtonGroup aria-label="Map" orientation="vertical" material={glass.material} className={glass.tint}>
        <GlassButtonGroupItem aria-label={is3d ? "Show flat map" : "Show 3D map"} aria-pressed={is3d} onClick={onToggle3d}><span className="text-xs font-bold">{is3d ? "2D" : "3D"}</span></GlassButtonGroupItem>
        <GlassButtonGroupSeparator />
        <GlassButtonGroupItem aria-label={locateLabel} onClick={locate}><LocateFixed /></GlassButtonGroupItem>
      </GlassButtonGroup>
    );
  }
  return (
    <GlassButtonGroup aria-label="Map" orientation="vertical" material={glass.material} className={glass.tint}>
      <GlassButtonGroupItem aria-label="Zoom in" onClick={() => controller.current?.zoomIn()}><Plus /></GlassButtonGroupItem>
      <GlassButtonGroupItem aria-label="Zoom out" onClick={() => controller.current?.zoomOut()}><Minus /></GlassButtonGroupItem>
      <GlassButtonGroupSeparator />
      <GlassButtonGroupItem aria-label={locateLabel} onClick={locate}><LocateFixed /></GlassButtonGroupItem>
      <GlassButtonGroupSeparator />
      <GlassButtonGroupItem aria-label={is3d ? "Show flat map" : "Show 3D map"} aria-pressed={is3d} onClick={onToggle3d}><span className="text-xs font-bold">{is3d ? "2D" : "3D"}</span></GlassButtonGroupItem>
    </GlassButtonGroup>
  );
}

/** Live activity: how many of the spaces on the map are free or booked right now. */
function LiveActivity({ pins }: { pins: Pin[] }) {
  const glass = useGlass();
  const tracked = pins.filter((p) => p.status);
  if (!tracked.length) return null;
  const booked = tracked.filter((p) => p.status === "booked").length;
  return (
    <GlassCard material={glass.material} className={cn("flex items-center gap-3 rounded-full py-2 pl-3 pr-4 text-sm", glass.tint)} role="status" aria-live="polite">
      <span className="relative flex size-2.5"><span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-500/60 motion-reduce:animate-none" /><span className="relative inline-flex size-2.5 rounded-full bg-emerald-600" /></span>
      <span className="font-semibold">Right now</span>
      <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-[rgb(16_150_100)]" />{tracked.length - booked} free</span>
      <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-[rgb(222_74_74)]" />{booked} booked</span>
    </GlassCard>
  );
}

/* ------------------------------ Bottom sheet ------------------------------ */

type Snap = "peek" | "half" | "full";

/**
 * The phone and tablet panel: a sheet over the map, dragged by its handle
 * between a peek, half the screen and nearly all of it. Its list scrolls inside.
 */
function BottomSheet({ header, children, initial = "half", peek = 168 }: { header: React.ReactNode; children: React.ReactNode; initial?: Snap; peek?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(0);
  const [snap, setSnap] = useState<Snap>(initial);
  const y = useMotionValue(0);
  const drag = useDragControls();
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = box.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(() => setH(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const top = 112; // under the search field and the chips
  const at = useMemo(() => ({ full: top, half: Math.max(top, Math.round(h * 0.5)), peek: Math.max(top, h - peek) }), [h, peek]);
  useEffect(() => {
    if (!h) return;
    const c = animate(y, at[snap], reduce ? { duration: 0 } : { type: "spring", damping: 34, stiffness: 320 });
    return () => c.stop();
  }, [snap, at, h, y, reduce]);

  function settle(velocity: number) {
    const now = y.get() + velocity * 0.15;
    const order: Snap[] = ["full", "half", "peek"];
    const best = order.reduce((a, b) => (Math.abs(at[b] - now) < Math.abs(at[a] - now) ? b : a));
    setSnap(best);
    animate(y, at[best], reduce ? { duration: 0 } : { type: "spring", damping: 34, stiffness: 320, velocity });
  }

  return (
    <motion.div
      ref={box}
      drag="y"
      dragListener={false}
      dragControls={drag}
      dragConstraints={{ top: at.full, bottom: at.peek }}
      dragElastic={0.06}
      dragMomentum={false}
      onDragEnd={(_, i) => settle(i.velocity.y)}
      style={{ y, height: h ? h - at.full : "60%" }}
      className={cn("absolute inset-x-0 top-0 z-20 flex flex-col rounded-t-3xl border border-b-0 border-border bg-card shadow-[0_-8px_30px_rgb(0_0_0/0.12)] lg:hidden", !h && "invisible")}
    >
      <div onPointerDown={(e) => drag.start(e)} className="shrink-0 cursor-grab touch-none select-none active:cursor-grabbing">
        <button
          type="button"
          aria-label={snap === "full" ? "Show the map" : "Show the list"}
          onClick={() => setSnap(snap === "full" ? "peek" : snap === "peek" ? "half" : "full")}
          className="flex w-full justify-center pb-1 pt-2.5"
        >
          <span className="h-1.5 w-10 rounded-full bg-border" />
        </button>
        {header}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
    </motion.div>
  );
}

/* ------------------------------ The screen ------------------------------ */

export function MapScreen({ map, search, trip, filters, header, children, onLocate, initialSheet }: {
  map: { center: LatLng & { label?: string }; pins: Pin[]; activeId?: string | null; onPinClick?: (id: string) => void; radiusM?: number; zoom?: number };
  /** The glass search field. */
  search: React.ReactNode;
  /** Glass trip buttons (time, vehicle). */
  trip?: React.ReactNode;
  /** Glass filter buttons. */
  filters?: React.ReactNode;
  /** Top of the panel: stays put while its list scrolls. */
  header: React.ReactNode;
  children: React.ReactNode;
  onLocate?: () => void;
  initialSheet?: Snap;
}) {
  const desktop = useDesktop();
  const controller = useRef<MapController | null>(null);
  const [is3d, setIs3d] = useState(false);
  // Keep the pins clear of the panel (desktop) or of the half-open sheet (phones).
  const [vh, setVh] = useState(800);
  useEffect(() => {
    const on = () => setVh(window.innerHeight);
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const padding = desktop ? { top: filters ? 204 : 152, left: 448, right: 88, bottom: 40 } : { top: 140, left: 24, right: 64, bottom: Math.round(vh * 0.5) };
  return (
    <div className="pf-mapscreen relative h-[calc(100dvh-4rem-env(safe-area-inset-bottom))] overflow-hidden md:h-[calc(100dvh-4rem)] lg:h-dvh">
      <MapView {...map} mode={is3d ? "3d" : "2d"} controllerRef={controller} padding={padding} zoomControl={false} className="absolute inset-0" labelClassName="left-3 top-[calc(8.5rem+env(safe-area-inset-top))] lg:left-auto lg:top-auto lg:bottom-1.5 lg:right-[17rem]" />

      {/* Glass controls over the map. Trip times read the clock, so they render after hydration. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 space-y-3 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] lg:p-4 lg:pt-[4.5rem]">
        <div className="flex items-start gap-3">
          <div className="pointer-events-auto w-full lg:w-[400px] lg:shrink-0">{search}</div>
          {desktop && trip && <div className="pointer-events-auto flex flex-wrap gap-2"><ClientOnly>{trip}</ClientOnly></div>}
        </div>
        {((!desktop && trip) || filters) && (
          <div className="no-scrollbar pointer-events-auto -mx-3 flex gap-2 overflow-x-auto px-3 lg:mx-0 lg:ml-[412px] lg:flex-wrap lg:overflow-visible lg:px-0" aria-label="Filters" role="group">
            {!desktop && trip && <ClientOnly>{trip}</ClientOnly>}
            {filters}
          </div>
        )}
      </div>

      <div className="absolute right-3 top-[calc(7.75rem+env(safe-area-inset-top))] z-30 lg:bottom-6 lg:right-4 lg:top-auto">
        <MapControls controller={controller} onLocate={onLocate} compact={!desktop} is3d={is3d} onToggle3d={() => setIs3d((v) => !v)} />
      </div>
      {desktop && <div className="pointer-events-auto absolute bottom-6 left-[440px] z-30"><LiveActivity pins={map.pins} /></div>}

      {desktop ? (
        <aside aria-label="Parking spaces" className="absolute bottom-4 left-4 top-[8.25rem] z-20 flex w-[400px] flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-xl">
          <div className="shrink-0 border-b border-border">{header}</div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        </aside>
      ) : (
        <BottomSheet header={header} initial={initialSheet}>{children}</BottomSheet>
      )}
    </div>
  );
}
