"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowLeft, Bike, Car, Clock, CircleParking, Info, Navigation, Search } from "lucide-react";
import { useAsync } from "@/driver/hooks/use-async";
import { tripFromParams, tripToParams } from "@/driver/lib/trip";
import { publicParkingService } from "@/driver/services";
import { directionsUrl, lotLabel } from "@shared/lib/osm-parking";
import { cn } from "@/lib/utils";
import { LotPicture, PhotoCredit, lotDistance, lotFacts, lotLayoutLabel } from "../public-lots";
import { Badge, Button, EmptyState, ErrorState, Skeleton } from "../ui";

/** OpenStreetMap page of the lot ("osm:way/123" -> openstreetmap.org/way/123), for the data credit. */
const osmUrl = (id: string) => `https://www.openstreetmap.org/${id.replace(/^osm:/, "")}`;

/**
 * A public parking lot: the street photos taken at it, what it is, and
 * directions. No map: the photos show the place. Not bookable, so it points
 * to ParkFee's own spaces nearby as the way to get a guaranteed spot.
 */
export function LotDetailsScreen({ slug }: { slug: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const trip = useMemo(() => tripFromParams(new URLSearchParams(sp.toString())), [sp]);
  const from = trip.dest ? { lat: trip.dest.lat, lng: trip.dest.lng } : null;
  const res = useAsync(() => publicParkingService.get(slug, from), [slug, from?.lat, from?.lng]);
  const [shown, setShown] = useState(0);
  const back = () => (window.history.length > 1 ? router.back() : router.push(`/explore?${tripToParams(trip)}`));
  const round = "grid size-10 place-items-center rounded-full bg-card/95 text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.1),0_4px_14px_rgb(0_0_0/0.14)] transition-transform active:scale-95 [&_svg]:size-[18px]";

  if (res.error) return <div className="mx-auto max-w-3xl p-4"><ErrorState message={res.error} onRetry={() => res.reload()} /></div>;
  if (!res.loading && !res.data) {
    return (
      <div className="mx-auto max-w-3xl p-4">
        <EmptyState icon={<CircleParking />} title="This lot isn't in the list" description="It may have closed or been removed from OpenStreetMap."
          action={<Button asChild variant="secondary"><Link href={`/explore?${tripToParams(trip)}`}>Back to parking</Link></Button>} />
      </div>
    );
  }
  const lot = res.data?.lot;
  const photo = lot?.photos[shown];
  const name = lot ? lotLabel(lot) : "";
  const facts = lot ? lotFacts(lot) : "";
  const findNear = lot ? `/explore?${tripToParams({ ...trip, dest: { name, lat: lot.lat, lng: lot.lng } })}` : "/explore";

  return (
    <div className="mx-auto max-w-5xl md:px-6 md:pt-6">
      {/* Photos of the place */}
      <div className="relative">
        {lot
          ? <LotPicture key={`${lot.id}-${shown}`} lot={lot} index={shown} eager className="block aspect-[4/3] w-full md:aspect-[2/1] md:rounded-[20px]" />
          : <Skeleton className="aspect-[4/3] w-full rounded-none md:aspect-[2/1] md:rounded-[20px]" />}
        <div className="absolute inset-x-0 top-0 flex items-center justify-between p-3 md:p-4">
          <button type="button" className={round} aria-label="Back" onClick={back}><ArrowLeft /></button>
        </div>
      </div>
      {lot && lot.photos.length > 1 && (
        <div role="group" aria-label="Photos" className="no-scrollbar flex gap-2 overflow-x-auto px-4 pt-3 md:px-0">
          {lot.photos.map((ph, n) => (
            <button key={ph.id} type="button" aria-label={`Photo ${n + 1} of ${lot.photos.length}`} aria-pressed={n === shown} onClick={() => setShown(n)}
              className={cn("relative h-16 w-24 shrink-0 overflow-hidden rounded-xl outline-offset-2 transition-opacity", n === shown ? "ring-2 ring-foreground" : "opacity-70 hover:opacity-100")}>
              <LotPicture lot={lot} index={n} className="size-full" />
            </button>
          ))}
        </div>
      )}
      {photo && <PhotoCredit photo={photo} className="block px-4 pt-2 md:px-0" />}

      {!lot ? (
        <div className="space-y-3 p-4 md:px-0"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-4 w-1/3" /><Skeleton className="h-24 w-full" /></div>
      ) : (
        <div className="grid gap-10 px-4 pt-6 md:grid-cols-[minmax(0,1fr)_300px] md:px-0 lg:gap-16">
          <div className="min-w-0 space-y-8 [&>section]:border-t [&>section]:border-border [&>section]:pt-8">
            <header className="space-y-3">
              <h1 className="text-[28px] font-bold leading-tight tracking-[-0.025em] md:text-[34px]">{name}</h1>
              <p className="text-[15px] text-muted-foreground">
                {[lot.distance_m != null && trip.dest ? `${lotDistance(lot.distance_m)} from ${trip.dest.name}` : null, facts].filter(Boolean).join(" · ") || "Public parking"}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{lot.vehicle === "two_wheeler" ? <Bike /> : <Car />}{lot.vehicle === "two_wheeler" ? "Two-wheelers" : "Cars"}</Badge>
                <Badge>Public lot</Badge>
                {!lot.photos.length && <Badge>No street photo yet</Badge>}
              </div>
            </header>

            <section className="space-y-3">
              <h2 className="text-[22px] font-semibold tracking-[-0.015em]">About this lot</h2>
              <dl className="grid gap-x-6 gap-y-4 text-[15px] sm:grid-cols-2">
                <Fact label="Type" value={lotLayoutLabel(lot) ?? "Not known"} />
                <Fact label="Fee" value={lot.fee === "free" ? "Free" : lot.fee === "paid" ? "Paid" : "Not known"} />
                <Fact label="Spaces" value={lot.capacity ? String(lot.capacity) : "Not known"} />
                <Fact label="Who can park" value={lot.access === "customers" ? "Visitors of the place it belongs to" : "Anyone"} />
                {lot.opening_hours && <Fact label="Hours" value={lot.opening_hours} icon={<Clock className="size-4" aria-hidden />} />}
                {lot.operator && <Fact label="Run by" value={lot.operator} />}
              </dl>
            </section>

            <section className="space-y-2">
              <p className="flex items-start gap-2 text-[15px] text-muted-foreground"><Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                This is a public lot. It can't be booked on ParkFee, and how full it is right now isn't known. Fees and hours come from OpenStreetMap and may be out of date.</p>
              <p className="text-[12px] text-muted-foreground">
                Lot data <a href={osmUrl(lot.id)} target="_blank" rel="noreferrer" className="underline underline-offset-2">© OpenStreetMap contributors</a>.
              </p>
            </section>
          </div>

          <aside className="space-y-3 md:sticky md:top-[89px] md:self-start">
            <Button asChild block size="lg"><a href={directionsUrl(lot)} target="_blank" rel="noreferrer"><Navigation />Directions</a></Button>
            <Button asChild block size="lg" variant="secondary"><Link href={findNear}><Search />Book a ParkFee space nearby</Link></Button>
            <p className="text-center text-[13px] text-muted-foreground">Directions open in Google Maps.</p>
          </aside>
        </div>
      )}
    </div>
  );
}

function Fact({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return (
    <div>
      <dt className="flex items-center gap-1.5 text-[13px] text-muted-foreground">{icon}{label}</dt>
      <dd className="mt-0.5 font-medium">{value}</dd>
    </div>
  );
}
