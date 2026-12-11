"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ChevronRight, Crosshair, LocateFixed, Timer } from "lucide-react";
import { DEFAULT_CENTER } from "@shared/driver/config";
import { useSession } from "@/driver/hooks/session";
import { useAsync } from "@/driver/hooks/use-async";
import { useCountdown } from "@/driver/hooks/use-countdown";
import { BOOKING_STATUS } from "@shared/driver/lib/labels";
import { defaultTrip, tripToParams, type Trip } from "@/driver/lib/trip";
import { fmtTime, relativeDay, istParts } from "@shared/driver/lib/time";
import { bookingService, parkingService, placesService, vehicleService } from "@/driver/services";
import type { Booking, LatLng } from "@shared/driver/types";
import { MapScreen, PlaceSearch, TripButtons, useDesktop } from "../map-screen";
import { ParkingRow, ParkingRowSkeleton } from "../parking-card";
import { TimeRangeSheet } from "../trip-controls";
import { cn } from "@/lib/utils";
import { Button, ErrorState, Section } from "../ui";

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
  const [hover, setHover] = useState<string | null>(null);
  const desktop = useDesktop();
  const vehicles = useAsync(() => (session ? vehicleService.list() : Promise.resolve([])), [session?.user.id]);
  const nearby = useAsync(() => parkingService.nearby(loc, 8), [loc.lat, loc.lng]);
  const current = useAsync(() => (session ? bookingService.active() : Promise.resolve(null)), [session?.user.id]);

  useEffect(() => {
    const def = vehicles.data?.find((v) => v.is_default) ?? vehicles.data?.[0];
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state from loaded data / props
    if (def && !trip.vehicleId) setTrip((t) => ({ ...t, vehicleId: def.id, vehicleType: def.type }));
  }, [vehicles.data, trip.vehicleId]);

  const go = (dest: { name: string; lat: number; lng: number }) => router.push(`/explore?${tripToParams({ ...trip, dest })}`);
  const pins = (nearby.data ?? []).map((p) => ({ id: p.id, lat: p.approx_location.lat, lng: p.approx_location.lng, label: `₹${p.hourly_paise / 100}`, status: p.availability === "unavailable" ? ("booked" as const) : ("free" as const) }));
  const here = { name: loc.precise ? loc.label : DEFAULT_CENTER.name, lat: loc.lat, lng: loc.lng };
  const detail = (id: string) => `/parking/${id}?${tripToParams(trip)}`;

  const heading = (
    <div>
      <h1 className="text-[28px] font-bold leading-tight tracking-[-0.02em]">Where to?</h1>
      <button type="button" onClick={locate} className="mt-1 inline-flex max-w-full items-center gap-1.5 text-[15px] font-medium text-accent-text transition-opacity hover:opacity-80">
        {busy ? <Crosshair className="size-4 shrink-0 animate-spin" aria-hidden /> : <LocateFixed className="size-4 shrink-0" aria-hidden />}
        <span className="truncate">{loc.precise ? loc.label : "Use my location"}</span>
      </button>
    </div>
  );
  // Says where it searches: the field above is for somewhere else.
  const nearMe = <Button block size="lg" onClick={() => go(here)}>{loc.precise ? "Find parking near me" : `Find parking near ${DEFAULT_CENTER.name.split(",")[0]}`}</Button>;

  return (
    <>
      <MapScreen
        map={{ center: { ...loc, label: loc.label }, pins, activeId: hover, onPinClick: (id) => router.push(detail(id)), zoom: 14 }}
        onLocate={locate}
        formTitle={heading}
        search={<PlaceSearch placeholder="Metro, office, hospital, mall" onSelect={(p) => go({ name: p.name, lat: p.location.lat, lng: p.location.lng })} />}
        trip={<TripButtons start={trip.start} end={trip.end} onTime={() => setTimeOpen(true)} vehicles={vehicles.data} vehicleId={trip.vehicleId} vehicleType={trip.vehicleType} onVehicle={({ id, type }) => setTrip((t) => ({ ...t, vehicleId: id, vehicleType: type }))} />}
        action={nearMe}
        title={desktop ? undefined : heading}
      >
        <div className={cn("space-y-8 pb-6", desktop ? "pt-1" : "px-5 pt-2")}>
          {!desktop && nearMe}
          {current.data && <ActiveBookingCard booking={current.data} />}
          <Section
            title={loc.precise ? "Near you" : `Near ${DEFAULT_CENTER.name}`}
            action={<Link href={`/explore?${tripToParams({ ...trip, dest: here })}`} className="text-[15px] font-medium text-accent-text hover:underline">See all</Link>}
          >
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
  return <div className="-mx-3">{loading ? Array.from({ length: 3 }, (_, i) => <ParkingRowSkeleton key={i} />) : children}</div>;
}

export function ActiveBookingCard({ booking }: { booking: Booking }) {
  const active = booking.status === "active";
  const cd = useCountdown(active ? booking.ends_at : booking.starts_at);
  const href = active ? `/bookings/${booking.id}/active` : `/bookings/${booking.id}`;
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", damping: 30, stiffness: 300 }}>
      <Link href={href} className="flex items-center gap-4 rounded-2xl bg-foreground p-4 text-background transition-opacity hover:opacity-90">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground"><Timer className="size-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] opacity-70">{BOOKING_STATUS[booking.status].label} · {relativeDay(istParts(booking.starts_at).date)}, {fmtTime(booking.starts_at)}–{fmtTime(booking.ends_at)}</span>
          <span className="mt-0.5 block truncate text-[15px] font-semibold">{booking.parking.title}</span>
          {cd && <span className="block text-[13px] opacity-70">{active ? (cd.overdue ? `Overdue by ${cd.label.slice(1)}` : `${cd.label} left`) : cd.ms > 0 ? `Starts in ${cd.h}h ${cd.m}m` : "Check-in is open"}</span>}
        </span>
        <ChevronRight className="size-5 opacity-60" />
      </Link>
    </motion.div>
  );
}
