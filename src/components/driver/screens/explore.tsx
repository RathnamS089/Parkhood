"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BadgeCheck, Footprints, IndianRupee, Map as MapIcon, ShieldCheck, SlidersHorizontal, Umbrella, Zap } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/driver/hooks/session";
import { useAsync } from "@/driver/hooks/use-async";
import { VEHICLE_LABEL } from "@/driver/lib/labels";
import { formatINR } from "@/driver/lib/money";
import { SORT_LABELS, activeFilterCount } from "@/driver/lib/search";
import { fallbackDest, tripFromParams, tripToParams, type Trip } from "@/driver/lib/trip";
import { isMockMode } from "@/driver/config";
import { parkingService, placesService, errorMessage, vehicleService } from "@/driver/services";
import type { SearchFilters, SortKey, VehicleType } from "@/driver/types";
import { VEHICLE_TYPES } from "@/driver/types";
import { FilterButton, MapScreen, PlaceSearch, TripButtons, useDesktop } from "../map-screen";
import { ParkingRow, ParkingRowSkeleton } from "../parking-card";
import { TimeRangeSheet } from "../trip-controls";
import { Button, Chip, EmptyState, ErrorState, MockBadge, Select, Sheet } from "../ui";

const PRICE_STEPS = [3000, 5000, 8000];
const DISTANCE_STEPS = [500, 1000, 2000];

function filtersFromParams(sp: URLSearchParams): SearchFilters {
  const n = (k: string) => (sp.get(k) ? Number(sp.get(k)) : undefined);
  const b = (k: string) => (sp.get(k) === "1" ? true : undefined);
  const vt = sp.get("ftype");
  return {
    max_hourly_paise: n("fprice"), max_distance_m: n("fdist"), covered: b("fcovered"), cctv: b("fcctv"),
    available_now: b("fnow"), verified: b("fverified"),
    vehicle_type: vt && (VEHICLE_TYPES as readonly string[]).includes(vt) ? (vt as VehicleType) : undefined,
  };
}
function filtersToParams(f: SearchFilters) {
  const o: Record<string, string> = {};
  if (f.max_hourly_paise) o.fprice = String(f.max_hourly_paise);
  if (f.max_distance_m) o.fdist = String(f.max_distance_m);
  if (f.covered) o.fcovered = "1";
  if (f.cctv) o.fcctv = "1";
  if (f.available_now) o.fnow = "1";
  if (f.verified) o.fverified = "1";
  if (f.vehicle_type) o.ftype = f.vehicle_type;
  return o;
}

export function ExploreScreen() {
  const router = useRouter();
  const sp = useSearchParams();
  const { session } = useSession();
  const trip = useMemo(() => tripFromParams(new URLSearchParams(sp.toString())), [sp]);
  const filters = useMemo(() => filtersFromParams(new URLSearchParams(sp.toString())), [sp]);
  const sort = (sp.get("sort") as SortKey) || "recommended";
  const view = sp.get("view") === "map" ? "map" : "list";
  const q = sp.get("q");
  const [timeOpen, setTimeOpen] = useState(false);
  const [sheet, setSheet] = useState<null | "price" | "distance" | "vehicle" | "all">(null);
  const [hover, setHover] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const desktop = useDesktop();
  const vehicles = useAsync(() => (session ? vehicleService.list() : Promise.resolve([])), [session?.user.id]);

  // Landing page sends ?q=…: resolve it to a place once.
  useEffect(() => {
    if (trip.dest || !q) return;
    placesService.autocomplete(q).then(async ([first]) => {
      const p = first ? await placesService.resolve(first) : null;
      const dest = p ? { name: p.name, lat: p.location.lat, lng: p.location.lng } : fallbackDest;
      if (!p) toast.info(`Couldn't find “${q}”. Showing ${fallbackDest.name}.`);
      router.replace(`/explore?${tripToParams({ ...trip, dest })}`);
    }).catch(() => router.replace(`/explore?${tripToParams({ ...trip, dest: fallbackDest })}`));
  }, [q, trip, router]);

  const dest = trip.dest ?? (q ? null : fallbackDest);
  const vehicleType = filters.vehicle_type ?? trip.vehicleType ?? undefined;
  const results = useAsync(
    () => (dest ? parkingService.search({ destination: { name: dest.name, location: { lat: dest.lat, lng: dest.lng } }, starts_at: trip.start, ends_at: trip.end, vehicle_type: vehicleType }, filters, sort) : new Promise<never>(() => {})),
    [dest?.lat, dest?.lng, trip.start, trip.end, vehicleType, JSON.stringify(filters), sort],
  );
  useEffect(() => { if (session) parkingService.savedIds().then(setSavedIds).catch(() => {}); }, [session]);

  function update(next: Partial<Trip>, f: SearchFilters = filters, extra: Record<string, string> = {}) {
    const keep: Record<string, string> = { ...filtersToParams(f), ...(sort !== "recommended" ? { sort } : {}), ...(view === "map" ? { view } : {}), ...extra };
    router.replace(`/explore?${tripToParams({ ...trip, dest: dest ?? fallbackDest, ...next }, keep)}`, { scroll: false });
  }
  const setFilters = (f: SearchFilters) => update({}, f);
  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(sp.toString());
    if (v) p.set(k, v); else p.delete(k);
    router.replace(`/explore?${p}`, { scroll: false });
  };

  async function toggleSave(id: string) {
    if (!session) { router.push(`/login?next=${encodeURIComponent(`/explore?${sp}`)}`); return; }
    const on = !savedIds.includes(id);
    setSavedIds((s) => (on ? [...s, id] : s.filter((x) => x !== id)));
    try {
      await parkingService.setSaved(id, on);
      toast.success(on ? "Saved" : "Removed from saved");
    } catch (e) {
      setSavedIds((s) => (on ? s.filter((x) => x !== id) : [...s, id]));
      toast.error(errorMessage(e));
    }
  }

  const items = results.data?.items ?? [];
  const pins = items.map((p) => ({ id: p.id, lat: p.approx_location.lat, lng: p.approx_location.lng, label: formatINR(p.hourly_paise), status: p.availability === "unavailable" ? ("booked" as const) : ("free" as const) }));
  const detailHref = (id: string) => `/parking/${id}?${tripToParams({ ...trip, dest: dest ?? fallbackDest })}`;
  const nFilters = activeFilterCount(filters);

  const distLabel = (m: number) => (m >= 1000 ? `${m / 1000} km` : `${m} m`);
  const free = items.filter((x) => x.availability !== "unavailable").length;

  return (
    <>
      <MapScreen
        map={{ center: dest ? { lat: dest.lat, lng: dest.lng, label: dest.name } : { lat: fallbackDest.lat, lng: fallbackDest.lng }, pins, activeId: hover, onPinClick: (id) => router.push(detailHref(id)), radiusM: filters.max_distance_m ?? 1500 }}
        initialSheet={view === "map" ? "peek" : "half"}
        search={<PlaceSearch placeholder={dest ? "Search another place" : "Where are you going?"} onSelect={(p) => update({ dest: { name: p.name, lat: p.location.lat, lng: p.location.lng } })} />}
        trip={<TripButtons start={trip.start} end={trip.end} onTime={() => setTimeOpen(true)} vehicles={vehicles.data} vehicleId={trip.vehicleId} vehicleType={trip.vehicleType} onVehicle={({ id, type }) => update({ vehicleId: id, vehicleType: type })} size={desktop ? "lg" : "md"} />}
        filters={
          <>
            <FilterButton on={nFilters > 0} icon={<SlidersHorizontal />} onClick={() => setSheet("all")}>Filters{nFilters ? ` · ${nFilters}` : ""}</FilterButton>
            <FilterButton on={!!filters.max_hourly_paise} icon={<IndianRupee />} onClick={() => setSheet("price")}>{filters.max_hourly_paise ? `Up to ${formatINR(filters.max_hourly_paise)}/hr` : "Price"}</FilterButton>
            <FilterButton on={!!filters.max_distance_m} icon={<Footprints />} onClick={() => setSheet("distance")}>{filters.max_distance_m ? `Within ${distLabel(filters.max_distance_m)}` : "Distance"}</FilterButton>
            <FilterButton on={!!filters.covered} icon={<Umbrella />} onClick={() => setFilters({ ...filters, covered: filters.covered ? undefined : true })}>Covered</FilterButton>
            <FilterButton on={!!filters.cctv} icon={<ShieldCheck />} onClick={() => setFilters({ ...filters, cctv: filters.cctv ? undefined : true })}>CCTV</FilterButton>
            <FilterButton on={!!filters.available_now} icon={<Zap />} onClick={() => setFilters({ ...filters, available_now: filters.available_now ? undefined : true })}>Available now</FilterButton>
            <FilterButton on={!!filters.verified} icon={<BadgeCheck />} onClick={() => setFilters({ ...filters, verified: filters.verified ? undefined : true })}>Verified</FilterButton>
          </>
        }
        header={
          <div className="px-5 pb-3 pt-2 lg:pt-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Parking near</p>
            <div className="flex items-center gap-2">
              <h1 className="min-w-0 flex-1 truncate text-xl font-semibold tracking-tight">
                {results.loading ? "Searching…" : <><span className="sr-only">{items.length} space{items.length === 1 ? "" : "s"} near </span>{dest?.name ?? "…"}</>}
              </h1>
              {isMockMode && <MockBadge className="lg:hidden">Mock</MockBadge>}
            </div>
            <div className="mt-2 flex items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                {results.loading ? "Looking for free spaces…" : <><span className="font-medium text-foreground">{items.length} space{items.length === 1 ? "" : "s"}</span>{items.length > 0 && <> · {free} free<span className="hidden lg:inline"> for your time</span></>}</>}
              </p>
              <Select aria-label="Sort" value={sort} onChange={(e) => setParam("sort", e.target.value === "recommended" ? null : e.target.value)} className="h-9 w-auto max-w-[11rem] shrink-0 rounded-full py-0 pl-3 pr-8 text-sm">
                {Object.entries(SORT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </div>
          </div>
        }
      >
        <div className="p-2.5">
          {results.error ? (
            <ErrorState message={results.error} onRetry={() => results.reload()} />
          ) : results.loading ? (
            <div className="space-y-1">{Array.from({ length: 4 }, (_, i) => <ParkingRowSkeleton key={i} />)}</div>
          ) : items.length === 0 ? (
            <EmptyState icon={<MapIcon />} title="No parking near this place" description="Try a different time, widen the distance or clear some filters." action={nFilters ? <Button variant="outline" onClick={() => setFilters({})}>Clear filters</Button> : <Button variant="outline" onClick={() => setTimeOpen(true)}>Change time</Button>} />
          ) : (
            <motion.ul layout className="space-y-0.5">
              <AnimatePresence initial={false}>
                {items.map((p) => (
                  <motion.li key={p.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <ParkingRow p={p} href={detailHref(p.id)} saved={savedIds.includes(p.id)} onToggleSave={() => toggleSave(p.id)} active={hover === p.id} onHover={setHover} />
                  </motion.li>
                ))}
              </AnimatePresence>
            </motion.ul>
          )}
          <p className="px-2.5 pb-3 pt-2 text-xs text-muted-foreground">Free spaces first. Booked ones can still be opened to join the waiting queue. Locations are approximate until you book.</p>
        </div>
      </MapScreen>

      <TimeRangeSheet open={timeOpen} onOpenChange={setTimeOpen} start={trip.start} end={trip.end} onApply={(s, e) => update({ start: s, end: e })} />
      <Sheet open={sheet === "price"} onOpenChange={(o) => !o && setSheet(null)} title="Maximum price per hour">
        <div className="flex flex-wrap gap-2">
          {PRICE_STEPS.map((p) => <Chip key={p} active={filters.max_hourly_paise === p} onClick={() => { setFilters({ ...filters, max_hourly_paise: filters.max_hourly_paise === p ? undefined : p }); setSheet(null); }}>Up to {formatINR(p)}</Chip>)}
          <Chip onClick={() => { setFilters({ ...filters, max_hourly_paise: undefined }); setSheet(null); }}>Any price</Chip>
        </div>
      </Sheet>
      <Sheet open={sheet === "distance"} onOpenChange={(o) => !o && setSheet(null)} title="Distance from destination">
        <div className="flex flex-wrap gap-2">
          {DISTANCE_STEPS.map((d) => <Chip key={d} active={filters.max_distance_m === d} onClick={() => { setFilters({ ...filters, max_distance_m: filters.max_distance_m === d ? undefined : d }); setSheet(null); }}>Within {d >= 1000 ? `${d / 1000} km` : `${d} m`}</Chip>)}
          <Chip onClick={() => { setFilters({ ...filters, max_distance_m: undefined }); setSheet(null); }}>Any distance</Chip>
        </div>
      </Sheet>
      <Sheet open={sheet === "vehicle"} onOpenChange={(o) => !o && setSheet(null)} title="Vehicle type">
        <div className="flex flex-wrap gap-2">
          {VEHICLE_TYPES.map((t) => <Chip key={t} active={filters.vehicle_type === t} onClick={() => { setFilters({ ...filters, vehicle_type: filters.vehicle_type === t ? undefined : t }); setSheet(null); }}>{VEHICLE_LABEL[t]}</Chip>)}
        </div>
      </Sheet>
      <Sheet open={sheet === "all"} onOpenChange={(o) => !o && setSheet(null)} title="Filters" footer={<div className="flex gap-3"><Button variant="outline" className="flex-1" onClick={() => { setFilters({}); setSheet(null); }}>Clear all</Button><Button className="flex-1" onClick={() => setSheet(null)}>Show {items.length} results</Button></div>}>
        <div className="space-y-5">
          {([["Price", PRICE_STEPS.map((p) => [p, `Up to ${formatINR(p)}/hr`] as const), "max_hourly_paise"], ["Distance", DISTANCE_STEPS.map((d) => [d, d >= 1000 ? `${d / 1000} km` : `${d} m`] as const), "max_distance_m"]] as const).map(([label, opts, key]) => (
            <div key={key} className="space-y-2"><p className="text-sm font-medium">{label}</p>
              <div className="flex flex-wrap gap-2">{opts.map(([v, l]) => <Chip key={v} active={filters[key] === v} onClick={() => setFilters({ ...filters, [key]: filters[key] === v ? undefined : v })}>{l}</Chip>)}</div>
            </div>
          ))}
          <div className="space-y-2"><p className="text-sm font-medium">Features</p>
            <div className="flex flex-wrap gap-2">
              {([["covered", "Covered"], ["cctv", "CCTV"], ["available_now", "Available now"], ["verified", "Verified"]] as const).map(([k, l]) => <Chip key={k} active={!!filters[k]} onClick={() => setFilters({ ...filters, [k]: filters[k] ? undefined : true })}>{l}</Chip>)}
            </div>
          </div>
          <div className="space-y-2"><p className="text-sm font-medium">Vehicle type</p>
            <div className="flex flex-wrap gap-2">{VEHICLE_TYPES.map((t) => <Chip key={t} active={filters.vehicle_type === t} onClick={() => setFilters({ ...filters, vehicle_type: filters.vehicle_type === t ? undefined : t })}>{VEHICLE_LABEL[t]}</Chip>)}</div>
          </div>
        </div>
      </Sheet>
    </>
  );
}
