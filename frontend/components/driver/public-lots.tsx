"use client";
/* eslint-disable @next/next/no-img-element -- lot photos come from Supabase Storage (or the Mapillary redirect) */
import Link from "next/link";
import { useState } from "react";
import { Bike, Camera, Car, Navigation } from "lucide-react";
import type { PublicLot, PublicLotsResponse } from "@/driver/services";
import { directionsUrl, lotLabel, lotSlug } from "@shared/lib/osm-parking";
import { MAPILLARY_ATTRIBUTION, MAPILLARY_LICENCE_URL, photoPageUrl } from "@shared/lib/public-lots";
import { cn } from "@/lib/utils";
import { Skeleton } from "./ui";

const LAYOUT: Record<NonNullable<PublicLot["layout"]>, string> = {
  surface: "Open lot", multi_storey: "Multi-level", underground: "Underground", street_side: "Street side", rooftop: "Rooftop",
};

export const lotLayoutLabel = (l: PublicLot) => (l.layout ? LAYOUT[l.layout] : null);

export function lotFacts(l: PublicLot) {
  const facts = [
    l.layout ? LAYOUT[l.layout] : null,
    l.fee === "free" ? "Free" : l.fee === "paid" ? "Paid" : null,
    l.access === "customers" ? "For visitors" : null,
    l.capacity ? `${l.capacity} spaces` : null,
  ];
  return facts.filter(Boolean).join(" · ");
}

export const lotDistance = (m?: number) => (m == null ? null : m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

/** Link to a lot's page. `query` carries the trip (destination, time) so the page can say how far it is. */
export const lotHref = (l: PublicLot, query?: string) => `/lots/${lotSlug(l.id)}${query ? `?${query}` : ""}`;

/** One street photo of a lot, or a plain tile with a car or bike when there's none (or it fails to load). */
export function LotPicture({ lot, index = 0, className, eager }: { lot: PublicLot; index?: number; className?: string; eager?: boolean }) {
  const [broken, setBroken] = useState(false);
  const photo = lot.photos[index];
  if (!photo || broken) {
    return (
      // grid goes last so a caller's "block" can't undo the centring (cn keeps the later display class).
      <span className={cn("bg-field text-muted-foreground", className, "grid place-items-center")}>
        <span className="flex flex-col items-center gap-1.5 text-[13px]">
          {lot.vehicle === "two_wheeler" ? <Bike className="size-7" aria-hidden /> : <Car className="size-7" aria-hidden />}
          No street photo yet
        </span>
      </span>
    );
  }
  return (
    <img src={photo.url} alt={`Street view at ${lotLabel(lot)}`} loading={eager ? "eager" : "lazy"} decoding="async"
      onError={() => setBroken(true)} className={cn("object-cover", className)} />
  );
}

/** A public lot as a photo card: the picture of the place first, then what it is and how far. */
export function PublicLotCard({ lot, href, active, onHover }: { lot: PublicLot; href: string; active?: boolean; onHover?: (id: string | null) => void }) {
  const n = lot.photos.length;
  return (
    <article id={`lot-${lot.id}`} onMouseEnter={() => onHover?.(lot.id)} onMouseLeave={() => onHover?.(null)}
      className={cn("group relative flex flex-col rounded-2xl", active && "ring-2 ring-foreground/10 ring-offset-4 ring-offset-background")}>
      <Link href={href} className="block rounded-2xl outline-offset-4">
        <span className="relative block aspect-[4/3] overflow-hidden rounded-2xl bg-muted">
          <LotPicture lot={lot} className="size-full transition-transform duration-700 ease-[var(--ease-out)] group-hover:scale-[1.03]" />
          {n > 1 && (
            <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[12px] font-medium text-white backdrop-blur">
              <Camera className="size-3.5" aria-hidden />{n}<span className="sr-only"> photos</span>
            </span>
          )}
        </span>
        <span className="mt-3 block">
          <span className="line-clamp-2 text-[15px] font-semibold leading-snug">{lotLabel(lot)}</span>
          <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">{[lotDistance(lot.distance_m), lotFacts(lot)].filter(Boolean).join(" · ") || "Public parking"}</span>
        </span>
      </Link>
      <a href={directionsUrl(lot)} target="_blank" rel="noreferrer" aria-label={`Directions to ${lotLabel(lot)}`}
        className="mt-2 inline-flex h-8 w-fit items-center gap-1 rounded-full bg-field px-3 text-[13px] font-medium hover:bg-[color-mix(in_oklab,var(--field),var(--foreground)_6%)]">
        <Navigation className="size-3.5" aria-hidden /> Directions
      </a>
    </article>
  );
}

/** Credit lines the licences ask for: OpenStreetMap for the lot data, Mapillary and Wikimedia Commons for the photos. */
export function LotCredits({ data, className }: { data: { lots: PublicLot[]; attribution: { text: string; url: string } }; className?: string }) {
  const photos = data.lots.some((l) => l.photos.some((p) => p.source !== "commons"));
  const commons = data.lots.some((l) => l.photos.some((p) => p.source === "commons"));
  return (
    <p className={cn("text-[12px] text-muted-foreground", className)}>
      Lot data <a href={data.attribution.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">{data.attribution.text}</a>.
      {photos && <> Street photos <a href={MAPILLARY_LICENCE_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2">{MAPILLARY_ATTRIBUTION}</a>{commons ? " and Wikimedia Commons authors" : ""}; open a lot to see who took each one.</>}
      {!photos && commons && <> Street photos from Wikimedia Commons authors; open a lot to see who took each one and its licence.</>}
    </p>
  );
}

/**
 * Real public lots near the destination, from the public_lots table (or
 * OpenStreetMap until it's seeded), shown as photos of the place. They can't
 * be booked here and nobody knows how full they are, so they're never mixed
 * in with ParkFee's bookable spaces.
 */
export function PublicLotsSection({ data, loading, query, activeId, onHover, title = "Public parking nearby", className }: {
  data: PublicLotsResponse | null; loading?: boolean; query?: string; activeId?: string | null; onHover?: (id: string | null) => void; title?: string; className?: string;
}) {
  if (loading) {
    return (
      <section aria-label={title} className={cn("pt-8", className)}>
        <Skeleton className="h-6 w-48" />
        <div className="mt-4 grid gap-x-4 gap-y-6 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="aspect-[4/3] w-full rounded-2xl" />)}
        </div>
      </section>
    );
  }
  if (!data?.lots.length) return null;
  return (
    <section aria-labelledby="public-lots-title" className={cn("pt-8", className)}>
      <h2 id="public-lots-title" className="text-[20px] font-semibold tracking-[-0.015em]">{title}</h2>
      <p className="mt-0.5 text-[14px] text-muted-foreground">Photos taken at each lot. They can't be booked on ParkFee, and how full they are isn't known.</p>
      <ul className="mt-4 grid gap-x-4 gap-y-7 sm:grid-cols-2 xl:grid-cols-3">
        {data.lots.map((l) => (
          <li key={l.id}><PublicLotCard lot={l} href={lotHref(l, query)} active={activeId === l.id} onHover={onHover} /></li>
        ))}
      </ul>
      <LotCredits data={data} className="pt-5" />
    </section>
  );
}

/** Who took a photo, linked to it on Mapillary or Wikimedia Commons, with its licence, as CC BY and CC BY-SA ask. */
export function PhotoCredit({ photo, className }: { photo: PublicLot["photos"][number]; className?: string }) {
  const when = photo.captured_at ? new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" }).format(new Date(photo.captured_at)) : null;
  const commons = photo.source === "commons";
  const page = commons ? photo.page_url : photoPageUrl(photo.id);
  const by = `Photo${photo.creator ? ` by ${photo.creator}` : ""}`;
  const licence = commons ? `Wikimedia Commons${photo.licence ? `, ${photo.licence}` : ""}` : "Mapillary, CC BY-SA 4.0";
  const licenceUrl = commons ? photo.licence_url : MAPILLARY_LICENCE_URL;
  return (
    <span className={cn("text-[12px] text-muted-foreground", className)}>
      {page
        ? <a href={page} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-2 hover:text-foreground">{by}</a>
        : by}
      {when && `, ${when}`}
      {photo.distance_m != null && `, ${photo.distance_m} m from the lot`}
      {" · "}{licenceUrl ? <a href={licenceUrl} target="_blank" rel="noreferrer" className="hover:text-foreground">{licence}</a> : licence}
      {photo.upscaled && " · AI-upscaled"}
    </span>
  );
}
