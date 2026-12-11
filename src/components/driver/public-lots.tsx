"use client";
import { Bike, Car, Navigation, Plus } from "lucide-react";
import type { PublicLot, PublicLotsResponse } from "@/driver/services";
import { isMockMode } from "@/driver/config";
import { lotPrefillParams } from "@/lib/lot-prefill";
import { directionsUrl, lotLabel } from "@/lib/osm-parking";
import { cn } from "@/lib/utils";

const LAYOUT: Record<NonNullable<PublicLot["layout"]>, string> = {
  surface: "Open lot", multi_storey: "Multi-level", underground: "Underground", street_side: "Street side", rooftop: "Rooftop",
};

export function lotFacts(l: PublicLot) {
  const facts = [
    l.layout ? LAYOUT[l.layout] : null,
    l.fee === "free" ? "Free" : l.fee === "paid" ? "Paid" : null,
    l.access === "customers" ? "For visitors" : null,
    l.capacity ? `${l.capacity} spaces` : null,
  ];
  return facts.filter(Boolean).join(" · ");
}

const distance = (m?: number) => (m == null ? null : m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

/**
 * Real public lots near the destination, from OpenStreetMap. Shown below
 * Parkhood's bookable spaces, never mixed in with them: they can't be booked
 * here and nobody knows how full they are right now.
 */
export function PublicLotsSection({ data, activeId, onHover, className }: {
  data: PublicLotsResponse | null; activeId?: string | null; onHover?: (id: string | null) => void; className?: string;
}) {
  if (!data?.lots.length) return null;
  return (
    <section aria-labelledby="public-lots-title" className={cn("mt-4 border-t border-foreground/10 pt-4", className)}>
      <h2 id="public-lots-title" className="px-2 text-[17px] font-semibold tracking-[-0.01em]">Public parking nearby</h2>
      <p className="px-2 text-[13px] text-muted-foreground">Can't be booked on ParkFee, and how full they are isn't known.</p>
      <ul className="mt-2">
        {data.lots.map((l) => (
          <li key={l.id} id={`lot-${l.id}`}
            onMouseEnter={() => onHover?.(l.id)} onMouseLeave={() => onHover?.(null)}
            className={cn("flex items-center gap-3 rounded-2xl px-2 py-2.5 transition-colors", activeId === l.id && "bg-field")}>
            <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-field text-muted-foreground">
              {l.vehicle === "two_wheeler" ? <Bike className="size-5" /> : <Car className="size-5" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-medium">{lotLabel(l)}</p>
              <p className="truncate text-[13px] text-muted-foreground">{[distance(l.distance_m), lotFacts(l)].filter(Boolean).join(" · ")}</p>
            </div>
            <a href={directionsUrl(l)} target="_blank" rel="noreferrer"
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-field px-3 text-[13px] font-medium hover:bg-[color-mix(in_oklab,var(--field),var(--foreground)_6%)]"
              aria-label={`Directions to ${lotLabel(l)}`}>
              <Navigation className="size-3.5" aria-hidden /> Directions
            </a>
            {/* Listing needs a real host account, so the button only shows in shared mode. */}
            {!isMockMode && <a href={`/host/listings?${lotPrefillParams(l)}`}
              className="grid size-8 shrink-0 place-items-center rounded-full bg-field hover:bg-[color-mix(in_oklab,var(--field),var(--foreground)_6%)]"
              aria-label={`Own or run ${lotLabel(l)}? List it on ParkFee`} title="Own or run this lot? List it on ParkFee">
              <Plus className="size-4" aria-hidden />
            </a>}
          </li>
        ))}
      </ul>
      <p className="px-2 pt-1 text-[12px] text-muted-foreground">
        {!isMockMode && <>Run one of these lots? Tap <Plus className="inline size-3 align-[-1px]" aria-label="plus" /> to list it on ParkFee. </>}Lot data <a href={data.attribution.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">{data.attribution.text}</a>.
      </p>
    </section>
  );
}
