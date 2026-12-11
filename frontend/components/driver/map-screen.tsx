"use client";
/**
 * Map-first layout shared by the home and search-results screens, after the
 * ride-booking pattern: on desktop a request card (where, when, which vehicle,
 * filters), the list of spaces beside it and the map on the right. On phones
 * the map fills the screen, the search field and pills float over it, and the
 * list is a sheet you drag up.
 */
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, animate, motion, useDragControls, useMotionValue, useReducedMotion } from "framer-motion";
import { Building2, Car, Clock, History, Hospital, LocateFixed, MapPin, Minus, Plus, Search, ShoppingBag, TrainFront, UtensilsCrossed, X } from "lucide-react";
import { hasGoogleMaps } from "@shared/driver/config";
import { PLACE_CATEGORY_LABEL, VEHICLE_LABEL } from "@shared/driver/lib/labels";
import { fmtTime, formatMinutes, istParts, relativeDay } from "@shared/driver/lib/time";
import { placesService, recentSearches } from "@/driver/services";
import type { LatLng, Place, PlaceCategory, Vehicle, VehicleType } from "@shared/driver/types";
import { cn } from "@/lib/utils";
import { MapView, type MapController, type Pin } from "./map-view";
import { VehicleChips } from "./trip-controls";
import { ClientOnly, Sheet, inputClass } from "./ui";

const desktopQuery = "(min-width: 1024px)";
function subscribeDesktop(cb: () => void) {
  const mq = window.matchMedia(desktopQuery);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
/** Desktop layout (columns) from 1024 px; below that the map and a sheet. */
export function useDesktop() {
  return useSyncExternalStore(subscribeDesktop, () => window.matchMedia(desktopQuery).matches, () => false);
}

/* ------------------------------ Place search ------------------------------ */

const CATEGORY_ICON: Partial<Record<PlaceCategory, typeof MapPin>> = {
  metro: TrainFront, hospital: Hospital, shopping: ShoppingBag, office: Building2, restaurant: UtensilsCrossed,
};

type Suggestion = Place & { recent?: boolean };

/**
 * Destination search: a combobox. Empty, it lists your recent searches and
 * popular places; typing searches every place. Arrow keys move, Enter picks.
 */
export function PlaceSearch({ onSelect, onQueryChange, placeholder = "Where to?", defaultValue = "", className, inputClassName, autoFocus }: {
  onSelect: (p: Place) => void; onQueryChange?: (q: string) => void; placeholder?: string; defaultValue?: string; className?: string; inputClassName?: string; autoFocus?: boolean;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);
  const [searched, setSearched] = useState(false);
  const typed = q.trim() !== "" && q !== defaultValue;

  // A new destination from outside (the URL changed) replaces what the field shows.
  const [shownDefault, setShownDefault] = useState(defaultValue);
  if (shownDefault !== defaultValue) { setShownDefault(defaultValue); setQ(defaultValue); }

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const t = window.setTimeout(async () => {
      let next: Suggestion[];
      if (typed) next = await placesService.autocomplete(q).catch(() => []);
      else {
        const recent = recentSearches.list().map((r) => ({ ...r.place, recent: true }));
        const seen = new Set(recent.map((p) => p.id));
        next = [...recent.slice(0, 3), ...placesService.popular().filter((p) => !seen.has(p.id))].slice(0, 6);
      }
      if (!alive) return;
      setItems(next.slice(0, 7));
      setActive(-1);
      setSearched(typed);
    }, typed ? 120 : 0);
    return () => { alive = false; window.clearTimeout(t); };
  }, [q, open, typed]);

  async function choose(p: Place) {
    setOpen(false);
    input.current?.blur();
    const resolved = await placesService.resolve(p);
    recentSearches.add(resolved);
    setQ(resolved.name);
    onSelect(resolved);
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((i) => Math.min(items.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(-1, i - 1)); }
    else if (e.key === "Enter") {
      const pick = items[active] ?? (typed ? items[0] : undefined);
      if (pick) { e.preventDefault(); void choose(pick); }
    } else if (e.key === "Escape") { setOpen(false); }
  }

  const showList = open && (items.length > 0 || searched);
  return (
    <div className={cn("relative", className)}>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-muted-foreground" strokeWidth={2.2} />
        <input
          ref={input}
          role="combobox"
          aria-label="Destination"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${id}-o${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus}
          value={q}
          placeholder={placeholder}
          onChange={(e) => { setQ(e.target.value); setOpen(true); onQueryChange?.(e.target.value); }}
          onFocus={(e) => { setOpen(true); e.currentTarget.select(); }}
          onBlur={() => setOpen(false)}
          onKeyDown={onKey}
          className={cn(inputClass, "pl-11 pr-11 font-medium placeholder:font-normal", inputClassName)}
        />
        {q && (
          <button type="button" aria-label="Clear" onMouseDown={(e) => e.preventDefault()} onClick={() => { setQ(""); onQueryChange?.(""); setOpen(true); input.current?.focus(); }}
            className="absolute right-2.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground">
            <X className="size-4" strokeWidth={2.4} />
          </button>
        )}
      </div>
      <AnimatePresence>
        {showList && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.99 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="absolute inset-x-0 top-full z-[60] mt-2 origin-top overflow-hidden rounded-2xl bg-card shadow-[0_0_0_1px_rgb(0_0_0/0.05),0_16px_48px_rgb(0_0_0/0.16)] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.08),0_16px_48px_rgb(0_0_0/0.6)]"
          >
            <ul id={listId} role="listbox" aria-label="Places" className="pf-scroll max-h-[22rem] overflow-y-auto p-1.5">
              {items.map((p, i) => {
                const Icon = p.recent ? History : CATEGORY_ICON[p.category] ?? MapPin;
                return (
                  <li key={p.id} id={`${id}-o${i}`} role="option" aria-selected={i === active} aria-labelledby={`${id}-n${i}`} aria-describedby={`${id}-d${i}`}
                    onMouseDown={(e) => e.preventDefault()} onClick={() => void choose(p)} onMouseMove={() => setActive(i)}
                    className="flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 aria-selected:bg-field">
                    <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-field text-foreground"><Icon className="size-[18px]" strokeWidth={1.9} /></span>
                    <span className="min-w-0">
                      <span id={`${id}-n${i}`} className="block truncate text-[15px] font-medium">{p.name}</span>
                      <span id={`${id}-d${i}`} className="block truncate text-[13px] text-muted-foreground">{[PLACE_CATEGORY_LABEL[p.category], p.secondary].filter(Boolean).join(", ")}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            {searched && items.length === 0 && (
              <p className="px-4 pb-4 pt-1 text-[15px] text-muted-foreground">{hasGoogleMaps ? "No places found." : "Not in the offline place list. Try an area, metro station, hospital or mall."}</p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------ Pills ------------------------------ */

/** A capsule control. Grey in the desktop card; white and raised where it floats over the map on phones. */
export function Pill({ on, icon, children, className, ...rest }: { on?: boolean; icon?: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[15px] font-medium transition-[background-color,color,transform] duration-200 ease-[var(--ease-out)] active:scale-[0.97] [&_svg]:size-[18px] [&_svg]:shrink-0",
        on
          ? "bg-primary text-primary-foreground"
          : "bg-card text-foreground shadow-[0_0_0_1px_rgb(0_0_0/0.04),0_2px_8px_rgb(0_0_0/0.12)] hover:bg-field lg:bg-field lg:shadow-none lg:hover:bg-[color-mix(in_oklab,var(--field),var(--foreground)_6%)]",
        className,
      )}
      {...rest}
    >
      {icon && <span aria-hidden className="contents">{icon}</span>}
      {children}
    </button>
  );
}

/** "10 PM" or "10:30 PM": whole hours drop the minutes. */
const shortTime = (d: string) => fmtTime(d).replace(":00", "");

/**
 * "Today, 10 PM – 12 AM". The end day is named only when the stay runs a day or
 * more; under that, an end time earlier than the start already reads as the next day.
 */
export function tripTimeLabel(start: string, end: string) {
  const sameDay = istParts(start).date === istParts(end).date;
  const long = Date.parse(end) - Date.parse(start) >= 86_400_000;
  return `${relativeDay(istParts(start).date)}, ${shortTime(start)} – ${sameDay || !long ? "" : `${relativeDay(istParts(end).date)} `}${shortTime(end)}`;
}

/** When and which vehicle. */
export function TripButtons({ start, end, onTime, vehicles, vehicleId, vehicleType, onVehicle }: {
  start: string; end: string; onTime: () => void;
  vehicles: Vehicle[] | undefined; vehicleId: string | null; vehicleType: VehicleType | null;
  onVehicle: (v: { id: string | null; type: VehicleType | null }) => void;
  /** @deprecated pills have one size now */
  size?: "md" | "lg";
}) {
  const [open, setOpen] = useState(false);
  const v = vehicles?.find((x) => x.id === vehicleId);
  const vLabel = v ? v.model ?? VEHICLE_LABEL[v.type] : vehicleType ? VEHICLE_LABEL[vehicleType] : "Any vehicle";
  const mins = (Date.parse(end) - Date.parse(start)) / 60_000;
  return (
    <>
      <Pill icon={<Clock />} onClick={onTime} className="min-w-0 max-w-full" aria-label={`Parking time: ${tripTimeLabel(start, end)}, ${formatMinutes(mins)}. Change`}><span className="min-w-0 truncate">{tripTimeLabel(start, end)}</span></Pill>
      <Pill icon={<Car />} onClick={() => setOpen(true)} aria-label={`Vehicle: ${vLabel}. Change`}>{vLabel}</Pill>
      <Sheet open={open} onOpenChange={setOpen} title="Which vehicle?">
        <div className="flex flex-wrap gap-2 [&>div]:mx-0 [&>div]:flex-wrap [&>div]:px-0">
          <VehicleChips vehicles={vehicles} value={vehicleId} type={vehicleType} onChange={(x) => { onVehicle(x); setOpen(false); }} />
        </div>
      </Sheet>
    </>
  );
}

/** A filter toggle: plain when off, black when on. */
export function FilterButton({ on, children, icon, ...rest }: { on: boolean; icon?: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <Pill on={on} icon={icon} aria-pressed={on} {...rest}>{children}</Pill>;
}

/* ------------------------------ Map controls ------------------------------ */

function MapControls({ controller, onLocate, compact, is3d, onToggle3d }: { controller: React.RefObject<MapController | null>; onLocate?: () => void; compact?: boolean; is3d: boolean; onToggle3d: () => void }) {
  const locate = () => (onLocate ? onLocate() : controller.current?.recenter());
  const btn = "grid size-10 place-items-center text-foreground transition-colors hover:bg-field [&_svg]:size-[18px]";
  const group = "flex flex-col overflow-hidden rounded-full bg-card shadow-[0_0_0_1px_rgb(0_0_0/0.04),0_2px_10px_rgb(0_0_0/0.14)]";
  return (
    <div role="group" aria-label="Map" className="flex flex-col gap-2">
      {!compact && (
        <div className={group}>
          <button type="button" className={btn} aria-label="Zoom in" onClick={() => controller.current?.zoomIn()}><Plus /></button>
          <span aria-hidden className="mx-2.5 h-px bg-border" />
          <button type="button" className={btn} aria-label="Zoom out" onClick={() => controller.current?.zoomOut()}><Minus /></button>
        </div>
      )}
      <div className={group}>
        <button type="button" className={btn} aria-label={onLocate ? "Use my location" : "Back to the results"} onClick={locate}><LocateFixed /></button>
      </div>
      <div className={group}>
        <button type="button" className={cn(btn, "text-[13px] font-semibold")} aria-label={is3d ? "Show flat map" : "Show 3D map"} aria-pressed={is3d} onClick={onToggle3d}>{is3d ? "2D" : "3D"}</button>
      </div>
    </div>
  );
}

/* ------------------------------ Bottom sheet ------------------------------ */

type Snap = "peek" | "half" | "full";

/**
 * The phone and tablet panel: a sheet over the map, dragged by its handle
 * between a peek, half the screen and nearly all of it. Its list scrolls inside.
 */
function BottomSheet({ header, children, initial = "half", peek = 156, top = 128 }: { header: React.ReactNode; children: React.ReactNode; initial?: Snap; peek?: number; top?: number }) {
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
  const at = useMemo(() => ({ full: top, half: Math.max(top, Math.round(h * 0.48)), peek: Math.max(top, h - peek) }), [h, peek, top]);
  const spring = { type: "spring" as const, damping: 36, stiffness: 340 };
  useEffect(() => {
    if (!h) return;
    const c = animate(y, at[snap], reduce ? { duration: 0 } : spring);
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- spring is constant
  }, [snap, at, h, y, reduce]);

  function settle(velocity: number) {
    const now = y.get() + velocity * 0.15;
    const order: Snap[] = ["full", "half", "peek"];
    const best = order.reduce((a, b) => (Math.abs(at[b] - now) < Math.abs(at[a] - now) ? b : a));
    setSnap(best);
    animate(y, at[best], reduce ? { duration: 0 } : { ...spring, velocity });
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
      className={cn("absolute inset-x-0 top-0 z-20 flex flex-col rounded-t-[28px] bg-background shadow-[0_-1px_0_rgb(0_0_0/0.04),0_-8px_32px_rgb(0_0_0/0.12)] lg:hidden", !h && "invisible")}
    >
      <div onPointerDown={(e) => drag.start(e)} className="shrink-0 cursor-grab touch-none select-none active:cursor-grabbing">
        <button
          type="button"
          aria-label={snap === "full" ? "Show the map" : "Show the list"}
          onClick={() => setSnap(snap === "full" ? "peek" : snap === "peek" ? "half" : "full")}
          className="flex w-full justify-center pb-1.5 pt-2"
        >
          <span className="h-[5px] w-9 rounded-full bg-input" />
        </button>
        {header}
      </div>
      <div className="pf-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
    </motion.div>
  );
}

/* ------------------------------ The screen ------------------------------ */

export function MapScreen({ map, formTitle, search, trip, filters, action, title, children, onLocate, initialSheet }: {
  map: { center: LatLng & { label?: string }; pins: Pin[]; activeId?: string | null; onPinClick?: (id: string) => void; radiusM?: number; zoom?: number };
  /** Heading of the request card (desktop only). */
  formTitle?: React.ReactNode;
  /** The destination search field. */
  search: React.ReactNode;
  /** Time and vehicle pills. */
  trip?: React.ReactNode;
  /** Filter pills. */
  filters?: React.ReactNode;
  /** The card's main button (desktop only). */
  action?: React.ReactNode;
  /** Heading row of the list: stays put while the list scrolls. */
  title?: React.ReactNode;
  children: React.ReactNode;
  onLocate?: () => void;
  initialSheet?: Snap;
}) {
  const desktop = useDesktop();
  const controller = useRef<MapController | null>(null);
  const [is3d, setIs3d] = useState(false);
  const [vh, setVh] = useState(800);
  useEffect(() => {
    const on = () => setVh(window.innerHeight);
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  // Keep the pins clear of the controls (desktop) or of the half-open sheet (phones).
  const padding = desktop ? { top: 56, left: 56, right: 88, bottom: 56 } : { top: 150, left: 24, right: 64, bottom: Math.round(vh * 0.52) };

  const mapEl = (
    <MapView {...map} mode={is3d ? "3d" : "2d"} controllerRef={controller} padding={padding} zoomControl={false} className="absolute inset-0"
      labelClassName="hidden lg:block lg:top-auto lg:bottom-3" />
  );

  if (desktop) {
    return (
      <div className="pf-mapscreen grid h-[calc(100dvh-65px)] grid-cols-[400px_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-x-4 p-4 xl:grid-cols-[360px_400px_minmax(0,1fr)] xl:grid-rows-[minmax(0,1fr)]">
        {/* Request card */}
        <section aria-label="Search" className="col-start-1 row-start-1 self-start rounded-[20px] border border-border bg-card p-5 xl:p-6">
          {formTitle && <div className="mb-5">{formTitle}</div>}
          {search}
          {trip && <div className="mt-3 flex flex-wrap gap-2"><ClientOnly>{trip}</ClientOnly></div>}
          {filters && (
            <div className="mt-5 border-t border-border pt-5">
              <div role="group" aria-label="Filters" className="flex flex-wrap gap-2">{filters}</div>
            </div>
          )}
          {action && <div className="mt-5">{action}</div>}
        </section>

        {/* The list */}
        <section aria-label="Parking spaces" className="col-start-1 row-start-2 mt-4 flex min-h-0 flex-col xl:col-start-2 xl:row-start-1 xl:mt-0">
          {title && <div className="shrink-0 px-1 pb-3 xl:pt-1">{title}</div>}
          <div className="pf-scroll -mx-1 min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">{children}</div>
        </section>

        {/* The map */}
        <div className="relative col-start-2 row-span-2 row-start-1 overflow-hidden rounded-[20px] bg-muted xl:col-start-3 xl:row-span-1">
          {mapEl}
          <div className="absolute bottom-6 right-4 z-30">
            <MapControls controller={controller} onLocate={onLocate} is3d={is3d} onToggle3d={() => setIs3d((v) => !v)} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="pf-mapscreen relative h-[calc(100dvh-52px-max(env(safe-area-inset-bottom),0.5rem))] overflow-hidden md:h-[calc(100dvh-65px)]">
      {mapEl}
      {/* Search and pills over the map. Trip times read the clock, so they render after hydration. */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 space-y-2.5 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="pointer-events-auto rounded-xl shadow-[0_0_0_1px_rgb(0_0_0/0.04),0_4px_16px_rgb(0_0_0/0.14)] [&_input]:bg-card">{search}</div>
        {(trip || filters) && (
          <div role="group" aria-label="Filters" className="no-scrollbar pointer-events-auto -mx-3 flex gap-2 overflow-x-auto px-3 pb-2">
            {trip && <ClientOnly>{trip}</ClientOnly>}
            {filters}
          </div>
        )}
      </div>
      <div className="absolute right-3 top-[calc(8.25rem+env(safe-area-inset-top))] z-10">
        <MapControls controller={controller} onLocate={onLocate} compact is3d={is3d} onToggle3d={() => setIs3d((v) => !v)} />
      </div>
      <BottomSheet header={title ? <div className="px-5 pb-3">{title}</div> : null} initial={initialSheet}>{children}</BottomSheet>
    </div>
  );
}
