"use client";
import Link from "next/link";
import { motion } from "framer-motion";
import { BadgeCheck, Bike, Car, Footprints, Heart, MapPin, ShieldCheck, Umbrella, Zap } from "lucide-react";
import { formatINR } from "@/driver/lib/money";
import { VEHICLE_LABEL } from "@/driver/lib/labels";
import type { Availability, ParkingSummary, VehicleType } from "@/driver/types";
import { cn } from "@/lib/utils";
import { ParkingPhoto } from "./parking-photo";
import { Badge, MockBadge, Rating } from "./ui";

export function VehicleIcon({ type, className }: { type: VehicleType; className?: string }) {
  return type === "two_wheeler" ? <Bike className={className} aria-hidden /> : <Car className={className} aria-hidden />;
}

const AVAIL: Record<Availability, { label: string; tone: "success" | "warning" | "danger" }> = {
  available: { label: "Available", tone: "success" },
  limited: { label: "Limited", tone: "warning" },
  unavailable: { label: "Booked for your time", tone: "danger" },
};

export function AvailabilityBadge({ value }: { value: Availability }) {
  return <Badge tone={AVAIL[value].tone}>{AVAIL[value].label}</Badge>;
}

export function SaveButton({ saved, onToggle, className }: { saved: boolean; onToggle: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={saved ? "Remove from saved" : "Save parking"}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onToggle(); }}
      className={cn("flex size-9 items-center justify-center rounded-full bg-white/90 text-foreground shadow transition-transform active:scale-90 dark:bg-black/60", className)}
    >
      <motion.span key={String(saved)} initial={{ scale: 0.6 }} animate={{ scale: 1 }}>
        <Heart className={cn("size-[18px]", saved ? "fill-rose-500 text-rose-500" : "text-current")} />
      </motion.span>
    </button>
  );
}

/** Full result card: everything the spec lists for a search result. */
export function ParkingCard({ p, href, saved, onToggleSave, active, onHover }: {
  p: ParkingSummary; href: string; saved?: boolean; onToggleSave?: () => void; active?: boolean; onHover?: (id: string | null) => void;
}) {
  return (
    <Link
      href={href}
      onMouseEnter={() => onHover?.(p.id)}
      onMouseLeave={() => onHover?.(null)}
      onFocus={() => onHover?.(p.id)}
      data-unavailable={p.availability === "unavailable"}
      className={cn("group flex gap-3 rounded-2xl border bg-card p-2.5 data-[unavailable=true]:opacity-75 shadow-card transition-[border-color,transform] hover:-translate-y-0.5 sm:flex-col sm:p-0", active ? "border-primary" : "border-border")}
    >
      <div className="relative aspect-square w-28 shrink-0 overflow-hidden rounded-xl bg-muted sm:aspect-[4/3] sm:w-full sm:rounded-b-none sm:rounded-t-2xl">
        <ParkingPhoto photo={p.cover_photo} className="transition-transform duration-500 group-hover:scale-[1.03]" />
        {onToggleSave && <SaveButton saved={!!saved} onToggle={onToggleSave} className="absolute right-2 top-2 hidden sm:flex" />}
        {p.is_mock && <MockBadge className="absolute bottom-2 left-2 hidden sm:inline-flex">Demo</MockBadge>}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5 sm:p-3.5 sm:pt-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug">{p.title}</h3>
          <Rating value={p.rating} count={p.review_count} className="shrink-0" />
        </div>
        <p className="truncate text-sm text-muted-foreground">
          {p.approx_area}
          {p.walk_minutes != null && <> · <Footprints className="inline size-3.5 align-[-2px]" aria-hidden /> {p.walk_minutes} min walk</>}
        </p>
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <MapPin className="size-3.5 shrink-0" aria-hidden /><span className="font-mono">{p.approx_location.lat.toFixed(4)}, {p.approx_location.lng.toFixed(4)}</span><span>(approx.) · {p.spaces_count} bay{p.spaces_count === 1 ? "" : "s"}</span>
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <AvailabilityBadge value={p.availability} />
          {p.verified && <Badge tone="info"><BadgeCheck />Verified</Badge>}
          <Badge>{p.covered ? <><Umbrella />Covered</> : "Open air"}</Badge>
          {p.cctv && <Badge><ShieldCheck />CCTV</Badge>}
          {p.ev_charging && <Badge><Zap />EV</Badge>}
        </div>
        <div className="flex items-end justify-between gap-2 pt-0.5">
          <span className="flex items-center gap-1 text-muted-foreground" title={p.vehicle_types.map((t) => VEHICLE_LABEL[t]).join(", ")}>
            {[...new Set(p.vehicle_types.map((t) => (t === "two_wheeler" ? "two" : "car")))].map((k) => <VehicleIcon key={k} type={k === "two" ? "two_wheeler" : "sedan"} className="size-4" />)}
            <span className="sr-only">Fits {p.vehicle_types.map((t) => VEHICLE_LABEL[t]).join(", ")}</span>
            <span className="text-xs">{p.vehicle_types.length === 1 ? VEHICLE_LABEL[p.vehicle_types[0]] : `${p.vehicle_types.length} vehicle types`}</span>
          </span>
          <span className="text-right">
            <span className="text-base font-semibold">{formatINR(p.hourly_paise)}</span><span className="text-sm text-muted-foreground">/hr</span>
            {p.estimate_paise != null && <span className="block text-xs text-muted-foreground">{formatINR(p.estimate_paise)} total</span>}
          </span>
        </div>
      </div>
    </Link>
  );
}

/**
 * One result in the map screen's panel: photo, title, price, walk, rating,
 * availability, verification, cover and the vehicles it fits. Pointing at a
 * row lights up its pin on the map.
 */
export function ParkingRow({ p, href, saved, onToggleSave, active, onHover }: {
  p: ParkingSummary; href: string; saved?: boolean; onToggleSave?: () => void; active?: boolean; onHover?: (id: string | null) => void;
}) {
  const fits = p.vehicle_types.map((t) => VEHICLE_LABEL[t]);
  return (
    <Link
      href={href}
      onMouseEnter={() => onHover?.(p.id)}
      onMouseLeave={() => onHover?.(null)}
      onFocus={() => onHover?.(p.id)}
      onBlur={() => onHover?.(null)}
      data-active={active || undefined}
      data-unavailable={p.availability === "unavailable" || undefined}
      className="group flex gap-3 rounded-2xl p-2.5 transition-colors hover:bg-muted data-[active]:bg-muted data-[unavailable]:opacity-80"
    >
      <div className="relative size-[88px] shrink-0 overflow-hidden rounded-xl bg-muted">
        <ParkingPhoto photo={p.cover_photo} className="transition-transform duration-500 group-hover:scale-[1.04]" />
        {p.is_mock && <MockBadge className="absolute bottom-1 left-1 px-1.5 py-0 text-[9px]">Demo</MockBadge>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug">{p.title}</h3>
          <span className="shrink-0 text-right leading-tight">
            <span className="text-[15px] font-semibold">{formatINR(p.hourly_paise)}</span><span className="text-xs text-muted-foreground">/hr</span>
            {p.estimate_paise != null && <span className="block text-[11px] text-muted-foreground">{formatINR(p.estimate_paise)} total</span>}
          </span>
        </div>
        <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
          {p.approx_area}
          {p.walk_minutes != null && p.walk_minutes <= 25 ? <> · <Footprints className="inline size-3.5 align-[-2px]" aria-hidden /> {p.walk_minutes} min walk</> : p.distance_m != null ? ` · ${(p.distance_m / 1000).toFixed(1)} km away` : null}
          {" · "}{p.covered ? "Covered" : "Open air"}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          <AvailabilityBadge value={p.availability} />
          {p.verified && <Badge tone="info"><BadgeCheck />Verified</Badge>}
        </div>
        <div className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground">
          <Rating value={p.rating} count={p.review_count} className="text-xs" />
          <span aria-hidden>·</span>
          <span className="inline-flex min-w-0 items-center gap-1" title={fits.join(", ")}>
            {[...new Set(p.vehicle_types.map((t) => (t === "two_wheeler" ? "two" : "car")))].map((k) => <VehicleIcon key={k} type={k === "two" ? "two_wheeler" : "sedan"} className="size-3.5 shrink-0" />)}
            <span className="truncate">{fits.length > 2 ? `${fits.length} vehicle types` : fits.join(", ")}</span>
          </span>
          {onToggleSave && <SaveButton saved={!!saved} onToggle={onToggleSave} className="ml-auto size-8 bg-transparent shadow-none hover:bg-card dark:bg-transparent" />}
        </div>
      </div>
    </Link>
  );
}

/** Compact card for horizontal carousels on the home screen. */
export function ParkingTile({ p, href }: { p: ParkingSummary; href: string }) {
  return (
    <Link href={href} className="group block w-60 shrink-0 snap-start overflow-hidden rounded-2xl border border-border bg-card shadow-card">
      <div className="relative aspect-[16/10] bg-muted">
        <ParkingPhoto photo={p.cover_photo} className="transition-transform duration-500 group-hover:scale-[1.03]" />
        <span className="absolute right-2 top-2 rounded-full bg-card/95 px-2 py-0.5 text-xs font-semibold shadow">{formatINR(p.hourly_paise)}/hr</span>
      </div>
      <div className="space-y-0.5 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm font-semibold">{p.title}</p>
        </div>
        <p className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="truncate">{p.approx_area}{p.distance_m != null && ` · ${p.distance_m < 1000 ? `${p.distance_m} m` : `${(p.distance_m / 1000).toFixed(1)} km`}`}</span>
          <Rating value={p.rating} className="text-xs" />
        </p>
      </div>
    </Link>
  );
}

export function ParkingCardSkeleton() {
  return (
    <div className="flex gap-3 rounded-2xl border border-border bg-card p-2.5 sm:flex-col sm:p-0" aria-hidden>
      <div className="aspect-square w-28 animate-pulse rounded-xl bg-muted sm:aspect-[4/3] sm:w-full sm:rounded-b-none" />
      <div className="flex-1 space-y-2 sm:p-3.5">
        <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
        <div className="h-5 w-2/3 animate-pulse rounded bg-muted" />
      </div>
    </div>
  );
}

export function ParkingRowSkeleton() {
  return (
    <div className="flex gap-3 p-2.5" aria-hidden>
      <div className="size-[88px] shrink-0 animate-pulse rounded-xl bg-muted" />
      <div className="flex-1 space-y-2 pt-1">
        <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
        <div className="h-5 w-2/3 animate-pulse rounded bg-muted" />
      </div>
    </div>
  );
}
