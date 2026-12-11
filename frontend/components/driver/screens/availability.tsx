"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { AlertCircle, CalendarDays, CheckCircle2, GanttChart, Hourglass, Users } from "lucide-react";
import { toast } from "sonner";
import { RULES } from "@shared/driver/config";
import { useSession } from "@/driver/hooks/session";
import { useAsync } from "@/driver/hooks/use-async";
import { useRush } from "@/driver/hooks/use-rush";
import { VEHICLE_LABEL } from "@shared/driver/lib/labels";
import { buildQuote, formatINR } from "@/driver/lib/money";
import { firstBlocked, mergeLive, selectionFromTimes, selectionTimes, tapSlot, type Selection } from "@/driver/lib/slots";
import { addDays, fmtTime, formatMinutes, fromIST, istParts, relativeDay } from "@shared/driver/lib/time";
import { tripFromParams, tripToParams } from "@/driver/lib/trip";
import { availabilityService, bookingService, errorMessage, parkingService, vehicleService, waitlistService } from "@/driver/services";
import { rushDetails } from "@/driver/services/rush";
import type { Quote } from "@shared/driver/types";
import { cn } from "@/lib/utils";
import { AppHeader } from "../shell";
import { BookingSteps } from "./book-details";
import { DayCalendar, Timeline, TimelineLegend } from "../timeline";
import { VehicleChips } from "../trip-controls";
import { AnimatedINR, Button, Card, ErrorState, Select, Skeleton, StickyBar } from "../ui";
import { LiveBadge, TurnBar, WaitingRoom } from "../rush";
import { maskPlate } from "@shared/lib/plates";

type View = "calendar" | "timeline";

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
  const [view, setView] = useState<View>("calendar");
  const [queue, setQueue] = useState<Selection | null>(null);
  const [joining, setJoining] = useState(false);
  const [holding, setHolding] = useState(false);
  const [firstPosition, setFirstPosition] = useState<number | null>(null);
  const terms = sp.get("terms");

  const parking = useAsync(() => parkingService.get(id), [id]);
  const day = useAsync(() => availabilityService.day(id, date), [id, date]);
  const vehicles = useAsync(() => (session ? vehicleService.list() : Promise.resolve([])), [session?.user.id]);
  const p = parking.data;
  // Instant-book time sells first come, first served: join the line for this
  // space and day, and overlay other drivers' live holds and bookings.
  const rush = useRush(id, date, Boolean(p?.instant_book));
  const slots = useMemo(() => mergeLive(day.data?.slots ?? [], rush.live, rush.mine), [day.data, rush.live, rush.mine]);
  const waiting = rush.on && rush.ticket?.state === "waiting";
  const turnOver = rush.on && (rush.ticket?.state === "expired" || rush.ticket?.state === "left");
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

  // Someone else just held or booked part of the selection: say so instead of failing at checkout.
  // Not while waiting in line: the calendar is hidden then, so this runs when the driver's turn starts.
  useEffect(() => {
    if (!sel || !slots.length || waiting) return;
    const b = firstBlocked(slots, sel.start, sel.end);
    if (b === -1) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacts to live slot updates from other drivers
    setSel(null);
    setHint(`${fmtTime(slots[b].starts_at)} was just ${slots[b].state === "held" ? "put on hold" : "booked"} by another driver. Pick another time.`);
  }, [slots, waiting]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- remembers where the driver joined the line, for the progress bar
    if (waiting && rush.ticket?.position && firstPosition == null) setFirstPosition(rush.ticket.position);
    else if (!waiting && firstPosition != null) setFirstPosition(null);
  }, [waiting, rush.ticket, firstPosition]);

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
    // Tapping booked time offers the waiting queue for that booking's block.
    if (slots[i]?.state === "booked") {
      let a = i, b = i;
      while (slots[a - 1]?.state === "booked") a--;
      while (slots[b + 1]?.state === "booked") b++;
      const minSlots = Math.ceil(limits.min / RULES.slotMinutes);
      while (b - a + 1 < minSlots && slots[b + 1] && slots[b + 1].state !== "unavailable") b++;
      setQueue({ start: a, end: b });
    } else setQueue(null);
  }

  const bookParams = (extra: Record<string, string> = {}) =>
    tripToParams({ ...trip, ...(times ? { start: times.starts_at, end: times.ends_at } : {}), vehicleId: vehicle.id, vehicleType: vehicle.type }, extra);

  async function joinQueue() {
    if (!queue) return;
    const range = selectionTimes(slots, queue);
    if (!session) return router.push(`/login?next=${encodeURIComponent(`/parking/${id}/availability?${bookParams()}`)}`);
    if (!terms || !vehicle.id) {
      toast("Add your booking details first", { description: "Then come back to join the queue." });
      return router.push(`/parking/${id}/book?${tripToParams({ ...trip, start: range.starts_at, end: range.ends_at })}`);
    }
    setJoining(true);
    try {
      const w = await waitlistService.join({ parking_id: id, vehicle_id: vehicle.id, ...range, terms_version: terms });
      toast.success(`You're number ${w.position} in the queue`, { description: `If the driver hasn't checked in ${RULES.noShowGraceMinutes} min after start, or cancels, we'll offer it to you.` });
      setQueue(null);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setJoining(false);
    }
  }
  function onTimes(startIso: string, endIso: string) {
    const r = selectionFromTimes(slots, startIso, endIso, limits, RULES.slotMinutes);
    if (r.selection) { setSel(r.selection); setHint(null); } else setHint(r.error);
  }

  async function next() {
    if (!times) return;
    // Booking details (licence, ID, fit, owner's terms) come first; they return here with the time kept.
    if (!terms) {
      const back = `/parking/${id}/book?${bookParams()}`;
      return router.push(session ? back : `/login?next=${encodeURIComponent(back)}`);
    }
    if (!p?.instant_book || !vehicle.id) return router.push(`/checkout?${bookParams({ parking: id, terms })}`);
    // Like a cinema seat: the time is held for you (others see it as "on hold") while you pay.
    setHolding(true);
    try {
      const key = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
      const b = await bookingService.create({ parking_id: id, vehicle_id: vehicle.id, starts_at: times.starts_at, ends_at: times.ends_at, terms_version: terms, rush_ticket_id: rush.ticket?.id ?? null }, key);
      router.push(`/checkout?booking=${b.id}`);
    } catch (e) {
      const d = rushDetails(e);
      if (d.code === "taken" || (e as { code?: string }).code === "conflict") { setSel(null); setHint(errorMessage(e)); }
      else if (d.code === "queue") { toast(errorMessage(e)); rush.rejoin(); }
      else toast.error(errorMessage(e));
      setHolding(false);
    }
  }

  const openStarts = slots.filter((s) => s.state === "available");
  const startIso = times?.starts_at ?? openStarts[0]?.starts_at ?? "";
  const endOptions = startIso ? slots.filter((s) => Date.parse(s.ends_at) > Date.parse(startIso)).slice(0, limits.max / RULES.slotMinutes) : [];

  return (
    <div className="pb-8">
      <AppHeader title="Choose your time" subtitle={p?.title} back={`/parking/${id}?${tripToParams(trip)}`} />
      <div className="mx-auto max-w-3xl space-y-5 px-4 pt-4 md:px-6">
        {terms && <BookingSteps step={2} />}
        {rush.on && <TurnBar room={rush} onRejoin={rush.rejoin} />}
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
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="flex items-center gap-2 font-semibold"><CalendarDays className="size-4 text-accent-text" />{relativeDay(date)}</h2>
              <LiveBadge room={rush} />
            </div>
            <div className="flex rounded-full bg-muted p-0.5 text-xs font-medium" role="radiogroup" aria-label="Availability view">
              {([["calendar", "Calendar", CalendarDays], ["timeline", "Timeline", GanttChart]] as const).map(([k, label, Icon]) => (
                <button key={k} type="button" role="radio" aria-checked={view === k} onClick={() => setView(k)} className={cn("flex items-center gap-1 rounded-full px-3 py-1", view === k ? "bg-card shadow-sm" : "text-muted-foreground")}><Icon className="size-3.5" />{label}</button>
              ))}
            </div>
          </div>
          {waiting && rush.ticket ? (
            <WaitingRoom ticket={rush.ticket} dayLabel={["Today", "Tomorrow"].includes(relativeDay(date)) ? relativeDay(date).toLowerCase() : `on ${relativeDay(date)}`} firstPosition={firstPosition ?? rush.ticket.position ?? 1} onLeave={() => void rush.leave()} />
          ) : day.error ? <ErrorState message={day.error} onRetry={() => day.reload()} /> : day.loading ? <Skeleton className="h-20" /> : view === "calendar" ? (
            <DayCalendar slots={slots} selection={sel} onTap={onTap} eventTitle={p ? `Parking · ${p.title}` : undefined} eventDetail={shown ? formatINR(shown.total_paise) : undefined} />
          ) : (
            <Timeline slots={slots} selection={sel} onTap={onTap} scrollToIndex={sel?.start ?? slots.findIndex((s) => s.state === "available")} />
          )}
          {times && !hint && (
            <p role="status" className="flex items-center gap-2 rounded-lg bg-accent-soft px-3 py-2 text-sm text-accent-text"><CheckCircle2 className="size-4 shrink-0" />{fmtTime(times.starts_at)}–{fmtTime(times.ends_at)} is free. Not booked yet: it's yours once you pay.</p>
          )}
          {queue && (
            <div className="space-y-2 rounded-xl border border-border bg-muted/50 p-3 text-sm">
              <p className="flex items-center gap-2 font-medium"><Users className="size-4" />Booked {fmtTime(slots[queue.start].starts_at)}–{fmtTime(slots[queue.end].ends_at)}</p>
              <p className="text-muted-foreground">Join the waiting queue. If that driver cancels or hasn't checked in {RULES.noShowGraceMinutes} minutes after their start, the first driver in the queue gets {RULES.waitlistOfferMinutes} minutes to accept.</p>
              <Button size="sm" variant="outline" loading={joining} onClick={joinQueue}><Hourglass />Join waiting queue</Button>
            </div>
          )}
          {!waiting && <TimelineLegend className={rush.on ? "" : "sm:hidden"} live={rush.on} />}
          {hint && <motion.p key={hint} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><AlertCircle className="size-4 shrink-0" />{hint}</motion.p>}
          <div className={cn("grid grid-cols-2 gap-3", waiting && "hidden")}>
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
          {terms && vehicle.id ? (
            <p className="flex items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-2 text-sm">
              <span>{(() => { const v = vehicles.data?.find((x) => x.id === vehicle.id); return v ? `${maskPlate(v.registration_number)} · ${VEHICLE_LABEL[v.type]} · fits, terms accepted` : "…"; })()}</span>
              <Link className="font-medium text-accent-text" href={`/parking/${id}/book?${bookParams()}`}>Change</Link>
            </p>
          ) : <VehicleChips vehicles={vehicles.data} value={vehicle.id} type={vehicle.type} onChange={setVehicle} />}
          {!vehicleOk && p && <p className="text-sm text-destructive">This space takes {p.vehicle_types.map((t) => VEHICLE_LABEL[t]).join(", ")} only.</p>}
          {session && vehicles.data?.length === 0 && <p className="text-sm text-muted-foreground">You'll add your vehicle before paying. <Link className="text-accent-text underline" href="/vehicles/new">Add now</Link></p>}
        </section>

        {shown && (
          <Card className="space-y-2 p-4 text-sm" aria-live="polite">
            {shown.lines.map((l) => <div key={l.label} className="flex justify-between"><span className="text-muted-foreground">{l.label}</span><span>{formatINR(l.paise)}</span></div>)}
            <div className="flex justify-between border-t border-border pt-2 text-base font-semibold"><span>Total</span><AnimatedINR paise={shown.total_paise} format={formatINR} /></div>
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
              <p className="text-sm text-muted-foreground">{waiting ? "You're in line. Continue unlocks on your turn." : <>{shown ? <AnimatedINR paise={shown.total_paise} format={formatINR} /> : "…"} total{tooShort ? ` · min ${limits.min / 60} h` : tooLong ? ` · max ${limits.max / 60} h` : ""}</>}</p>
            </>
          ) : <p className="text-sm text-muted-foreground">{waiting ? "You're in line. Your turn starts on its own." : "Tap a start and end on the timeline"}</p>}
        </div>
        <Button size="lg" loading={holding} disabled={!times || tooShort || tooLong || !vehicleOk || !!quoteErr || waiting || turnOver} onClick={() => void next()}>{terms ? "Continue" : "Next: booking details"}</Button>
      </StickyBar>
    </div>
  );
}
