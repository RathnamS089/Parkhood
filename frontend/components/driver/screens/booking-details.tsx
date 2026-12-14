"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, BellRing, CalendarClock, CalendarPlus, CheckCircle2, Copy, Download, KeyRound, MapPin, MessageCircle, Navigation, Receipt, Timer, XCircle } from "lucide-react";
import { toast } from "sonner";
import { isMockMode, RULES } from "@shared/driver/config";
import { alertsEnabled, alertsSupported, enableAlerts } from "@/driver/lib/alerts";
import { googleCalendarUrl, icsFor } from "@/driver/lib/calendar";
import { useAsync } from "@/driver/hooks/use-async";
import { useCountdown } from "@/driver/hooks/use-countdown";
import { VEHICLE_LABEL } from "@shared/driver/lib/labels";
import { formatINR } from "@/driver/lib/money";
import { bookingActions, checkInOpensAt } from "@/driver/lib/rules";
import { fmtDateTime, fmtLongDay, fmtTime, formatMinutes, serverNow } from "@shared/driver/lib/time";
import { bookingService, errorMessage, isOwnerAppSpace, mockBooking, paymentService } from "@/driver/services";
import type { Booking } from "@shared/driver/types";
import { CancelSheet, ContactOwnerSheet, PaymentBadge, ReportIssueSheet, StatusBadge, directionsUrl } from "../booking-bits";
import { MockPaymentSheet } from "../payment-sheet";
import { paidVia, refundNote } from "@/driver/lib/payment-copy";
import { BookingReward } from "../booking-reward";
import { ParkingPhoto, PhotoCredits } from "../parking-photo";
import { CarThumb } from "../car3d";
import { AppHeader } from "../shell";
import { usePay } from "../use-pay";
import { Button, Card, ErrorState, MockBadge, Notice, Skeleton, StickyBar } from "../ui";
import { maskPlate } from "@shared/lib/plates";

export function BookingDetailsScreen({ id }: { id: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const justConfirmed = sp.get("confirmed") === "1";
  const q = useAsync(() => bookingService.get(id), [id]);
  const [sheet, setSheet] = useState<null | "cancel" | "report" | "contact">(null);
  const [busy, setBusy] = useState(false);
  const pay = usePay((b) => { q.setData(b); toast.success("Booking confirmed"); });
  const status = q.data?.status;
  const answer = useCountdown(status === "pending_approval" ? q.data?.hold_expires_at : null);

  // A paid request: check for the owner's answer every few seconds (the server
  // also expires it and refunds the driver once the answer-by time passes).
  const reload = q.reload;
  useEffect(() => {
    if (status !== "pending_approval") return;
    const t = setInterval(() => { if (document.visibilityState === "visible") void reload(true); }, ANSWER_POLL_MS);
    return () => clearInterval(t);
  }, [status, reload]);
  // Seen the request flip while this page was open: celebrate or explain.
  const prev = useRef(status);
  const [answered, setAnswered] = useState<"confirmed" | "declined" | "expired" | null>(null);
  useEffect(() => {
    const was = prev.current;
    prev.current = status;
    if (was !== "pending_approval" || !status || status === "pending_approval" || !q.data) return;
    const owner = q.data.owner.first_name;
    // The driver's own withdrawal isn't an answer.
    const outcome = status === "confirmed" ? "confirmed" : status === "expired" ? "expired" : q.data.cancelled_by === "owner" ? "declined" : null;
    if (!outcome) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacts to the booking changing under the page (a poll or the owner link)
    setAnswered(outcome);
    if (outcome === "confirmed") toast.success(`${owner} accepted. You're booked!`);
    else toast(outcome === "expired" ? `No answer from ${owner}` : `${owner} declined your request`, { description: q.data.refund_paise ? `Full refund of ${formatINR(q.data.refund_paise)}${refundNote(q.data)}.` : undefined });
  }, [status, q.data]);

  if (q.error) return <div><AppHeader title="Booking" back="/bookings" /><div className="mx-auto max-w-3xl p-4"><ErrorState message={q.error} onRetry={() => q.reload()} /></div></div>;
  const b = q.data;
  if (!b) return <div><AppHeader title="Booking" back="/bookings" /><div className="mx-auto max-w-3xl space-y-3 p-4"><Skeleton className="h-40" /><Skeleton className="h-32" /></div></div>;
  const act = bookingActions(b, serverNow());
  const nav = directionsUrl(b);

  async function payNow(bk: Booking) {
    setBusy(true);
    try { await pay.start(await paymentService.createOrder(bk.id, "booking")); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }
  async function simulate(accept: boolean) {
    setBusy(true);
    try { q.setData(await (accept ? mockBooking.simulateOwnerApproval(id) : mockBooking.simulateOwnerDecline(id))); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }
  const paidRequest = b.status === "pending_approval" && b.payment_status === "captured";
  const ownerSaidNo = b.needs_approval && ((b.status === "cancelled" && b.cancelled_by === "owner") || (b.status === "expired" && b.payment_status !== "not_started" && b.payment_status !== "failed"));

  return (
    <div>
      <AppHeader title={justConfirmed || answered === "confirmed" ? "Booking confirmed" : b.status === "pending_approval" ? "Request sent" : "Booking"} subtitle={`Ref ${b.reference}`} back="/bookings" />
      <div className="mx-auto max-w-3xl space-y-4 px-4 pt-4 md:px-6">
        {answered === "confirmed" && b.status === "confirmed" && (
          <motion.div initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="flex items-center gap-3 rounded-2xl bg-accent-soft p-4 text-accent-text">
            <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.15, type: "spring" }}><CheckCircle2 className="size-8" /></motion.span>
            <div><p className="font-semibold">{b.owner.first_name} accepted. You're booked!</p><p className="text-sm opacity-90">The address and entry steps are below.</p></div>
          </motion.div>
        )}
        {justConfirmed && answered !== "confirmed" && b.status === "confirmed" && (
          <motion.div initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="flex items-center gap-3 rounded-2xl bg-accent-soft p-4 text-accent-text">
            <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.15, type: "spring" }}><CheckCircle2 className="size-8" /></motion.span>
            <div><p className="font-semibold">You're booked!</p><p className="text-sm opacity-90">{b.payment?.provider === "razorpay" ? `Paid with Razorpay${b.payment.test_mode ? " (test mode, no real money)" : ""}.` : isMockMode ? "Mock payment: no money moved." : "Payment received."} The address and entry steps are below.</p></div>
          </motion.div>
        )}

        {["confirmed", "active", "completed", "cancelled", "no_show"].includes(b.status) && b.payment_status !== "not_started" && <BookingReward bookingId={b.id} status={b.status} />}

        {b.status === "confirmed" && (
          <Card className="space-y-3 p-4">
            <p className="flex items-start gap-2 text-sm"><Timer className="mt-0.5 size-4 shrink-0 text-accent-text" /><span>Check in by <strong>{fmtTime(b.check_in_deadline)}</strong> ({RULES.noShowGraceMinutes} min after your start). After that the booking is cancelled as a no-show, with no refund, and the slot goes to the next driver in the queue.</span></p>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline"><a href={googleCalendarUrl(b)} target="_blank" rel="noreferrer"><CalendarPlus />Add to Google Calendar</a></Button>
              <Button size="sm" variant="outline" onClick={() => downloadIcs(b)}><Download />.ics</Button>
              {alertsSupported() && !alertsEnabled() && <Button size="sm" variant="outline" onClick={async () => toast[(await enableAlerts()) ? "success" : "error"]((alertsEnabled() ? "Alerts on" : "Alerts are blocked in your browser settings"))}><BellRing />Turn on alerts</Button>}
            </div>
          </Card>
        )}
        {b.status === "no_show" && (
          <Notice tone="warning" title="Cancelled: no-show">You didn't check in within {RULES.noShowGraceMinutes} minutes of the start, so the slot went to the next driver. No refund for no-shows.</Notice>
        )}

        <Card className="overflow-hidden">
          <div className="flex gap-3 p-3">
            <div className="size-20 shrink-0 overflow-hidden rounded-xl bg-muted"><ParkingPhoto photo={b.parking.cover_photo} /></div>
            <div className="min-w-0 flex-1 py-0.5">
              <div className="flex flex-wrap gap-1.5"><StatusBadge b={b} /><PaymentBadge b={b} />{b.parking.is_mock && <MockBadge>Demo</MockBadge>}</div>
              <Link href={`/parking/${b.parking.id}`} className="mt-1 block font-semibold leading-snug hover:underline">{b.parking.title}</Link>
              <p className="text-sm text-muted-foreground">{b.parking.approx_area}</p>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-px border-t border-border bg-border text-sm">
            {[
              ["Reference", <span key="r" className="inline-flex items-center gap-1 font-mono">{b.reference}<button type="button" aria-label="Copy reference" onClick={() => navigator.clipboard?.writeText(b.reference).then(() => toast.success("Copied"))}><Copy className="size-3.5 text-muted-foreground" /></button></span>],
              ["Date", fmtLongDay(b.starts_at)],
              ["Parking time", `${fmtTime(b.starts_at)} – ${fmtTime(b.ends_at)}`],
              ["Duration", formatMinutes((Date.parse(b.ends_at) - Date.parse(b.starts_at)) / 60_000)],
              ["Vehicle", <span key="v" className="inline-flex items-center gap-1"><CarThumb vehicle={b.vehicle} className="-my-1 -ml-1 h-6 w-9" />{b.vehicle.make ? `${b.vehicle.make} ${b.vehicle.model ?? ""}` : VEHICLE_LABEL[b.vehicle.type]}</span>],
              ["Plate", maskPlate(b.vehicle.registration_number)],
            ].map(([k, v]) => <div key={String(k)} className="bg-card p-3"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5 font-medium">{v}</dd></div>)}
          </dl>
        </Card>

        {b.status === "pending_approval" && (
          <Notice title={`Waiting for ${b.owner.first_name} to accept`}>
            {paidRequest ? (
              <>
                You've paid. {b.owner.first_name} has until <strong>{b.hold_expires_at ? fmtTime(b.hold_expires_at) : fmtTime(b.starts_at)}</strong>
                {answer && answer.ms > 0 ? ` (${answer.h * 60 + answer.m}:${String(answer.s).padStart(2, "0")} left)` : ""} to accept. If they decline or don't answer, everything you paid comes back. This page updates by itself.
              </>
            ) : (
              "You'll pay once they accept. Requests not answered before your arrival time expire."
            )}
            {/* Owner-app spaces wait for the real owner app; the demo spaces have no owner, so mock mode can pretend. */}
            {isMockMode && (isOwnerAppSpace(b.parking.id)
              ? <p className="mt-2 text-muted-foreground">{b.owner.first_name} sees this request in the owner app.</p>
              : (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" loading={busy} onClick={() => simulate(true)}>Simulate owner accepting (mock)</Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => simulate(false)}>Simulate decline (mock)</Button>
                </div>
              ))}
          </Notice>
        )}
        {ownerSaidNo && (
          <Notice title={b.status === "expired" ? `No answer from ${b.owner.first_name}` : `${b.owner.first_name} couldn't host you`}>
            {b.refund_paise > 0
              ? <>Everything you paid ({formatINR(b.refund_paise)}{refundNote(b)}) {b.payment_status === "refund_pending" ? "is on its way back" : "has been refunded"}{b.payment?.provider === "razorpay" && !b.payment.test_mode ? ". Banks usually take 5 to 7 working days" : ""}. </>
              : "Nothing was charged. "}
            <Link href={`/parking/${b.parking.id}`} className="font-medium underline">Find another time</Link>
          </Notice>
        )}

        {b.access ? (
          <Card className="space-y-4 p-4">
            <h2 className="font-semibold">Getting there</h2>
            <div className="flex items-start gap-3"><MapPin className="mt-0.5 size-5 shrink-0 text-accent-text" /><p className="text-sm">{b.access.address}</p></div>
            {b.access.entrance_photo && (
              <figure className="overflow-hidden rounded-xl border">
                <ParkingPhoto photo={{ ...b.access.entrance_photo, alt: "" }} className="aspect-[16/9]" />
                <figcaption className="space-y-1 bg-muted px-3 py-2.5">
                  <span className="block text-sm font-medium">Where to park</span>
                  <span className="block text-sm text-muted-foreground">{b.access.entrance_photo.alt}</span>
                  <PhotoCredits photos={[b.access.entrance_photo]} className="block pt-0.5" />
                </figcaption>
              </figure>
            )}
            <div className="rounded-xl bg-muted p-3 text-sm"><p className="mb-1 flex items-center gap-1.5 font-medium"><KeyRound className="size-4" />Access instructions</p><p className="text-muted-foreground">{b.access.instructions}</p></div>
            <div className="grid grid-cols-2 gap-2">
              {nav && <Button asChild variant="outline"><a href={nav} target="_blank" rel="noreferrer"><Navigation />Navigate</a></Button>}
              {act.contactOwner && <Button variant="outline" onClick={() => setSheet("contact")}><MessageCircle />Message {b.owner.first_name}</Button>}
            </div>
            {b.status === "confirmed" && b.access.check_in_method !== "self" && (
              <p className="text-sm text-muted-foreground">Your check-in {b.access.check_in_method === "otp" ? "code" : "QR code"} appears when you check in.</p>
            )}
          </Card>
        ) : ["confirmed", "active"].includes(b.status) ? null : (
          b.status !== "cancelled" && b.status !== "expired" && <p className="flex items-center gap-2 px-1 text-sm text-muted-foreground"><MapPin className="size-4" />The exact address unlocks once the booking is confirmed.</p>
        )}

        <Card className="space-y-2 p-4 text-sm">
          <h2 className="pb-1 font-semibold">Payment</h2>
          <div className="flex justify-between"><span className="text-muted-foreground">Parking charges</span><span>{formatINR(b.parking_fee_paise)}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Platform fee</span><span>{formatINR(b.platform_fee_paise)}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Taxes</span><span>{formatINR(b.tax_paise)}</span></div>
          {b.extensions.map((e) => <div key={e.id} className="flex justify-between"><span className="text-muted-foreground">Extension to {fmtTime(e.new_ends_at)}</span><span>{formatINR(e.amount_paise)}</span></div>)}
          {b.additional_charges.map((c) => <div key={c.label} className="flex justify-between"><span className="text-muted-foreground">{c.label}</span><span>{formatINR(c.paise)}</span></div>)}
          <div className="flex justify-between border-t border-border pt-2 font-semibold"><span>Total</span><span>{formatINR(b.total_paise + b.extensions.reduce((a, e) => a + e.amount_paise, 0) + b.additional_charges.reduce((a, c) => a + c.paise, 0))}</span></div>
          {!!b.cashback_used_paise && <div className="flex justify-between text-accent-text"><span>ParkFee cash</span><span>−{formatINR(b.cashback_used_paise)}</span></div>}
          {!!b.cashback_used_paise && <div className="flex justify-between font-medium"><span>You paid</span><span>{formatINR(b.total_paise + b.extensions.reduce((a, e) => a + e.amount_paise, 0) + b.additional_charges.reduce((a, c) => a + c.paise, 0) - b.cashback_used_paise)}</span></div>}
          {b.refund_paise > 0 && <div className="flex justify-between text-accent-text"><span>Refund{refundNote(b)}{b.payment_status === "refund_pending" ? ", on its way" : ""}</span><span>−{formatINR(b.refund_paise)}</span></div>}
          {!!b.cashback_returned_paise && <p className="text-xs text-muted-foreground">{formatINR(b.cashback_returned_paise)} of the refund went back to your ParkFee cash.</p>}
          {paidVia(b.payment) && <div className="flex justify-between text-xs text-muted-foreground"><span>{paidVia(b.payment)}</span>{b.payment?.payment_id && <span className="font-mono">{b.payment.payment_id}</span>}</div>}
          <p className="pt-1 text-xs text-muted-foreground">{b.cancellation_policy.title} cancellation: {b.cancellation_policy.summary}</p>
        </Card>

        <div className="grid grid-cols-2 gap-2 pb-4">
          {act.receipt && <Button asChild variant="secondary"><Link href={`/bookings/${b.id}/receipt`}><Receipt />Receipt</Link></Button>}
          {act.report && <Button variant="secondary" onClick={() => setSheet("report")}><AlertTriangle />Report issue</Button>}
          {act.cancel && <Button variant="secondary" className="text-destructive" onClick={() => setSheet("cancel")}><XCircle />Cancel booking</Button>}
          {act.review && <Button asChild variant="secondary"><Link href={`/bookings/${b.id}/check-out`}>Rate your stay</Link></Button>}
        </div>
      </div>

      {(act.pay || act.checkIn || act.checkInOpensSoon || b.status === "active") && (
        <StickyBar>
          {act.pay ? (
            <><div className="flex-1"><p className="font-semibold">{formatINR(b.total_paise)}</p><p className="text-xs text-muted-foreground">Pay to confirm</p></div><Button size="lg" loading={busy || pay.busy} onClick={() => payNow(b)}>Pay now</Button></>
          ) : b.status === "active" ? (
            <Button block size="lg" onClick={() => router.push(`/bookings/${b.id}/active`)}><Timer />Open parking session</Button>
          ) : act.checkIn ? (
            <Button block size="lg" onClick={() => router.push(`/bookings/${b.id}/check-in`)}>{b.access?.check_in_method === "otp" ? "Check in with code" : b.access?.check_in_method === "qr" ? "Check in with QR" : "Check in"}</Button>
          ) : (
            <><div className="flex-1 text-sm"><p className="flex items-center gap-1.5 font-medium"><CalendarClock className="size-4" />Check-in opens {fmtDateTime(checkInOpensAt(b))}</p><p className="text-xs text-muted-foreground">30 minutes before your arrival time</p></div><Button size="lg" disabled>Check In</Button></>
          )}
        </StickyBar>
      )}

      <CancelSheet booking={b} open={sheet === "cancel"} onOpenChange={(o) => setSheet(o ? "cancel" : null)} onCancelled={q.setData} />
      <ReportIssueSheet booking={b} open={sheet === "report"} onOpenChange={(o) => setSheet(o ? "report" : null)} />
      <ContactOwnerSheet booking={b} open={sheet === "contact"} onOpenChange={(o) => setSheet(o ? "contact" : null)} />
      <MockPaymentSheet {...pay.mockSheet} />
    </div>
  );
}

/** How often a waiting request checks for the owner's answer. */
const ANSWER_POLL_MS = 4000;

function downloadIcs(b: Booking) {
  const url = URL.createObjectURL(new Blob([icsFor(b)], { type: "text/calendar" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `parkfee-${b.reference}.ics` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
