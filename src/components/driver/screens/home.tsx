"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Bell, ChevronRight, Crosshair, History, LocateFixed, MapPin, Search, Timer } from "lucide-react";
import { DEFAULT_CENTER, isMockMode } from "@/driver/config";
import { useSession } from "@/driver/hooks/session";
import { useAsync } from "@/driver/hooks/use-async";
import { useCountdown } from "@/driver/hooks/use-countdown";
import { BOOKING_STATUS } from "@/driver/lib/labels";
import { defaultTrip, tripToParams, type Trip } from "@/driver/lib/trip";
import { fmtTime, relativeDay, istParts } from "@/driver/lib/time";
import { bookingService, notificationService, parkingService, placesService, recentSearches, vehicleService } from "@/driver/services";
import type { Booking, LatLng, Place } from "@/driver/types";
import { AppLogo } from "../brand";
import { MapView } from "../map-view";
import { ParkingTile } from "../parking-card";
import { DestinationSearch, TimeRangeButton, TimeRangeSheet, VehicleChips } from "../trip-controls";
import { Badge, Button, Chip, ErrorState, MockBadge, Section, Skeleton } from "../ui";

function useCurrentLocation() {
  const [loc, setLoc] = useState<LatLng & { label: string; precise: boolean }>({ lat: DEFAULT_CENTER.lat, lng: DEFAULT_CENTER.lng, label: DEFAULT_CENTER.name, precise: false });
  const [busy, setBusy] = useState(false);
  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) return;
    setBusy(true);
    navigator.geolocation.getCurrentPosition(async (p) => {
      const at = { lat: p.coords.latitude, lng: p.coords.longitude };
      const label = await placesService.reverse(at).catch(() => "Current location");
      setLoc({ ...at, label, precise: true });
      setBusy(false);
    }, () => setBusy(false), { enableHighAccuracy: false, timeout: 8000, maximumAge: 300_000 });
  }, []);
  useEffect(() => {
    // Only auto-locate when the browser already has permission; never prompt on load.
    navigator.permissions?.query({ name: "geolocation" as PermissionName }).then((s) => { if (s.state === "granted") locate(); }).catch(() => {});
  }, [locate]);
  return { loc, locate, busy };
}

export function HomeScreen() {
  const router = useRouter();
  const { session } = useSession();
  const { loc, locate, busy } = useCurrentLocation();
  const [trip, setTrip] = useState<Trip>(() => defaultTrip());
  const [timeOpen, setTimeOpen] = useState(false);
  const [recent, setRecent] = useState<Place[]>([]);
  const vehicles = useAsync(() => (session ? vehicleService.list() : Promise.resolve([])), [session?.user.id]);
  const recommended = useAsync(() => parkingService.recommended(loc), [loc.lat, loc.lng]);
  const nearby = useAsync(() => parkingService.nearby(loc, 8), [loc.lat, loc.lng]);
  const current = useAsync(() => (session ? bookingService.active() : Promise.resolve(null)), [session?.user.id]);
  const unread = useAsync(() => (session ? notificationService.unreadCount() : Promise.resolve(0)), [session?.user.id]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state from loaded data / props
  useEffect(() => { setRecent(recentSearches.list().map((r) => r.place)); }, []);
  useEffect(() => {
    const def = vehicles.data?.find((v) => v.is_default) ?? vehicles.data?.[0];
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state from loaded data / props
    if (def && !trip.vehicleId) setTrip((t) => ({ ...t, vehicleId: def.id, vehicleType: def.type }));
  }, [vehicles.data, trip.vehicleId]);

  const go = (dest: { name: string; lat: number; lng: number }) => router.push(`/explore?${tripToParams({ ...trip, dest })}`);
  const firstName = session?.user.full_name?.split(" ")[0];
  const pins = (nearby.data ?? []).map((p) => ({ id: p.id, lat: p.approx_location.lat, lng: p.approx_location.lng, label: `₹${p.hourly_paise / 100}` }));

  return (
    <div className="mx-auto max-w-6xl px-4 pt-3 md:px-6 md:pt-8">
      {/* Mobile top bar: logo, current location, profile */}
      <div className="flex items-center gap-3 md:hidden">
        <AppLogo />
        <div className="ml-auto flex items-center gap-1">
          {isMockMode && <MockBadge className="mr-1">Mock</MockBadge>}
          {session && (
            <Link href="/notifications" className="relative rounded-full p-2 hover:bg-muted" aria-label="Notifications">
              <Bell className="size-5" />
              {(unread.data ?? 0) > 0 && <span className="absolute right-1.5 top-1.5 size-2.5 rounded-full bg-destructive ring-2 ring-background" />}
            </Link>
          )}
          <Link href={session ? "/profile" : "/login"} className="flex size-9 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground" aria-label="Profile">
            {session?.user.full_name?.[0]?.toUpperCase() ?? "?"}
          </Link>
        </div>
      </div>

      <div className="mt-4 grid gap-8 md:mt-0 lg:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0 space-y-6">
          <div className="space-y-1">
            <button type="button" onClick={locate} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
              {busy ? <Crosshair className="size-4 animate-spin" /> : <LocateFixed className="size-4 text-accent-text" />}
              <span>{loc.precise ? loc.label : `${loc.label} · use my location`}</span>
            </button>
            <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{firstName ? `Hi ${firstName}, where to?` : "Find parking near where you're going"}</h1>
          </div>

          {/* Trip planner */}
          <div className="space-y-3">
            <DestinationSearch onSelect={(p) => go({ name: p.name, lat: p.location.lat, lng: p.location.lng })} />
            <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
              <TimeRangeButton start={trip.start} end={trip.end} onClick={() => setTimeOpen(true)} />
              <Button size="lg" className="h-auto min-h-12" onClick={() => go({ name: loc.precise ? loc.label : DEFAULT_CENTER.name, lat: loc.lat, lng: loc.lng })}>
                <Search />Parking near me
              </Button>
            </div>
            <VehicleChips vehicles={vehicles.data} value={trip.vehicleId} type={trip.vehicleType} onChange={({ id, type }) => setTrip((t) => ({ ...t, vehicleId: id, vehicleType: type }))} />
          </div>

          {current.data && <ActiveBookingCard booking={current.data} />}

          {recent.length > 0 && (
            <Section title="Recent searches" action={<button type="button" className="text-sm text-muted-foreground hover:text-foreground" onClick={() => { recentSearches.clear(); setRecent([]); }}>Clear</button>}>
              <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
                {recent.map((p) => <Chip key={p.id} onClick={() => go({ name: p.name, lat: p.location.lat, lng: p.location.lng })}><History />{p.name}</Chip>)}
              </div>
            </Section>
          )}

          <Section title="Recommended for you">
            <Carousel loading={recommended.loading} error={recommended.error} onRetry={() => recommended.reload()}>
              {recommended.data?.map((p) => <ParkingTile key={p.id} p={p} href={`/parking/${p.id}?${tripToParams(trip)}`} />)}
            </Carousel>
          </Section>

          <Section title={`Nearby ${loc.precise ? "you" : "JP Nagar"}`} action={<Link href={`/explore?${tripToParams({ ...trip, dest: { name: loc.label, lat: loc.lat, lng: loc.lng } })}`} className="inline-flex items-center text-sm font-medium text-accent-text">See all<ChevronRight className="size-4" /></Link>}>
            <Carousel loading={nearby.loading} error={nearby.error} onRetry={() => nearby.reload()}>
              {nearby.data?.map((p) => <ParkingTile key={p.id} p={p} href={`/parking/${p.id}?${tripToParams(trip)}`} />)}
            </Carousel>
          </Section>
        </div>

        {/* Interactive map preview */}
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className="overflow-hidden rounded-3xl border border-border shadow-card">
            <MapView center={{ ...loc, label: loc.label }} pins={pins} onPinClick={(id) => router.push(`/parking/${id}?${tripToParams(trip)}`)} className="h-64 md:h-80 lg:h-[560px]" zoom={14} compactLabel />
            <Link href={`/explore?${tripToParams({ ...trip, dest: { name: loc.label, lat: loc.lat, lng: loc.lng } }, { view: "map" })}`} className="flex items-center justify-between bg-card px-4 py-3 text-sm font-medium hover:bg-muted">
              <span className="inline-flex items-center gap-2"><MapPin className="size-4 text-accent-text" />Open full map</span><ChevronRight className="size-4" />
            </Link>
          </div>
        </div>
      </div>
      <TimeRangeSheet open={timeOpen} onOpenChange={setTimeOpen} start={trip.start} end={trip.end} onApply={(s, e) => setTrip((t) => ({ ...t, start: s, end: e }))} />
    </div>
  );
}

function Carousel({ loading, error, onRetry, children }: { loading: boolean; error: string | null; onRetry: () => void; children: React.ReactNode }) {
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  return (
    <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
      {loading ? Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-52 w-60 shrink-0 rounded-2xl" />) : children}
    </div>
  );
}

export function ActiveBookingCard({ booking }: { booking: Booking }) {
  const active = booking.status === "active";
  const cd = useCountdown(active ? booking.ends_at : booking.starts_at);
  const href = active ? `/bookings/${booking.id}/active` : `/bookings/${booking.id}`;
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
      <Link href={href} className="flex items-center gap-4 rounded-2xl bg-foreground p-4 text-background shadow-card">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"><Timer className="size-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-xs opacity-80"><Badge tone={active ? "info" : "success"} className="text-[11px]">{BOOKING_STATUS[booking.status].label}</Badge>{relativeDay(istParts(booking.starts_at).date)} · {fmtTime(booking.starts_at)}–{fmtTime(booking.ends_at)}</span>
          <span className="mt-1 block truncate font-semibold">{booking.parking.title}</span>
          {cd && <span className="block text-sm opacity-80">{active ? (cd.overdue ? `Overdue by ${cd.label.slice(1)}` : `${cd.label} remaining`) : cd.ms > 0 ? `Starts in ${cd.h}h ${cd.m}m` : "Check-in is open"}</span>}
        </span>
        <ChevronRight className="size-5 opacity-70" />
      </Link>
    </motion.div>
  );
}
