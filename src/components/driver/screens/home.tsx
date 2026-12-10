"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ChevronRight, Crosshair, History, LocateFixed, Search, Timer } from "lucide-react";
import { DEFAULT_CENTER, isMockMode } from "@/driver/config";
import { useSession } from "@/driver/hooks/session";
import { useAsync } from "@/driver/hooks/use-async";
import { useCountdown } from "@/driver/hooks/use-countdown";
import { BOOKING_STATUS } from "@/driver/lib/labels";
import { defaultTrip, tripToParams, type Trip } from "@/driver/lib/trip";
import { fmtTime, relativeDay, istParts } from "@/driver/lib/time";
import { bookingService, parkingService, placesService, recentSearches, vehicleService } from "@/driver/services";
import type { Booking, LatLng, Place } from "@/driver/types";
import { MapScreen, PlaceSearch, TripButtons, useDesktop } from "../map-screen";
import { ParkingRow, ParkingRowSkeleton } from "../parking-card";
import { TimeRangeSheet } from "../trip-controls";
import { Badge, Button, ErrorState, MockBadge, Section } from "../ui";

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
  const [hover, setHover] = useState<string | null>(null);
  const desktop = useDesktop();
  const vehicles = useAsync(() => (session ? vehicleService.list() : Promise.resolve([])), [session?.user.id]);
  const recommended = useAsync(() => parkingService.recommended(loc), [loc.lat, loc.lng]);
  const nearby = useAsync(() => parkingService.nearby(loc, 8), [loc.lat, loc.lng]);
  const current = useAsync(() => (session ? bookingService.active() : Promise.resolve(null)), [session?.user.id]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state from loaded data / props
  useEffect(() => { setRecent(recentSearches.list().map((r) => r.place)); }, []);
  useEffect(() => {
    const def = vehicles.data?.find((v) => v.is_default) ?? vehicles.data?.[0];
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state from loaded data / props
    if (def && !trip.vehicleId) setTrip((t) => ({ ...t, vehicleId: def.id, vehicleType: def.type }));
  }, [vehicles.data, trip.vehicleId]);

  const go = (dest: { name: string; lat: number; lng: number }) => router.push(`/explore?${tripToParams({ ...trip, dest })}`);
  const firstName = session?.user.full_name?.split(" ")[0];
  const pins = (nearby.data ?? []).map((p) => ({ id: p.id, lat: p.approx_location.lat, lng: p.approx_location.lng, label: `₹${p.hourly_paise / 100}`, status: p.availability === "unavailable" ? ("booked" as const) : ("free" as const) }));
  const here = { name: loc.precise ? loc.label : DEFAULT_CENTER.name, lat: loc.lat, lng: loc.lng };
  const detail = (id: string) => `/parking/${id}?${tripToParams(trip)}`;

  return (
    <>
      <MapScreen
        map={{ center: { ...loc, label: loc.label }, pins, activeId: hover, onPinClick: (id) => router.push(detail(id)), zoom: 14 }}
        onLocate={locate}
        search={<PlaceSearch onSelect={(p) => go({ name: p.name, lat: p.location.lat, lng: p.location.lng })} />}
        trip={<TripButtons start={trip.start} end={trip.end} onTime={() => setTimeOpen(true)} vehicles={vehicles.data} vehicleId={trip.vehicleId} vehicleType={trip.vehicleType} onVehicle={({ id, type }) => setTrip((t) => ({ ...t, vehicleId: id, vehicleType: type }))} size={desktop ? "lg" : "md"} />}
        header={
          <div className="space-y-1 px-5 pb-4 pt-2 lg:pt-5">
            <div className="flex items-center gap-2">
              <button type="button" onClick={locate} className="inline-flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
                {busy ? <Crosshair className="size-4 shrink-0 animate-spin" /> : <LocateFixed className="size-4 shrink-0 text-accent-text" />}
                <span className="truncate">{loc.precise ? loc.label : `${loc.label} · use my location`}</span>
              </button>
              {isMockMode && <MockBadge className="ml-auto lg:hidden">Mock</MockBadge>}
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">{firstName ? `Hi ${firstName}, where to?` : "Where to?"}</h1>
            <p className="text-sm text-muted-foreground">Book a private driveway or basement bay near where you're going, by the hour.</p>
          </div>
        }
      >
        <div className="space-y-6 px-5 pb-6 pt-4">
          <Button block size="lg" onClick={() => go(here)}><Search />Parking near me</Button>

          {current.data && <ActiveBookingCard booking={current.data} />}

          {recent.length > 0 && (
            <Section title="Recent searches" action={<button type="button" className="text-sm text-muted-foreground hover:text-foreground" onClick={() => { recentSearches.clear(); setRecent([]); }}>Clear</button>}>
              <ul className="-mx-2.5">
                {recent.slice(0, 4).map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => go({ name: p.name, lat: p.location.lat, lng: p.location.lng })} className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-muted">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><History className="size-4" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{p.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{p.secondary ?? "Bengaluru"}</span>
                      </span>
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="Recommended for you">
            <Rows loading={recommended.loading} error={recommended.error} onRetry={() => recommended.reload()}>
              {recommended.data?.slice(0, 3).map((p) => <ParkingRow key={p.id} p={p} href={detail(p.id)} active={hover === p.id} onHover={setHover} />)}
            </Rows>
          </Section>

          <Section title={`Nearby ${loc.precise ? "you" : "JP Nagar"}`} action={<Link href={`/explore?${tripToParams({ ...trip, dest: here })}`} className="inline-flex items-center text-sm font-medium text-accent-text">See all<ChevronRight className="size-4" /></Link>}>
            <Rows loading={nearby.loading} error={nearby.error} onRetry={() => nearby.reload()}>
              {nearby.data?.map((p) => <ParkingRow key={p.id} p={p} href={detail(p.id)} active={hover === p.id} onHover={setHover} />)}
            </Rows>
          </Section>
        </div>
      </MapScreen>
      <TimeRangeSheet open={timeOpen} onOpenChange={setTimeOpen} start={trip.start} end={trip.end} onApply={(s, e) => setTrip((t) => ({ ...t, start: s, end: e }))} />
    </>
  );
}

function Rows({ loading, error, onRetry, children }: { loading: boolean; error: string | null; onRetry: () => void; children: React.ReactNode }) {
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  return <div className="-mx-2.5 space-y-0.5">{loading ? Array.from({ length: 2 }, (_, i) => <ParkingRowSkeleton key={i} />) : children}</div>;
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
