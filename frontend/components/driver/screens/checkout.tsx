"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Clock, FileCheck2, IdCard, Lock, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { isMockMode, RULES } from "@shared/driver/config";
import { useAsync } from "@/driver/hooks/use-async";
import { useCountdown } from "@/driver/hooks/use-countdown";
import { VEHICLE_LABEL } from "@shared/driver/lib/labels";
import { formatINR } from "@/driver/lib/money";
import { fmtLongDay, fmtTime, formatMinutes } from "@shared/driver/lib/time";
import { tripFromParams, tripToParams } from "@/driver/lib/trip";
import { availabilityService, bookingService, errorMessage, identityService, parkingService, paymentService, rewardsService, vehicleService } from "@/driver/services";
import { cashApplicable } from "@/driver/lib/rewards";
import { checkFit } from "@/driver/lib/fit";
import { localAlert } from "@/driver/lib/alerts";
import { ID_LABEL, maskLicence } from "@/driver/lib/identity";
import { BookingSteps } from "./book-details";
import type { Booking } from "@shared/driver/types";
import { MockPaymentSheet } from "../payment-sheet";
import { ParkingPhoto } from "../parking-photo";
import { AppHeader } from "../shell";
import { usePay, usePaymentsInfo } from "../use-pay";
import { AnimatedINR, Button, Card, ErrorState, MockBadge, Notice, Skeleton, StickyBar, Toggle } from "../ui";
import { HoldTimer } from "../rush";
import { CarThumb } from "../car3d";
import { maskPlate } from "@shared/lib/plates";

function Row({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return <div className={strong ? "flex justify-between pt-1 text-base font-semibold" : "flex justify-between text-sm"}><span className={strong ? "" : "text-muted-foreground"}>{label}</span><span>{value}</span></div>;
}

export function CheckoutScreen() {
  const router = useRouter();
  const sp = useSearchParams();
  const bookingId = sp.get("booking");
  const parkingId = sp.get("parking");
  const trip = useMemo(() => tripFromParams(new URLSearchParams(sp.toString())), [sp]);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [creating, setCreating] = useState(false);
  const [idemKey] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`));

  const existing = useAsync(() => (bookingId ? bookingService.get(bookingId) : Promise.resolve(null)), [bookingId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state from loaded data / props
  useEffect(() => { if (existing.data) setBooking(existing.data); }, [existing.data]);
  const pid = booking?.parking.id ?? parkingId;
  const parking = useAsync(() => (pid ? parkingService.get(pid) : Promise.reject(new Error("Nothing to check out. Pick a parking space first."))), [pid]);
  const vehicles = useAsync(() => vehicleService.list(), []);
  const details = useAsync(() => identityService.get(), []);
  const terms = sp.get("terms");
  const starts = booking?.starts_at ?? trip.start, ends = booking?.ends_at ?? trip.end;
  const quote = useAsync(() => (booking || !pid ? Promise.resolve(null) : availabilityService.quote(pid, starts, ends)), [pid, starts, ends, Boolean(booking)]);
  const vehicle = booking?.vehicle ?? vehicles.data?.find((v) => v.id === trip.vehicleId) ?? vehicles.data?.find((v) => v.is_default) ?? vehicles.data?.[0];
  const hold = useCountdown(booking?.hold_expires_at);
  // ParkFee cash: on by default when there is some; the server re-checks the balance.
  const cash = useAsync(() => (rewardsService.enabled ? rewardsService.balance() : Promise.resolve(0)), []);
  const [useCash, setUseCash] = useState(true);

  const onPaid = useCallback((b: Booking) => {
    if (b.status === "pending_approval") {
      // Request to book: paid, and now the owner answers (docs/owner-answer-and-payouts.md).
      const owner = b.owner.first_name;
      toast.success(`Paid. Request sent to ${owner}`, { description: `${owner} has ${RULES.ownerAnswerMinutes} minutes to accept. If they decline or don't answer, you get a full refund.` });
      localAlert("Request sent", `${b.parking.title}, ${fmtTime(b.starts_at)}–${fmtTime(b.ends_at)}. Waiting for ${owner} to accept.`);
      router.replace(`/bookings/${b.id}`);
      return;
    }
    toast.success(b.payment?.provider === "mock" || (!b.payment && isMockMode) ? "Booking confirmed (mock payment)" : "Payment received. Booking confirmed.");
    localAlert("Booked", `${b.parking.title}, ${fmtTime(b.starts_at)}–${fmtTime(b.ends_at)}. Ref ${b.reference}.`);
    router.replace(`/bookings/${b.id}?confirmed=1`);
  }, [router]);
  const pay = usePay(onPaid);
  const payInfo = usePaymentsInfo();
  const razorpay = payInfo?.provider === "razorpay";
  const testMoney = razorpay ? payInfo.mode === "test" : isMockMode;

  const [releasing, setReleasing] = useState(false);

  /** Back to the timeline with the same trip, giving a held time straight back to other drivers. */
  async function changeTime() {
    if (!pid) return;
    const b = booking;
    const params = tripToParams(
      { ...trip, ...(b ? { start: b.starts_at, end: b.ends_at, vehicleId: b.vehicle.id, vehicleType: b.vehicle.type } : {}) },
      b?.terms_version ? { terms: b.terms_version } : {},
    );
    if (b?.status === "payment_pending") {
      setReleasing(true);
      try { await bookingService.cancel(b.id, "Changed the time before paying"); } catch { /* the hold runs out on its own */ }
    }
    router.push(`/parking/${pid}/availability?${params}`);
  }

  async function proceed() {
    if (!pid || !vehicle) return;
    setCreating(true);
    try {
      let b = booking;
      if (!b) {
        if (!terms) { router.push(`/parking/${pid}/book?${tripToParams(trip)}`); return; }
        b = await bookingService.create({ parking_id: pid, vehicle_id: vehicle.id, starts_at: starts, ends_at: ends, terms_version: terms }, idemKey);
        setBooking(b);
        router.replace(`/checkout?booking=${b.id}`, { scroll: false });
      }
      if (b.status !== "payment_pending") { router.push(`/bookings/${b.id}`); return; }
      const order = await paymentService.createOrder(b.id, "booking", undefined, { useCash: applied > 0 });
      await pay.start(order);
    } catch (e) {
      toast.error(errorMessage(e));
      if ((e as { code?: string }).code === "conflict" && pid) router.push(`/parking/${pid}/availability?${tripToParams(trip)}`);
    } finally {
      setCreating(false);
    }
  }

  const err = existing.error ?? parking.error;
  if (err) return <div className="mx-auto max-w-3xl p-4"><AppHeader title="Checkout" back /><ErrorState message={err} /></div>;
  const p = parking.data;
  const q = booking ?? quote.data;
  const minutes = (Date.parse(ends) - Date.parse(starts)) / 60_000;
  const expired = booking && (booking.status === "expired" || (hold && hold.ms <= 0 && booking.status === "payment_pending"));
  // Request to book: the driver pays now and the owner accepts or declines (full refund) within RULES.ownerAnswerMinutes.
  const request = booking ? Boolean(booking.needs_approval) : Boolean(p && !p.instant_book);
  const waiting = booking?.status === "pending_approval";
  const ownerName = p?.owner.first_name ?? "The owner";
  const balance = cash.data ?? 0;
  const applied = q && useCash ? cashApplicable(balance, q.total_paise) : 0;
  const toPay = q ? q.total_paise - applied : 0;

  return (
    <div>
      <AppHeader title="Checkout" back />
      <div className="mx-auto max-w-3xl space-y-4 px-4 pt-4 md:px-6">
        <BookingSteps step={3} />
        {payInfo && !razorpay && isMockMode && <Notice tone="mock" title="Mock mode">Payment uses a simulated provider. No money moves and nothing is booked for real.</Notice>}
        {razorpay && payInfo.mode === "test" && (
          <Notice tone="mock" title="Razorpay test mode">You pay in Razorpay's real checkout using its test details. No real money moves{isMockMode ? " and the demo spaces aren't real" : ""}.</Notice>
        )}
        {booking?.status === "payment_pending" && booking.hold_expires_at && hold && !expired && (
          <HoldTimer expiresAt={booking.hold_expires_at} startedAt={booking.created_at} startsAt={booking.starts_at} endsAt={booking.ends_at} now={hold.now} />
        )}
        {request && !expired && (
          <Notice title={waiting ? `Waiting for ${ownerName}` : `${ownerName} accepts each booking`}>
            {waiting
              ? "You've paid. You'll see the answer on your booking as soon as it comes in."
              : `You pay now. ${ownerName} has ${RULES.ownerAnswerMinutes} minutes to accept (or until your start time, if that's sooner). If they decline or don't answer, everything you paid comes back.`}
          </Notice>
        )}
        {expired && (
          <Notice tone="warning" title="Your hold ran out">
            The time went back to other drivers. <button type="button" className="font-medium underline" onClick={() => void changeTime()}>Pick a time again</button>
          </Notice>
        )}

        <Card className="flex gap-3 p-3">
          <div className="size-24 shrink-0 overflow-hidden rounded-xl bg-muted">{p ? <ParkingPhoto photo={p.cover_photo} /> : <Skeleton className="size-full" />}</div>
          <div className="min-w-0 py-1">
            <div className="font-semibold leading-snug">{p?.title ?? <Skeleton className="h-4 w-40" />}</div>
            <p className="text-sm text-muted-foreground">{p?.approx_area}</p>
            {p?.is_mock && <MockBadge className="mt-1">Demo listing</MockBadge>}
          </div>
        </Card>

        <Card className="space-y-3 p-4">
          <h2 className="font-semibold">Your booking</h2>
          <Row label="Date" value={fmtLongDay(starts)} />
          <Row label="Arrival" value={fmtTime(starts)} />
          <Row label="Departure" value={fmtTime(ends)} />
          <Row label="Duration" value={formatMinutes(minutes)} />
          <Row label="Vehicle" value={vehicle ? <span className="inline-flex items-center gap-1.5"><CarThumb vehicle={vehicle} className="-my-1 h-6 w-9" />{vehicle.make ? `${vehicle.make} ${vehicle.model ?? ""}` : VEHICLE_LABEL[vehicle.type]} · {maskPlate(vehicle.registration_number)}</span> : vehicles.loading ? "…" : "Add a vehicle"} />
          {!booking && <button type="button" onClick={() => router.push(`/parking/${pid}/availability?${tripToParams(trip)}`)} className="text-sm font-medium text-accent-text">Change time or vehicle</button>}
          {booking?.status === "payment_pending" && !expired && (
            <button type="button" disabled={releasing} onClick={() => void changeTime()} className="text-sm font-medium text-accent-text disabled:opacity-50">{releasing ? "Releasing your hold…" : "Change time (releases your hold)"}</button>
          )}
        </Card>

        {p && vehicle && (
          <Card className="space-y-2 p-4">
            <h2 className="pb-1 font-semibold">Finalised details</h2>
            {(() => {
              const full = vehicles.data?.find((v) => v.id === vehicle.id) ?? vehicle;
              const fit = checkFit(full, p.site.spaces, p.entrance);
              const d = booking?.driver_details ?? (details.data ? { licence_masked: maskLicence(details.data.licence_number), id_type: details.data.id_type, id_last4: details.data.id_last4 } : null);
              return (
                <ul className="space-y-1.5 text-sm">
                  <li className="flex items-center gap-2"><CarThumb vehicle={full} className="-my-1 -ml-1 h-8 w-12" />{fit.fits ? `${maskPlate(vehicle.registration_number)} fits ${fit.best?.label}` : "Vehicle doesn't fit this bay"}</li>
                  <li className="flex items-center gap-2"><IdCard className="size-4 text-accent-text" />{d ? `Licence ${d.licence_masked} · ${ID_LABEL[d.id_type]} ending ${d.id_last4}` : "Licence and ID missing"}</li>
                  <li className="flex items-center gap-2"><FileCheck2 className="size-4 text-accent-text" />{booking?.terms_version || terms ? `${p.owner.first_name}'s terms accepted` : "Terms not accepted yet"}<Check className="size-4 text-accent-text" /></li>
                  <li className="flex items-center gap-2"><Clock className="size-4 text-accent-text" />Arrive by {fmtTime(Date.parse(starts) + RULES.noShowGraceMinutes * 60_000)} or the booking is cancelled as a no-show (no refund)</li>
                </ul>
              );
            })()}
          </Card>
        )}

        <Card className="space-y-2 p-4">
          <h2 className="pb-1 font-semibold">Price details</h2>
          {q ? (
            <>
              <Row label="Parking charges" value={formatINR(q.parking_fee_paise)} />
              <Row label="Platform fee" value={formatINR(q.platform_fee_paise)} />
              <Row label="Taxes (GST on platform fee)" value={formatINR(q.tax_paise)} />
              <div className="border-t border-border pt-2"><Row strong label="Total" value={formatINR(q.total_paise)} /></div>
              {balance > 0 && (
                <div className="-mb-1 border-t border-border pt-1">
                  <Toggle id="pf-use-cash" checked={useCash} onChange={setUseCash} label="Use ParkFee cash" description={`${formatINR(balance)} available from cashback`} />
                  {applied > 0 && (
                    <div className="space-y-2 pb-2">
                      <div className="flex justify-between text-sm text-accent-text"><span>ParkFee cash</span><span>−{formatINR(applied)}</span></div>
                      <Row strong label="To pay" value={formatINR(toPay)} />
                    </div>
                  )}
                </div>
              )}
            </>
          ) : quote.error ? <p className="text-sm text-destructive">{quote.error}</p> : <Skeleton className="h-24" />}
        </Card>

        {p && (
          <Card className="space-y-1 p-4">
            <h2 className="font-semibold">Cancellation policy: {p.cancellation_policy.title}</h2>
            <p className="text-sm text-muted-foreground">{p.cancellation_policy.summary}</p>
          </Card>
        )}
        <p className="flex items-start gap-2 px-1 text-xs text-muted-foreground"><Lock className="mt-0.5 size-3.5 shrink-0" />The exact address and entry steps unlock after payment. <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />The amount is set by the server, not your browser.</p>
      </div>

      <StickyBar>
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold">{q ? <AnimatedINR paise={toPay} format={formatINR} /> : "…"}</p>
          <p className="truncate text-xs text-muted-foreground">{request ? `Full refund if ${ownerName} declines` : razorpay ? `Secure payment by Razorpay${testMoney ? " · test mode" : ""}` : isMockMode ? "Mock payment · no money moves" : "Secure payment"}</p>
        </div>
        <Button size="lg" onClick={proceed} loading={creating || pay.busy} disabled={!q || !vehicle || !!expired || waiting}>
          {waiting ? "Waiting for owner" : request ? "Pay and send request" : "Proceed to Payment"}
        </Button>
      </StickyBar>
      <MockPaymentSheet {...pay.mockSheet} />
    </div>
  );
}
