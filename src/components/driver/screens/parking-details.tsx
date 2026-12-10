"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BadgeCheck, Clock, DoorOpen, Footprints, Heart, Lock, MapPin, Ruler, Share2, ShieldCheck, Star } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/driver/hooks/session";
import { useAsync } from "@/driver/hooks/use-async";
import { FACILITY_LABEL, VEHICLE_LABEL } from "@/driver/lib/labels";
import { formatINR } from "@/driver/lib/money";
import { fmtDay, fmtTime, istParts } from "@/driver/lib/time";
import { tripFromParams, tripToParams } from "@/driver/lib/trip";
import { availabilityService, errorMessage, parkingService } from "@/driver/services";
import type { ParkingDetails, WeeklyWindow } from "@/driver/types";
import { cn } from "@/lib/utils";
import { MapView } from "../map-view";
import { VehicleIcon } from "../parking-card";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { GlassCard } from "@/components/liquid-glass/glass-card";
import { useGlass } from "../glass";
import { ParkingPhoto, PhotoCredits } from "../parking-photo";
import { SiteView } from "../site-view";
import { Timeline, TimelineLegend } from "../timeline";
import { Badge, Button, Card, Divider, ErrorState, MockBadge, Rating, Skeleton, StickyBar } from "../ui";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const cm = (n: number | null) => (n == null ? "No limit" : `${(n / 100).toFixed(1)} m`);

function hoursSummary(h: WeeklyWindow[]) {
  const byDay = DAYS.map((_, d) => h.filter((w) => w.weekday === d).map((w) => (w.start === "00:00" && w.end === "24:00" ? "24 hours" : `${w.start}–${w.end}`)).join(", ") || "Closed");
  return DAYS.map((d, i) => ({ day: d, hours: byDay[i] }));
}

export function ParkingDetailsScreen({ id }: { id: string }) {
  const router = useRouter();
  const glass = useGlass();
  const sp = useSearchParams();
  const { session } = useSession();
  const trip = useMemo(() => tripFromParams(new URLSearchParams(sp.toString())), [sp]);
  const parking = useAsync(() => parkingService.get(id), [id]);
  const today = istParts(trip.start).date;
  const day = useAsync(() => availabilityService.day(id, today), [id, today]);
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (session) parkingService.savedIds().then((ids) => setSaved(ids.includes(id))).catch(() => {}); }, [session, id]);

  async function toggleSave() {
    if (!session) return router.push(`/login?next=${encodeURIComponent(`/parking/${id}?${sp}`)}`);
    setSaved(!saved);
    try { await parkingService.setSaved(id, !saved); toast.success(!saved ? "Saved" : "Removed from saved"); } catch (e) { setSaved(saved); toast.error(errorMessage(e)); }
  }
  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: parking.data?.title, url });
      else { await navigator.clipboard.writeText(url); toast.success("Link copied"); }
    } catch { /* dismissed */ }
  }

  if (parking.error) return <div className="mx-auto max-w-3xl p-4"><ErrorState message={parking.error} onRetry={() => parking.reload()} /></div>;
  const p = parking.data;
  const availabilityHref = `/parking/${id}/availability?${tripToParams(trip)}`;
  const bookHref = `/parking/${id}/book?${tripToParams(trip)}`;

  return (
    <div className="mx-auto max-w-5xl md:px-6 md:pt-6">
      <div className="relative">
        {p ? <Carousel p={p} /> : <Skeleton className="aspect-[4/3] w-full rounded-none md:aspect-[21/9] md:rounded-3xl" />}
        <div className="absolute inset-x-0 top-0 flex items-center justify-between p-3 md:p-4">
          <GlassButton size="md" material={glass.material} className={glass.tint} icon={<ArrowLeft />} aria-label="Back" onClick={() => (window.history.length > 1 ? router.back() : router.push("/explore"))} />
          <div className="flex gap-2">
            <GlassButton size="md" material={glass.material} className={glass.tint} icon={<Share2 />} aria-label="Share" onClick={share} />
            <GlassButton size="md" material={glass.material} className={glass.tint} icon={<Heart className={cn(saved && "fill-rose-500 text-rose-500")} />} aria-pressed={saved} aria-label={saved ? "Remove from saved" : "Save parking"} onClick={toggleSave} />
          </div>
        </div>
        {p && (
          <GlassCard material={glass.material} role="group" aria-label="Host" className={cn("absolute bottom-3 left-3 flex max-w-[calc(100%-1.5rem)] items-center gap-3 rounded-[22px] py-2.5 pl-2.5 pr-4 md:bottom-5 md:left-5", glass.tint)}>
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-base font-semibold text-primary-foreground">{p.owner.first_name[0]}</span>
            <span className="min-w-0">
              <span className="block font-semibold">Hosted by {p.owner.first_name}{p.owner.verified && <BadgeCheck className="ml-1 inline size-4 text-sky-600" aria-label="ID verified" />}</span>
              <span className="block text-sm opacity-75">
                Since {new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" }).format(new Date(p.owner.joined_at))}
                {p.owner.response_time_minutes != null && `, replies in about ${p.owner.response_time_minutes} min`}
                {p.owner.rating != null && <> <Star className="mb-0.5 ml-1 inline size-3 fill-amber-400 text-amber-400" /> {p.owner.rating.toFixed(1)}</>}
              </span>
            </span>
          </GlassCard>
        )}
      </div>
      {p && <PhotoCredits photos={p.photos} label="3D map views" className="px-4 pt-2 md:px-1" />}

      {!p ? (
        <div className="space-y-3 p-4"><Skeleton className="h-7 w-2/3" /><Skeleton className="h-4 w-1/3" /><Skeleton className="h-32 w-full" /></div>
      ) : (
        <div className="grid gap-8 px-4 pt-5 md:grid-cols-[minmax(0,1fr)_320px] md:px-0">
          <div className="min-w-0 space-y-6">
            <header className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {p.verified && <Badge tone="info"><BadgeCheck />Verified space</Badge>}
                {p.is_mock && <MockBadge>Demo listing</MockBadge>}
                {!p.instant_book && <Badge tone="warning">Owner approves requests</Badge>}
              </div>
              <h1 className="text-2xl font-semibold tracking-tight">{p.title}</h1>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                <span>{p.approx_area} (approximate)</span>
                <Rating value={p.rating} count={p.review_count} />
                {trip.dest && p.approx_location && <span className="inline-flex items-center gap-1"><Footprints className="size-3.5" />near {trip.dest.name}</span>}
              </p>
            </header>

            <p className="text-[15px] leading-relaxed">{p.description}</p>

            <section className="space-y-3" aria-labelledby="site-h">
              <h2 id="site-h" className="font-semibold">The site</h2>
              <SiteView p={p} />
              <div className="overflow-hidden rounded-xl border border-border">
                <table className="w-full text-sm">
                  <caption className="sr-only">Bays on this site</caption>
                  <thead className="bg-muted/70 text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">Bay</th><th className="px-3 py-2 font-medium">L × W</th><th className="px-3 py-2 font-medium">Height</th><th className="px-3 py-2 font-medium">Takes</th></tr></thead>
                  <tbody>
                    {p.site.spaces.map((b) => (
                      <tr key={b.id} className="border-t border-border">
                        <td className="px-3 py-2 font-medium">{b.label}{b.covered && <span className="block text-xs font-normal text-muted-foreground">Covered</span>}</td>
                        <td className="px-3 py-2">{cm(b.length_cm)} × {cm(b.width_cm)}</td>
                        <td className="px-3 py-2">{cm(b.height_cm)}</td>
                        <td className="px-3 py-2">{b.vehicle_types.map((t) => VEHICLE_LABEL[t]).join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><MapPin className="size-4 shrink-0" />Approx. {p.approx_location.lat.toFixed(4)}, {p.approx_location.lng.toFixed(4)} · {p.approx_area}</p>
            </section>

            <section className="space-y-3">
              <h2 className="font-semibold">Space and entrance</h2>
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                <Spec icon={<Ruler />} label="Space (L × W)" value={`${cm(p.dimensions.length_cm)} × ${cm(p.dimensions.width_cm)}`} />
                <Spec icon={<Ruler />} label="Height limit" value={cm(p.dimensions.height_cm)} />
                <Spec icon={<DoorOpen />} label="Entrance width" value={cm(p.entrance.width_cm)} />
                <Spec icon={<DoorOpen />} label="Entrance height" value={cm(p.entrance.height_cm)} />
                <Spec icon={<Clock />} label="Min / max stay" value={`${p.min_minutes / 60} h / ${p.max_minutes / 60} h`} />
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="font-semibold">Fits</h2>
              <div className="flex flex-wrap gap-2">{p.vehicle_types.map((t) => <Badge key={t} className="px-3 py-1 text-sm"><VehicleIcon type={t} className="size-4" />{VEHICLE_LABEL[t]}</Badge>)}</div>
            </section>

            <section className="space-y-3">
              <h2 className="font-semibold">Facilities</h2>
              <ul className="grid grid-cols-2 gap-2 text-sm">{p.facilities.map((f) => <li key={f} className="flex items-center gap-2"><ShieldCheck className="size-4 text-accent-text" />{FACILITY_LABEL[f]}</li>)}</ul>
            </section>

            <section className="space-y-3">
              <div className="flex items-center justify-between"><h2 className="font-semibold">Availability {fmtDay(trip.start)}</h2><Link href={availabilityHref} className="text-sm font-medium text-accent-text">Pick a time</Link></div>
              <Card className="space-y-3 p-4">
                {day.loading ? <Skeleton className="h-10" /> : day.error ? <p className="text-sm text-destructive">{day.error}</p> : day.data && <Timeline slots={day.data.slots} selection={null} compact />}
                <TimelineLegend />
                <details className="text-sm"><summary className="cursor-pointer font-medium">Weekly hours</summary>
                  <ul className="mt-2 grid grid-cols-2 gap-1 text-muted-foreground">{hoursSummary(p.hours).map((h) => <li key={h.day}><span className="inline-block w-10 font-medium text-foreground">{h.day}</span>{h.hours}</li>)}</ul>
                </details>
              </Card>
            </section>

            <section className="space-y-3">
              <h2 className="font-semibold">House rules</h2>
              <ul className="list-disc space-y-1 pl-5 text-sm">{p.house_rules.map((r) => <li key={r}>{r}</li>)}</ul>
            </section>

            <section className="space-y-2">
              <h2 className="font-semibold">Cancellation: {p.cancellation_policy.title}</h2>
              <p className="text-sm text-muted-foreground">{p.cancellation_policy.summary}</p>
            </section>

            <section className="space-y-3">
              <h2 className="font-semibold">Where it is</h2>
              <MapView center={p.approx_location} areaCircle={{ ...p.approx_location, radiusM: 180 }} zoom={15} className="h-56 rounded-2xl border border-border" />
              <p className="flex items-start gap-2 text-sm text-muted-foreground"><Lock className="mt-0.5 size-4 shrink-0" />The exact address, entrance photo and entry steps are shared once your booking is confirmed.</p>
            </section>

            <section className="space-y-3">
              <h2 className="flex items-center gap-2 font-semibold"><Star className="size-4 fill-amber-400 text-amber-400" />{p.rating ? `${p.rating.toFixed(1)} · ${p.review_count} review${p.review_count === 1 ? "" : "s"}` : "No reviews yet"}</h2>
              <ul className="space-y-4">
                {p.reviews.slice(0, 6).map((r) => (
                  <li key={r.id} className="space-y-1">
                    <p className="flex items-center gap-2 text-sm"><span className="font-medium">{r.author_name}</span><Rating value={r.parking_rating} className="text-xs" /><span className="text-xs text-muted-foreground">{fmtDay(r.created_at)}</span></p>
                    {r.comment && <p className="text-sm text-muted-foreground">{r.comment}</p>}
                  </li>
                ))}
              </ul>
              <Divider />
            </section>
          </div>

          {/* Desktop booking card */}
          <aside className="relative z-10 hidden md:-mt-40 md:block">
            <GlassCard material={glass.material} tint={0.6} role="group" aria-label="Price and booking" className={cn("sticky top-24 space-y-4 p-5", glass.tint)}>
              <p><span className="text-2xl font-semibold">{formatINR(p.hourly_paise)}</span><span className="opacity-70"> / hour</span></p>
              <p className="text-sm opacity-75">{fmtDay(trip.start)} · {fmtTime(trip.start)} – {fmtTime(trip.end)}</p>
              <Button asChild block size="lg"><Link href={bookHref}>Book parking</Link></Button>
              <p className="text-center text-xs opacity-70">You won't be charged yet</p>
            </GlassCard>
          </aside>
        </div>
      )}

      {p && (
        <StickyBar className="md:hidden">
          <div className="flex-1">
            <p><span className="text-lg font-semibold">{formatINR(p.hourly_paise)}</span><span className="text-sm text-muted-foreground"> / hour</span></p>
            <p className="text-xs text-muted-foreground">{p.cancellation_policy.title} cancellation</p>
          </div>
          <Button asChild size="lg"><Link href={bookHref}>Book Parking</Link></Button>
        </StickyBar>
      )}
    </div>
  );
}

function Spec({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl bg-muted/70 p-3 [&_svg]:size-4 [&_svg]:text-muted-foreground">
      {icon}
      <p className="mt-1.5 text-xs text-muted-foreground">{label}</p>
      <p className="font-medium">{value}</p>
    </div>
  );
}

function Carousel({ p }: { p: ParkingDetails }) {
  const ref = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  return (
    <div className="relative overflow-hidden md:rounded-3xl">
      <div ref={ref} onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))} className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto" aria-roledescription="carousel" aria-label="Photos">
        {p.photos.map((ph, n) => (
          <div key={ph.id} className="aspect-[4/3] w-full shrink-0 snap-center bg-muted md:aspect-[21/9]" aria-roledescription="slide" aria-label={`${n + 1} of ${p.photos.length}`}>
            <ParkingPhoto photo={ph} />
          </div>
        ))}
      </div>
      <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1.5">
        {p.photos.map((ph, n) => (
          <button key={ph.id} type="button" aria-label={`Photo ${n + 1}`} onClick={() => ref.current?.scrollTo({ left: n * ref.current.clientWidth, behavior: "smooth" })} className={cn("h-1.5 rounded-full bg-white/90 transition-all", n === i ? "w-5" : "w-1.5 opacity-60")} />
        ))}
      </div>
    </div>
  );
}
