"use client";
import Link from "next/link";
import { motion } from "framer-motion";
import { BadgeCheck, Bike, Car, Heart, Navigation } from "lucide-react";
import { formatINR } from "@/driver/lib/money";
import { VEHICLE_LABEL } from "@shared/driver/lib/labels";
import type { Availability, ParkingSummary, VehicleType } from "@shared/driver/types";
import { googleMapsDirectionsUrl } from "@shared/lib/directions";
import { cn } from "@/lib/utils";
import { ParkingPhoto } from "./parking-photo";
import { MockBadge, Rating } from "./ui";

export function VehicleIcon({ type, className }: { type: VehicleType; className?: string }) {
  return type === "two_wheeler" ? <Bike className={className} aria-hidden /> : <Car className={className} aria-hidden />;
}

const AVAIL: Record<Availability, { label: string; dot: string }> = {
  available: { label: "Available", dot: "bg-[#34c759]" },
  limited: { label: "Limited", dot: "bg-[#ff9f0a]" },
  unavailable: { label: "Booked for your time", dot: "bg-[#ff3b30]" },
};

/** Availability as a coloured dot and a word, so colour is never the only signal. */
export function AvailabilityBadge({ value, className }: { value: Availability; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[13px] font-medium", value === "unavailable" ? "text-muted-foreground" : "text-foreground", className)}>
      <span aria-hidden className={cn("size-2 rounded-full", AVAIL[value].dot)} />{AVAIL[value].label}
    </span>
  );
}

export function SaveButton({ saved, onToggle, className }: { saved: boolean; onToggle: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={saved ? "Remove from saved" : "Save parking"}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onToggle(); }}
      className={cn("grid size-9 place-items-center rounded-full bg-card/95 text-foreground shadow-[0_1px_4px_rgb(0_0_0/0.16)] transition-transform active:scale-90", className)}
    >
      <motion.span key={String(saved)} initial={{ scale: 0.6 }} animate={{ scale: 1 }} transition={{ type: "spring", damping: 14, stiffness: 400 }}>
        <Heart className={cn("size-[18px]", saved ? "fill-[#ff2d55] text-[#ff2d55]" : "text-current")} />
      </motion.span>
    </button>
  );
}

/**
 * Google Maps directions to the space's area (the exact spot comes with the
 * booking). A button that opens a tab, because the row around it is a link.
 */
export function DirectionsButton({ p, className }: { p: ParkingSummary; className?: string }) {
  return (
    <button
      type="button"
      title="Directions to the area in Google Maps"
      aria-label={`Directions to the area of ${p.title} in Google Maps`}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); window.open(googleMapsDirectionsUrl(p.approx_location), "_blank", "noopener,noreferrer"); }}
      className={cn("grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-field hover:text-foreground [&_svg]:size-[17px]", className)}
    >
      <Navigation aria-hidden />
    </button>
  );
}

const walkOrDistance = (p: ParkingSummary) =>
  p.walk_minutes != null && p.walk_minutes <= 25 ? `${p.walk_minutes} min walk` : p.distance_m != null ? `${(p.distance_m / 1000).toFixed(1)} km away` : null;

/** Card for grids (saved spaces): photo on top, then the essentials. */
export function ParkingCard({ p, href, saved, onToggleSave, active, onHover, showAvailability = true }: {
  p: ParkingSummary; href: string; saved?: boolean; onToggleSave?: () => void; active?: boolean; onHover?: (id: string | null) => void;
  /** Off where no time has been chosen yet (the landing page). */
  showAvailability?: boolean;
}) {
  return (
    <Link
      href={href}
      onMouseEnter={() => onHover?.(p.id)}
      onMouseLeave={() => onHover?.(null)}
      onFocus={() => onHover?.(p.id)}
      data-active={active || undefined}
      className="group block rounded-2xl outline-offset-4"
    >
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-muted">
        <ParkingPhoto photo={p.cover_photo} className="transition-transform duration-700 ease-[var(--ease-out)] group-hover:scale-[1.03]" />
        {onToggleSave && <SaveButton saved={!!saved} onToggle={onToggleSave} className="absolute right-2.5 top-2.5" />}
        {p.is_mock && <MockBadge className="absolute bottom-2.5 left-2.5" />}
      </div>
      <div className="mt-3 flex items-start justify-between gap-3">
        <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug">{p.title}</h3>
        <span className="shrink-0 text-[15px] font-semibold tabular-nums">{formatINR(p.hourly_paise)}<span className="font-normal text-muted-foreground">/hr</span></span>
      </div>
      <p className="mt-0.5 truncate text-[13px] text-muted-foreground">{[p.approx_area, walkOrDistance(p)].filter(Boolean).join(" · ")}</p>
      <div className="mt-1.5 flex items-center gap-3">{showAvailability && <AvailabilityBadge value={p.availability} />}<Rating value={p.rating} count={p.review_count} className="text-[13px]" /></div>
    </Link>
  );
}

/**
 * One result in the list beside the map: photo, title, price, walk, availability
 * and rating. Pointing at a row lights up its pin on the map, and the pin you
 * point at rings its row.
 */
export function ParkingRow({ p, href, saved, onToggleSave, active, onHover, headingLevel = "h3" }: {
  p: ParkingSummary; href: string; saved?: boolean; onToggleSave?: () => void; active?: boolean; onHover?: (id: string | null) => void;
  /** h2 where the list sits straight under the page's h1. */
  headingLevel?: "h2" | "h3";
}) {
  const fits = p.vehicle_types.map((t) => VEHICLE_LABEL[t]);
  const Title = headingLevel;
  const booked = p.availability === "unavailable";
  return (
    <Link
      href={href}
      onMouseEnter={() => onHover?.(p.id)}
      onMouseLeave={() => onHover?.(null)}
      onFocus={() => onHover?.(p.id)}
      onBlur={() => onHover?.(null)}
      data-active={active || undefined}
      className="group relative flex gap-4 rounded-2xl p-3 transition-[background-color,box-shadow] duration-200 hover:bg-field data-[active]:bg-field"
    >
      <div className={cn("relative size-[76px] shrink-0 overflow-hidden rounded-xl bg-muted transition-opacity", booked && "opacity-50")}>
        <ParkingPhoto photo={p.cover_photo} />
        {p.is_mock && <span className="sr-only">Demo listing</span>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <Title className="line-clamp-2 text-[15px] font-semibold leading-snug">
            {p.title}
            {p.verified && <BadgeCheck className="ml-1 inline size-4 align-[-3px] text-accent-text" aria-label="Verified" />}
          </Title>
          <span className="shrink-0 text-right leading-tight">
            <span className="text-[17px] font-semibold tabular-nums">{formatINR(p.hourly_paise)}</span><span className="text-[13px] text-muted-foreground">/hr</span>
            {p.estimate_paise != null && <span className="mt-0.5 block text-[13px] tabular-nums text-muted-foreground">{formatINR(p.estimate_paise)} total</span>}
          </span>
        </div>
        <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
          {[walkOrDistance(p), p.covered ? "Covered" : "Open air", fits.length > 2 ? `${fits.length} vehicle types` : fits.join(", ")].filter(Boolean).join(" · ")}
        </p>
        <div className="mt-1.5 flex items-center gap-3">
          <AvailabilityBadge value={p.availability} />
          <Rating value={p.rating} count={p.review_count} className="text-[13px]" />
          <DirectionsButton p={p} className="-my-2 ml-auto" />
          {onToggleSave && <SaveButton saved={!!saved} onToggle={onToggleSave} className="-my-2 size-8 bg-transparent text-muted-foreground shadow-none hover:text-foreground" />}
        </div>
      </div>
    </Link>
  );
}

/** Compact card for horizontal rows. */
export function ParkingTile({ p, href }: { p: ParkingSummary; href: string }) {
  return (
    <Link href={href} className="group block w-60 shrink-0 snap-start">
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-muted">
        <ParkingPhoto photo={p.cover_photo} className="transition-transform duration-700 ease-[var(--ease-out)] group-hover:scale-[1.03]" />
      </div>
      <p className="mt-2.5 truncate text-[15px] font-semibold">{p.title}</p>
      <p className="flex items-center justify-between gap-2 text-[13px] text-muted-foreground">
        <span className="truncate">{p.approx_area}</span>
        <span className="shrink-0 font-medium text-foreground">{formatINR(p.hourly_paise)}/hr</span>
      </p>
    </Link>
  );
}

export function ParkingCardSkeleton() {
  return (
    <div aria-hidden>
      <div className="aspect-[4/3] w-full animate-pulse rounded-2xl bg-muted" />
      <div className="space-y-2 pt-3">
        <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
        <div className="h-5 w-2/3 animate-pulse rounded bg-muted" />
      </div>
    </div>
  );
}

export function ParkingRowSkeleton() {
  return (
    <div className="flex gap-4 p-3" aria-hidden>
      <div className="size-[76px] shrink-0 animate-pulse rounded-xl bg-muted" />
      <div className="flex-1 space-y-2 pt-1">
        <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
        <div className="h-5 w-2/3 animate-pulse rounded bg-muted" />
      </div>
    </div>
  );
}
