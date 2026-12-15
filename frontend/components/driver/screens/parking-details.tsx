"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BadgeCheck, Check, ChevronDown, CircleAlert, CircleCheck, Footprints, Heart, Lock, Navigation, Share2, Star, Store } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/driver/hooks/session";
import { useAsync } from "@/driver/hooks/use-async";
import { FACILITY_LABEL, VEHICLE_LABEL } from "@shared/driver/lib/labels";
import { formatINR, parkingFee } from "@/driver/lib/money";
import { firstBlocked, slotIndexAt, slotIndexEndingAt } from "@/driver/lib/slots";
import { fmtDay, fmtTime, formatMinutes, istParts } from "@shared/driver/lib/time";
import { tripFromParams, tripToParams } from "@/driver/lib/trip";
import { availabilityService, errorMessage, isHostedSpace, parkingService } from "@/driver/services";
import type { ParkingDetails, Slot, WeeklyWindow } from "@shared/driver/types";
import { googleMapsDirectionsUrl } from "@shared/lib/directions";
import { cn } from "@/lib/utils";
import { VehicleIcon } from "../parking-card";
import { ParkingPhoto, PhotoCredits } from "../parking-photo";
import { SiteView } from "../site-view";
import { Timeline, TimelineLegend } from "../timeline";
import { Badge, Button, ErrorState, MockBadge, Rating, Skeleton, StickyBar } from "../ui";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const cm = (n: number | null) => (n == null ? "No limit" : `${(n / 100).toFixed(1)} m`);

/** Whether the chosen window is free on this day's slots; null when the window isn't all on that day. */
function windowFree(slots: Slot[] | undefined, start: string, end: string) {
  if (!slots) return null;
  const a = slotIndexAt(slots, start), b = slotIndexEndingAt(slots, end);
  if (a === -1 || b === -1 || b < a) return null;
  return firstBlocked(slots, a, b) === -1;
}

function hoursSummary(h: WeeklyWindow[]) {
  const byDay = DAYS.map((_, d) => h.filter((w) => w.weekday === d).map((w) => (w.start === "00:00" && w.end === "24:00" ? "24 hours" : `${w.start}–${w.end}`)).join(", ") || "Closed");
  return DAYS.map((d, i) => ({ day: d, hours: byDay[i] }));
}

export function ParkingDetailsScreen({ id }: { id: string }) {
  const router = useRouter();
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
  const minutes = (Date.parse(trip.end) - Date.parse(trip.start)) / 60_000;
  const free = windowFree(day.data?.slots, trip.start, trip.end);
  // A taken window sends you to pick another time instead of into a booking that can't finish.
  const cta = free === false ? { href: availabilityHref, label: "Pick another time" } : { href: bookHref, label: "Book parking" };

  const round = "grid size-10 place-items-center rounded-full bg-card/95 text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.1),0_4px_14px_rgb(0_0_0/0.14)] transition-transform active:scale-95 [&_svg]:size-[18px]";
  return (
    <div className="mx-auto max-w-6xl md:px-6 md:pt-6">
      <div className="relative">
        {p ? <Carousel p={p} /> : <Skeleton className="aspect-[4/3] w-full rounded-none md:aspect-[3/1] md:rounded-[20px]" />}
        <div className="absolute inset-x-0 top-0 flex items-center justify-between p-3 md:p-4">
          <button type="button" className={round} aria-label="Back" onClick={() => (window.history.length > 1 ? router.back() : router.push("/explore"))}><ArrowLeft /></button>
          <div className="flex gap-2">
            <button type="button" className={round} aria-label="Share" onClick={share}><Share2 /></button>
            <button type="button" className={round} aria-pressed={saved} aria-label={saved ? "Remove from saved" : "Save parking"} onClick={toggleSave}><Heart className={cn(saved && "fill-[#ff2d55] text-[#ff2d55]")} /></button>
          </div>
        </div>
        {/* Map-style attribution in the picture's corner, as the licence asks. */}
        {p && <PhotoCredits photos={p.photos} label="Map" className="absolute bottom-3 right-3 hidden max-w-[45%] rounded-lg bg-card/85 px-2.5 py-1 text-[11px] leading-snug backdrop-blur md:block" />}
      </div>
      {p && <PhotoCredits photos={p.photos} label="Map" className="px-4 pt-2 md:hidden" />}

      {!p ? (
        <div className="space-y-3 p-4"><Skeleton className="h-8 w-2/3" /><Skeleton className="h-4 w-1/3" /><Skeleton className="h-32 w-full" /></div>
      ) : (
        <div className="grid gap-10 px-4 pt-6 md:grid-cols-[minmax(0,1fr)_340px] md:px-0 lg:gap-16">
          <div className="min-w-0 space-y-8 [&>section]:border-t [&>section]:border-border [&>section]:pt-8">
            <header className="space-y-3">
              <h1 className="text-[28px] font-bold leading-tight tracking-[-0.025em] md:text-[34px]">{p.title}</h1>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-muted-foreground">
                <span>{p.approx_area}</span>
                <Rating value={p.rating} count={p.review_count} className="text-[15px]" />
                {trip.dest && <span className="inline-flex items-center gap-1"><Footprints className="size-4" aria-hidden />near {trip.dest.name}</span>}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {p.verified && <Badge tone="success"><BadgeCheck />Verified space</Badge>}
                {!p.instant_book && <Badge tone="warning">Host workspaceroves requests</Badge>}
                {p.is_mock && <MockBadge>Demo listing</MockBadge>}
                {isHostedSpace(p.id) && <Badge><Store />Listed by a host</Badge>}
              </div>
            </header>

            <section aria-label="Host" className="flex items-center gap-3">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-field text-[17px] font-semibold">{p.owner.first_name[0]}</span>
              <span className="min-w-0">
                <span className="block text-[17px] font-semibold">Hosted by {p.owner.first_name}{p.owner.verified && <BadgeCheck className="ml-1 inline size-4 align-[-2px] text-accent-text" aria-label="ID verified" />}</span>
                <span className="block text-[15px] text-muted-foreground">
                  Since {new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" }).format(new Date(p.owner.joined_at))}
                  {p.owner.response_time_minutes != null && `, replies in about ${p.owner.response_time_minutes} min`}
                </span>
              </span>
            </section>

            <section><p className="text-[17px] leading-relaxed">{p.description}</p></section>

            <section className="space-y-4" aria-labelledby="site-h">
              <h2 id="site-h" className="text-[22px] font-semibold tracking-[-0.015em]">The site</h2>
              <SiteView p={p} />
              {p.site.spaces.length > 1 && <div className="overflow-hidden rounded-2xl bg-field">
                <table className="w-full text-[15px]">
                  <caption className="sr-only">Bays on this site</caption>
                  <thead className="text-left text-[13px] text-muted-foreground"><tr><th className="px-4 pb-1 pt-3 font-medium">Bay</th><th className="px-4 pb-1 pt-3 font-medium">L × W</th><th className="px-4 pb-1 pt-3 font-medium">Height</th><th className="px-4 pb-1 pt-3 font-medium">Takes</th></tr></thead>
                  <tbody>
                    {p.site.spaces.map((b) => (
                      <tr key={b.id} className="border-t border-border first:border-t-0">
                        <td className="px-4 py-2.5 font-medium">{b.label}{b.covered && <span className="block text-[13px] font-normal text-muted-foreground">Covered</span>}</td>
                        <td className="px-4 py-2.5 tabular-nums">{cm(b.length_cm)} × {cm(b.width_cm)}</td>
                        <td className="px-4 py-2.5 tabular-nums">{cm(b.height_cm)}</td>
                        <td className="px-4 py-2.5">{b.vehicle_types.map((t) => VEHICLE_LABEL[t]).join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>}
            </section>

            <section className="space-y-4">
              <h2 className="text-[22px] font-semibold tracking-[-0.015em]">Space and entrance</h2>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-[15px] sm:grid-cols-3">
                <Spec label="Space (L × W)" value={`${cm(p.dimensions.length_cm)} × ${cm(p.dimensions.width_cm)}`} />
                <Spec label="Height limit" value={cm(p.dimensions.height_cm)} />
                <Spec label="Entrance width" value={cm(p.entrance.width_cm)} />
                <Spec label="Entrance height" value={cm(p.entrance.height_cm)} />
                <Spec label="Min / max stay" value={`${p.min_minutes / 60} h / ${p.max_minutes / 60} h`} />
              </dl>
              <div className="flex flex-wrap gap-2 pt-1">{p.vehicle_types.map((t) => <Badge key={t} className="px-3 py-1 text-[13px]"><VehicleIcon type={t} className="size-4" />{VEHICLE_LABEL[t]}</Badge>)}</div>
            </section>

            <section className="space-y-4">
              <h2 className="text-[22px] font-semibold tracking-[-0.015em]">Facilities</h2>
              <ul className="grid grid-cols-2 gap-x-6 gap-y-2.5 text-[15px]">{p.facilities.map((f) => <li key={f} className="flex items-center gap-2.5"><Check className="size-4 text-accent-text" strokeWidth={2.5} aria-hidden />{FACILITY_LABEL[f]}</li>)}</ul>
            </section>

            <section className="space-y-4">
              <div className="flex items-center justify-between"><h2 className="text-[22px] font-semibold tracking-[-0.015em]">Availability {fmtDay(trip.start)}</h2><Link href={availabilityHref} className="text-[15px] font-medium text-accent-text hover:underline">Pick a time</Link></div>
              <div className="space-y-3">
                {day.loading ? <Skeleton className="h-10" /> : day.error ? <p className="text-sm text-destructive">{day.error}</p> : day.data && <Timeline slots={day.data.slots} selection={null} compact />}
                <TimelineLegend slots={day.data?.slots} />
                <details className="group text-[15px]"><summary className="inline-flex cursor-pointer list-none items-center gap-1 font-medium [&::-webkit-details-marker]:hidden">Weekly hours<ChevronDown className="size-4 text-muted-foreground transition-transform duration-200 group-open:rotate-180" aria-hidden /></summary>
                  <ul className="mt-2 grid grid-cols-2 gap-1 text-muted-foreground">{hoursSummary(p.hours).map((h) => <li key={h.day}><span className="inline-block w-10 font-medium text-foreground">{h.day}</span>{h.hours}</li>)}</ul>
                </details>
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="text-[22px] font-semibold tracking-[-0.015em]">House rules</h2>
              <ul className="list-disc space-y-1.5 pl-5 text-[15px]">{p.house_rules.map((r) => <li key={r}>{r}</li>)}</ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-[22px] font-semibold tracking-[-0.015em]">Cancellation</h2>
              <p className="text-[15px] text-muted-foreground"><span className="font-medium text-foreground">{p.cancellation_policy.title}.</span> {p.cancellation_policy.summary}</p>
            </section>

            <section className="space-y-4">
              <h2 className="text-[22px] font-semibold tracking-[-0.015em]">Where it is</h2>
              <p className="text-[17px]">{p.approx_area}{trip.dest ? <span className="text-muted-foreground">, near {trip.dest.name}</span> : null}</p>
              {/* Google Maps by URL: no key needed. Before booking it can only point at the area (about 150 m). */}
              <Button asChild variant="outline">
                <a href={googleMapsDirectionsUrl(p.approx_location)} target="_blank" rel="noreferrer"><Navigation />Directions to the area<span className="sr-only"> in Google Maps (opens in a new tab)</span></a>
              </Button>
              <p className="flex items-start gap-2 text-[15px] text-muted-foreground"><Lock className="mt-0.5 size-4 shrink-0" aria-hidden />The exact address, entrance photo and entry steps are shared once your booking is confirmed, with directions to the exact spot.</p>
            </section>

            <section className="space-y-4">
              <h2 className="flex items-center gap-2 text-[22px] font-semibold tracking-[-0.015em]"><Star className="size-5 fill-amber-400 text-amber-400" aria-hidden />{p.rating ? `${p.rating.toFixed(1)} · ${p.review_count} review${p.review_count === 1 ? "" : "s"}` : "No reviews yet"}</h2>
              <ul className="grid gap-6 sm:grid-cols-2">
                {p.reviews.slice(0, 6).map((r) => (
                  <li key={r.id} className="space-y-1">
                    <p className="flex items-center gap-2 text-[15px]"><span className="font-semibold">{r.author_name}</span><Rating value={r.parking_rating} className="text-[13px]" /><span className="text-[13px] text-muted-foreground">{fmtDay(r.created_at)}</span></p>
                    {r.comment && <p className="text-[15px] text-muted-foreground">{r.comment}</p>}
                  </li>
                ))}
              </ul>
            </section>
          </div>

          {/* Desktop booking card */}
          <aside className="hidden md:block">
            <div role="group" aria-label="Price and booking" className="sticky top-24 space-y-4 rounded-[20px] border border-border bg-card p-6 shadow-[0_8px_30px_rgb(0_0_0/0.06)]">
              <p><span className="text-[28px] font-bold tracking-[-0.02em]">{formatINR(p.hourly_paise)}</span><span className="text-[17px] text-muted-foreground">/hr</span></p>
              <Link href={availabilityHref} className="block rounded-xl bg-field px-4 py-3 text-[15px] transition-colors hover:bg-[color-mix(in_oklab,var(--field),var(--foreground)_6%)]">
                <span className="flex items-baseline justify-between text-[13px] text-muted-foreground"><span>When</span><span className="font-medium text-accent-text">Change</span></span>
                {fmtDay(trip.start)}, {fmtTime(trip.start)} – {fmtTime(trip.end)}
              </Link>
              <dl className="space-y-1.5 text-[15px]">
                <div className="flex justify-between"><dt className="text-muted-foreground">{formatINR(p.hourly_paise)} × {formatMinutes(minutes)}</dt><dd className="tabular-nums">{formatINR(parkingFee(p.hourly_paise, minutes))}</dd></div>
                <div className="flex justify-between"><dt className="text-muted-foreground">Cancellation</dt><dd>{p.cancellation_policy.title}</dd></div>
              </dl>
              {free != null && (
                <p className={cn("flex items-center gap-2 text-[15px] font-medium", free ? "text-accent-text" : "text-destructive")} role="status">
                  {free ? <CircleCheck className="size-[18px]" aria-hidden /> : <CircleAlert className="size-[18px]" aria-hidden />}
                  {free ? "Free for your time" : "Booked for your time"}
                </p>
              )}
              <Button asChild block size="lg"><Link href={cta.href}>{cta.label}</Link></Button>
              <p className="text-center text-[13px] text-muted-foreground">Nothing to pay now. You pay the owner this amount in cash when you arrive, with no fees on top.</p>
            </div>
          </aside>
        </div>
      )}

      {p && (
        <StickyBar className="md:hidden">
          <div className="flex-1">
            <p><span className="text-[20px] font-bold">{formatINR(p.hourly_paise)}</span><span className="text-[15px] text-muted-foreground">/hr</span></p>
            <p className="text-[13px] text-muted-foreground">{p.cancellation_policy.title} cancellation</p>
          </div>
          <Button asChild size="lg"><Link href={cta.href}>{cta.label}</Link></Button>
        </StickyBar>
      )}
    </div>
  );
}

function Spec({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function Carousel({ p }: { p: ParkingDetails }) {
  const ref = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  return (
    <div className="relative overflow-hidden md:rounded-[20px]">
      <div ref={ref} onScroll={(e) => setI(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))} className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto" aria-roledescription="carousel" aria-label="Photos">
        {p.photos.map((ph, n) => (
          <div key={ph.id} className="aspect-[4/3] w-full shrink-0 snap-center bg-muted md:aspect-[3/1]" aria-roledescription="slide" aria-label={`${n + 1} of ${p.photos.length}`}>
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
