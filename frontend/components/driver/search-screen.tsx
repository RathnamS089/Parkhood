"use client";
/**
 * The search screen shared by home and the results: destination search, trip
 * pills and a list. Maps were removed: lots show as photos of the real place.
 */
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Building2, Car, Clock, History, Hospital, MapPin, Search, ShoppingBag, TrainFront, UtensilsCrossed, X } from "lucide-react";
import { hasGoogleMaps } from "@shared/driver/config";
import { PLACE_CATEGORY_LABEL, VEHICLE_LABEL } from "@shared/driver/lib/labels";
import { fmtTime, formatMinutes, istParts, relativeDay } from "@shared/driver/lib/time";
import { placesService, recentSearches } from "@/driver/services";
import type { Place, PlaceCategory, Vehicle, VehicleType } from "@shared/driver/types";
import { cn } from "@/lib/utils";
import { VehicleChips } from "./trip-controls";
import { ClientOnly, Sheet, inputClass } from "./ui";

const desktopQuery = "(min-width: 1024px)";
function subscribeDesktop(cb: () => void) {
  const mq = window.matchMedia(desktopQuery);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
/** Desktop layout (columns) from 1024 px; below that one column. */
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
    }, typed ? 250 : 0);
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

/** A capsule control: grey in the desktop card, white and raised on phones. */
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

/* ------------------------------ The screen ------------------------------ */

/**
 * Search layout shared by the home and results screens. No map: on desktop a
 * request card (where, when, which vehicle, filters) stays on the left while
 * the list of spaces and photo cards of public lots scroll beside it. On
 * phones the search sits on top and the list follows.
 */
export function SearchScreen({ formTitle, search, trip, filters, action, title, children }: {
  /** Heading of the request card. */
  formTitle?: React.ReactNode;
  /** The destination search field. */
  search: React.ReactNode;
  /** Time and vehicle pills. */
  trip?: React.ReactNode;
  /** Filter pills. */
  filters?: React.ReactNode;
  /** The card's main button. */
  action?: React.ReactNode;
  /** Heading row of the list. */
  title?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto grid max-w-6xl gap-x-8 gap-y-5 px-4 pb-10 pt-4 lg:grid-cols-[360px_minmax(0,1fr)] lg:px-6 lg:pt-6">
      <section aria-label="Search" className="lg:sticky lg:top-[89px] lg:self-start lg:rounded-[20px] lg:border lg:border-border lg:bg-card lg:p-6">
        {formTitle && <div className="mb-4 lg:mb-5">{formTitle}</div>}
        {search}
        {trip && <div className="mt-3 flex flex-wrap gap-2"><ClientOnly>{trip}</ClientOnly></div>}
        {filters && (
          <div className="mt-3 lg:mt-5 lg:border-t lg:border-border lg:pt-5">
            <div role="group" aria-label="Filters" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">{filters}</div>
          </div>
        )}
        {action && <div className="mt-4 lg:mt-5">{action}</div>}
      </section>
      <section aria-label="Parking" className="min-w-0">
        {title && <div className="pb-3">{title}</div>}
        {children}
      </section>
    </div>
  );
}
