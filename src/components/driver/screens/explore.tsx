"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, BadgeCheck, Car, Footprints, IndianRupee, List, Map as MapIcon, ShieldCheck, SlidersHorizontal, Umbrella, Zap } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/driver/hooks/session";
import { useAsync } from "@/driver/hooks/use-async";
import { VEHICLE_LABEL } from "@/driver/lib/labels";
import { formatINR } from "@/driver/lib/money";
import { SORT_LABELS, activeFilterCount } from "@/driver/lib/search";
import { fallbackDest, tripFromParams, tripToParams, type Trip } from "@/driver/lib/trip";
import { parkingService, placesService, errorMessage } from "@/driver/services";
import type { SearchFilters, SortKey, VehicleType } from "@/driver/types";
import { VEHICLE_TYPES } from "@/driver/types";
import { cn } from "@/lib/utils";
import { MapView } from "../map-view";
import { ParkingCard, ParkingCardSkeleton } from "../parking-card";
import { DestinationSearch, TimeRangeButton, TimeRangeSheet } from "../trip-controls";
import { Button, Chip, EmptyState, ErrorState, Select, Sheet } from "../ui";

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
  const pins = items.map((p) => ({ id: p.id, lat: p.approx_location.lat, lng: p.approx_location.lng, label: formatINR(p.hourly_paise) }));
  const detailHref = (id: string) => `/parking/${id}?${tripToParams({ ...trip, dest: dest ?? fallbackDest })}`;
  const nFilters = activeFilterCount(filters);

  return (
    <div className="mx-auto max-w-6xl">
      {/* Search header */}
      <div className="sticky top-0 z-30 space-y-3 border-b border-border bg-background/95 px-4 pb-3 pt-3 backdrop-blur md:top-16 md:px-6">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => router.push("/")} className="-ml-2 rounded-full p-2 hover:bg-muted" aria-label="Back to home"><ArrowLeft className="size-5" /></button>
          <DestinationSearch className="flex-1" value={dest?.name ?? q ?? ""} onSelect={(p) => update({ dest: { name: p.name, lat: p.location.lat, lng: p.location.lng } })} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TimeRangeButton start={trip.start} end={trip.end} onClick={() => setTimeOpen(true)} className="w-full py-2.5 shadow-none sm:w-auto" />
          <Select aria-label="Sort" value={sort} onChange={(e) => setParam("sort", e.target.value === "recommended" ? null : e.target.value)} className="h-11 w-auto flex-1 text-sm sm:flex-none">
            {Object.entries(SORT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
          <div className="ml-auto flex rounded-xl bg-muted p-1 md:hidden" role="radiogroup" aria-label="View">
            {(["list", "map"] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setParam("view", v === "map" ? "map" : null)} className={cn("flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium", view === v ? "bg-card shadow-card" : "text-muted-foreground")}>
                {v === "list" ? <List className="size-4" /> : <MapIcon className="size-4" />}{v === "list" ? "List" : "Map"}
              </button>
            ))}
          </div>
        </div>
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 md:-mx-6 md:px-6" aria-label="Filters">
          <Chip active={nFilters > 0} onClick={() => setSheet("all")}><SlidersHorizontal />Filters{nFilters ? ` · ${nFilters}` : ""}</Chip>
          <Chip active={!!filters.max_hourly_paise} onClick={() => setSheet("price")}><IndianRupee />{filters.max_hourly_paise ? `Up to ${formatINR(filters.max_hourly_paise)}/hr` : "Price"}</Chip>
          <Chip active={!!filters.max_distance_m} onClick={() => setSheet("distance")}><Footprints />{filters.max_distance_m ? `Within ${filters.max_distance_m >= 1000 ? `${filters.max_distance_m / 1000} km` : `${filters.max_distance_m} m`}` : "Distance"}</Chip>
          <Chip active={!!filters.covered} onClick={() => setFilters({ ...filters, covered: filters.covered ? undefined : true })}><Umbrella />Covered</Chip>
          <Chip active={!!filters.cctv} onClick={() => setFilters({ ...filters, cctv: filters.cctv ? undefined : true })}><ShieldCheck />CCTV</Chip>
          <Chip active={!!filters.vehicle_type} onClick={() => setSheet("vehicle")}><Car />{filters.vehicle_type ? VEHICLE_LABEL[filters.vehicle_type] : "Vehicle type"}</Chip>
          <Chip active={!!filters.available_now} onClick={() => setFilters({ ...filters, available_now: filters.available_now ? undefined : true })}><Zap />Available now</Chip>
          <Chip active={!!filters.verified} onClick={() => setFilters({ ...filters, verified: filters.verified ? undefined : true })}><BadgeCheck />Verified</Chip>
        </div>
      </div>

      <div className="md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-6 md:px-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <section aria-label="Results" className={cn("px-4 pt-4 md:px-0", view === "map" && "hidden md:block")}>
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h1 className="text-lg font-semibold tracking-tight">
              {results.loading ? "Searching…" : `${items.length} space${items.length === 1 ? "" : "s"} near ${dest?.name ?? "…"}`}
              {!results.loading && items.length > 0 && <span className="ml-2 text-sm font-normal text-muted-foreground">{items.filter((x) => x.availability !== "unavailable").length} free for your time</span>}
            </h1>
          </div>
          <p className="mb-4 text-xs text-muted-foreground">Every space near this place, free ones first. Booked ones can still be opened to join the waiting queue. Locations are approximate until you book.</p>
          {results.error ? (
            <ErrorState message={results.error} onRetry={() => results.reload()} />
          ) : results.loading ? (
            <div className="grid gap-3 sm:grid-cols-2">{Array.from({ length: 4 }, (_, i) => <ParkingCardSkeleton key={i} />)}</div>
          ) : items.length === 0 ? (
            <EmptyState icon={<MapIcon />} title="No parking near this place" description="Try a different time, widen the distance or clear some filters." action={nFilters ? <Button variant="outline" onClick={() => setFilters({})}>Clear filters</Button> : <Button variant="outline" onClick={() => setTimeOpen(true)}>Change time</Button>} />
          ) : (
            <motion.ul layout className="grid gap-3 sm:grid-cols-2">
              <AnimatePresence initial={false}>
                {items.map((p) => (
                  <motion.li key={p.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <ParkingCard p={p} href={detailHref(p.id)} saved={savedIds.includes(p.id)} onToggleSave={() => toggleSave(p.id)} active={hover === p.id} onHover={setHover} />
                  </motion.li>
                ))}
              </AnimatePresence>
            </motion.ul>
          )}
        </section>
        <section aria-label="Map" className={cn("md:sticky md:top-[13.5rem] md:mt-4 md:h-[calc(100dvh-15rem)] md:self-start", view === "list" && "hidden md:block")}>
          {dest && (
            <MapView center={{ lat: dest.lat, lng: dest.lng, label: dest.name }} pins={pins} activeId={hover} onPinClick={(id) => router.push(detailHref(id))} radiusM={filters.max_distance_m ?? 1500}
              className="h-[calc(100dvh-14rem)] md:h-full md:rounded-3xl md:border md:border-border" />
          )}
        </section>
      </div>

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
    </div>
  );
}
