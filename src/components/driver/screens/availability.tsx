"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, CalendarDays } from "lucide-react";
import { RULES } from "@/driver/config";
import { useSession } from "@/driver/hooks/session";
import { useAsync } from "@/driver/hooks/use-async";
import { VEHICLE_LABEL } from "@/driver/lib/labels";
import { buildQuote, formatINR } from "@/driver/lib/money";
import { selectionFromTimes, selectionTimes, tapSlot, type Selection } from "@/driver/lib/slots";
import { addDays, fmtTime, formatMinutes, fromIST, istParts, relativeDay } from "@/driver/lib/time";
import { tripFromParams, tripToParams } from "@/driver/lib/trip";
import { availabilityService, parkingService, vehicleService } from "@/driver/services";
import type { Quote } from "@/driver/types";
import { cn } from "@/lib/utils";
import { AppHeader } from "../shell";
import { Timeline, TimelineLegend } from "../timeline";
import { VehicleChips } from "../trip-controls";
import { Button, Card, ErrorState, Select, Skeleton, StickyBar } from "../ui";

export function AvailabilityScreen({ id }: { id: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const { session } = useSession();
  const trip = useMemo(() => tripFromParams(new URLSearchParams(sp.toString())), [sp]);
  const [today] = useState(() => istParts(Date.now()).date);
  const [date, setDate] = useState(istParts(trip.start).date);
  const [sel, setSel] = useState<Selection | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [vehicle, setVehicle] = useState<{ id: string | null; type: typeof trip.vehicleType }>({ id: trip.vehicleId, type: trip.vehicleType });
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);

  const parking = useAsync(() => parkingService.get(id), [id]);
  const day = useAsync(() => availabilityService.day(id, date), [id, date]);
  const vehicles = useAsync(() => (session ? vehicleService.list() : Promise.resolve([])), [session?.user.id]);
  const slots = day.data?.slots ?? [];
  const p = parking.data;
  const limits = { min: p?.min_minutes ?? 60, max: p?.max_minutes ?? 1440 };

  // Pre-select the trip's times when they fall on this day and are free.
  useEffect(() => {
    if (!day.data) return;
    const r = selectionFromTimes(day.data.slots, trip.start, trip.end, { min: 0, max: 99_999 }, RULES.slotMinutes);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state from loaded data / props
    setSel(r.selection);
    setHint(r.selection ? null : istParts(trip.start).date === date ? "Your searched time isn't fully free here. Pick another." : null);
  }, [day.data, trip.start, trip.end, date]);
  useEffect(() => {
    if (!vehicle.id && vehicles.data?.length) {
      const v = vehicles.data.find((x) => x.is_default) ?? vehicles.data[0];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state from loaded data / props
      setVehicle({ id: v.id, type: v.type });
    }
  }, [vehicles.data, vehicle.id]);

  const times = sel && slots.length ? selectionTimes(slots, sel) : null;
  const minutes = times ? (Date.parse(times.ends_at) - Date.parse(times.starts_at)) / 60_000 : 0;
  const tooShort = minutes > 0 && minutes < limits.min;
  const tooLong = minutes > limits.max;
  const vehicleOk = !vehicle.type || !p || p.vehicle_types.includes(vehicle.type);

  // Instant local estimate, then the backend quote (authoritative) when the selection settles.
  const estimate = times && p ? buildQuote({ parkingId: id, hourlyPaise: p.hourly_paise, startsAt: times.starts_at, endsAt: times.ends_at, source: "estimate" }) : null;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state from loaded data / props
    setQuote(null); setQuoteErr(null);
    if (!times || tooShort || tooLong) return;
    const t = setTimeout(() => availabilityService.quote(id, times.starts_at, times.ends_at).then(setQuote).catch((e) => setQuoteErr(e.message)), 250);
    return () => clearTimeout(t);
  }, [id, times?.starts_at, times?.ends_at, tooShort, tooLong]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = quote ?? estimate;

  function onTap(i: number) {
    const r = tapSlot(slots, sel, i);
    setSel(r.selection);
    setHint(r.error ?? (r.selection && r.selection.start === r.selection.end ? "Now tap when you'll leave." : null));
  }
  function onTimes(startIso: string, endIso: string) {
    const r = selectionFromTimes(slots, startIso, endIso, limits, RULES.slotMinutes);
    if (r.selection) { setSel(r.selection); setHint(null); } else setHint(r.error);
  }

  function next() {
    if (!times) return;
    const params = tripToParams({ ...trip, start: times.starts_at, end: times.ends_at, vehicleId: vehicle.id, vehicleType: vehicle.type }, { parking: id });
    if (!session) return router.push(`/login?next=${encodeURIComponent(`/checkout?${params}`)}`);
    if (!vehicles.data?.length) return router.push(`/vehicles/new?next=${encodeURIComponent(`/parking/${id}/availability?${params}`)}`);
    router.push(`/checkout?${params}`);
  }

  const openStarts = slots.filter((s) => s.state === "available");
  const startIso = times?.starts_at ?? openStarts[0]?.starts_at ?? "";
  const endOptions = startIso ? slots.filter((s) => Date.parse(s.ends_at) > Date.parse(startIso)).slice(0, limits.max / RULES.slotMinutes) : [];

  return (
    <div className="pb-8">
      <AppHeader title="Choose your time" subtitle={p?.title} back={`/parking/${id}?${tripToParams(trip)}`} />
      <div className="mx-auto max-w-3xl space-y-5 px-4 pt-4 md:px-6">
        {/* Date selector */}
        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4" role="radiogroup" aria-label="Date">
          {Array.from({ length: RULES.maxAdvanceDays }, (_, i) => addDays(today, i)).map((d) => (
            <button key={d} type="button" role="radio" aria-checked={d === date} onClick={() => { setDate(d); setSel(null); setHint(null); }} className={cn("flex w-16 shrink-0 flex-col items-center rounded-2xl border py-2 transition-colors", d === date ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted")}>
              <span className="text-xs opacity-80">{relativeDay(d) === "Today" ? "Today" : new Intl.DateTimeFormat("en-IN", { weekday: "short", timeZone: "Asia/Kolkata" }).format(fromIST(d, "12:00"))}</span>
              <span className="text-lg font-semibold">{Number(d.slice(8))}</span>
            </button>
          ))}
        </div>

        <Card className="space-y-4 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold"><CalendarDays className="size-4 text-accent-text" />{relativeDay(date)}</h2>
            <TimelineLegend className="hidden sm:flex" />
          </div>
          {day.error ? <ErrorState message={day.error} onRetry={() => day.reload()} /> : day.loading ? <Skeleton className="h-20" /> : (
            <Timeline slots={slots} selection={sel} onTap={onTap} scrollToIndex={sel?.start ?? slots.findIndex((s) => s.state === "available")} />
          )}
          <TimelineLegend className="sm:hidden" />
          <AnimatePresence mode="wait">
            {hint && <motion.p key={hint} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><AlertCircle className="size-4 shrink-0" />{hint}</motion.p>}
          </AnimatePresence>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1.5"><span className="text-sm font-medium">Start time</span>
              <Select value={startIso} onChange={(e) => { const s = e.target.value; const dur = Math.max(minutes, limits.min) * 60_000; onTimes(s, new Date(Date.parse(s) + dur).toISOString()); }} disabled={!openStarts.length}>
                {!openStarts.length && <option value="">No free time</option>}
                {openStarts.map((s) => <option key={s.starts_at} value={s.starts_at}>{fmtTime(s.starts_at)}</option>)}
              </Select>
            </label>
            <label className="space-y-1.5"><span className="text-sm font-medium">End time</span>
              <Select value={times?.ends_at ?? ""} onChange={(e) => onTimes(startIso, e.target.value)} disabled={!startIso}>
                {!times && <option value="">Choose</option>}
                {endOptions.map((s) => <option key={s.ends_at} value={s.ends_at} disabled={s.state !== "available"}>{fmtTime(s.ends_at)}{s.state !== "available" ? " (taken)" : ""}</option>)}
              </Select>
            </label>
          </div>
        </Card>

        <section className="space-y-2">
          <h2 className="text-sm font-medium">Vehicle</h2>
          <VehicleChips vehicles={vehicles.data} value={vehicle.id} type={vehicle.type} onChange={setVehicle} />
          {!vehicleOk && p && <p className="text-sm text-destructive">This space takes {p.vehicle_types.map((t) => VEHICLE_LABEL[t]).join(", ")} only.</p>}
          {session && vehicles.data?.length === 0 && <p className="text-sm text-muted-foreground">You'll add your vehicle before paying. <Link className="text-accent-text underline" href="/vehicles/new">Add now</Link></p>}
        </section>

        {shown && (
          <Card className="space-y-2 p-4 text-sm" aria-live="polite">
            {shown.lines.map((l) => <div key={l.label} className="flex justify-between"><span className="text-muted-foreground">{l.label}</span><span>{formatINR(l.paise)}</span></div>)}
            <div className="flex justify-between border-t border-border pt-2 text-base font-semibold"><span>Total</span><span>{formatINR(shown.total_paise)}</span></div>
            <p className="text-xs text-muted-foreground">{quote ? (quote.source === "mock" ? "Priced by the mock backend." : "Priced by ParkFee.") : "Estimate. Confirming price…"}</p>
          </Card>
        )}
        {quoteErr && <p className="text-sm text-destructive">{quoteErr}</p>}
      </div>

      <StickyBar>
        <div className="min-w-0 flex-1">
          {times ? (
            <>
              <p className="truncate font-semibold">{fmtTime(times.starts_at)} – {fmtTime(times.ends_at)} · {formatMinutes(minutes)}</p>
              <p className="text-sm text-muted-foreground">{shown ? formatINR(shown.total_paise) : "…"} total{tooShort ? ` · min ${limits.min / 60} h` : tooLong ? ` · max ${limits.max / 60} h` : ""}</p>
            </>
          ) : <p className="text-sm text-muted-foreground">Tap a start and end on the timeline</p>}
        </div>
        <Button size="lg" disabled={!times || tooShort || tooLong || !vehicleOk || !!quoteErr} onClick={next}>Continue</Button>
      </StickyBar>
    </div>
  );
}
