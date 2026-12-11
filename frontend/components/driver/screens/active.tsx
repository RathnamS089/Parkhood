"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, LogOut, MapPin, MessageCircle, Navigation, Plus } from "lucide-react";
import { toast } from "sonner";
import { isMockMode } from "@shared/driver/config";
import { useAsync } from "@/driver/hooks/use-async";
import { useCountdown } from "@/driver/hooks/use-countdown";
import { formatINR } from "@/driver/lib/money";
import { fmtTime, formatMinutes } from "@shared/driver/lib/time";
import { availabilityService, bookingService, errorMessage, paymentService } from "@/driver/services";
import type { Booking } from "@shared/driver/types";
import type { ExtensionCheck } from "@/driver/services/availability";
import { cn } from "@/lib/utils";
import { ContactOwnerSheet, ReportIssueSheet, directionsUrl } from "../booking-bits";
import { MockPaymentSheet } from "../payment-sheet";
import { AppHeader } from "../shell";
import { usePay } from "../use-pay";
import { Button, Card, Chip, ErrorState, MockBadge, Sheet, Skeleton } from "../ui";
import { maskPlate } from "@shared/lib/plates";

function Ring({ fraction, overdue, children }: { fraction: number; overdue: boolean; children: React.ReactNode }) {
  const r = 108, c = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto size-64">
      <svg viewBox="0 0 240 240" className="size-full -rotate-90" aria-hidden>
        <circle cx="120" cy="120" r={r} fill="none" stroke="var(--muted)" strokeWidth="12" />
        <motion.circle cx="120" cy="120" r={r} fill="none" stroke={overdue ? "var(--destructive)" : "var(--primary)"} strokeWidth="12" strokeLinecap="round" strokeDasharray={c} animate={{ strokeDashoffset: c * (1 - Math.max(0, Math.min(1, fraction))) }} transition={{ duration: 0.6 }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

export function ActiveScreen({ id }: { id: string }) {
  const router = useRouter();
  const q = useAsync(() => bookingService.get(id), [id]);
  const b = q.data;
  const cd = useCountdown(b?.ends_at);
  const [sheet, setSheet] = useState<null | "extend" | "checkout" | "contact" | "report">(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (b && b.status !== "active") router.replace(b.status === "completed" ? `/bookings/${id}/check-out` : `/bookings/${id}`); }, [b, id, router]);

  if (q.error) return <div><AppHeader title="Parked" back="/bookings" /><div className="mx-auto max-w-3xl p-4"><ErrorState message={q.error} onRetry={() => q.reload()} /></div></div>;
  if (!b || !cd) return <div><AppHeader title="Parked" back="/bookings" /><div className="mx-auto max-w-md p-4"><Skeleton className="mx-auto size-64 rounded-full" /></div></div>;
  const startMs = Date.parse(b.checked_in_at ?? b.starts_at), endMs = Date.parse(b.ends_at);
  const fraction = (endMs - cd.now) / (endMs - startMs);
  const nav = directionsUrl(b);

  async function checkOut() {
    setBusy(true);
    try {
      await bookingService.checkOut(id);
      router.replace(`/bookings/${id}/check-out`);
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <div>
      <AppHeader title="Parked now" subtitle={`Ref ${b.reference}`} back="/bookings" actions={isMockMode ? <MockBadge>Mock</MockBadge> : undefined} />
      <div className="mx-auto max-w-md space-y-5 px-4 pt-6">
        <Ring fraction={fraction} overdue={cd.overdue}>
          <p className="text-sm text-muted-foreground">{cd.overdue ? "Overdue by" : "Time remaining"}</p>
          <p className={cn("font-mono text-4xl font-semibold tabular-nums", cd.overdue && "text-destructive")} role="timer" aria-live="off">{cd.overdue ? cd.label.slice(1) : cd.label}</p>
          <p className="mt-1 text-sm text-muted-foreground">Leave by {fmtTime(b.ends_at)}</p>
        </Ring>
        {cd.overdue && <p role="alert" className="rounded-xl bg-red-50 p-3 text-center text-sm text-red-800 dark:bg-red-950/50 dark:text-red-200">You're past your departure time. Extra time is charged after a 10-minute grace period. Extend or check out now.</p>}

        <Card className="grid grid-cols-3 divide-x divide-border text-center text-sm">
          <div className="p-3"><p className="text-xs text-muted-foreground">Started</p><p className="font-semibold">{fmtTime(startMs)}</p></div>
          <div className="p-3"><p className="text-xs text-muted-foreground">Departure</p><p className="font-semibold">{fmtTime(b.ends_at)}</p></div>
          <div className="p-3"><p className="text-xs text-muted-foreground">Remaining</p><p className="font-semibold">{cd.overdue ? "0m" : formatMinutes(cd.ms / 60_000)}</p></div>
        </Card>

        <Card className="space-y-2 p-4 text-sm">
          <p className="font-semibold">{b.parking.title}</p>
          {b.access && <p className="flex items-start gap-2 text-muted-foreground"><MapPin className="mt-0.5 size-4 shrink-0" />{b.access.address}</p>}
          <p className="text-muted-foreground">{maskPlate(b.vehicle.registration_number)} · Booked {fmtTime(b.starts_at)} – {fmtTime(b.ends_at)}{b.extensions.length ? ` · extended ${b.extensions.length}×` : ""}</p>
          <Link href={`/bookings/${b.id}`} className="inline-block font-medium text-accent-text">Booking details</Link>
        </Card>

        <div className="grid grid-cols-2 gap-2">
          <Button size="lg" variant="secondary" onClick={() => setSheet("extend")}><Plus />Extend</Button>
          <Button size="lg" onClick={() => setSheet("checkout")}><LogOut />Check out</Button>
          {nav && <Button variant="outline" asChild><a href={nav} target="_blank" rel="noreferrer"><Navigation />Navigate</a></Button>}
          <Button variant="outline" onClick={() => setSheet("contact")}><MessageCircle />Contact owner</Button>
          <Button variant="ghost" className="col-span-2 text-muted-foreground" onClick={() => setSheet("report")}><AlertTriangle />Report an issue</Button>
        </div>
      </div>

      <ExtendSheet booking={b} open={sheet === "extend"} onOpenChange={(o) => setSheet(o ? "extend" : null)} onExtended={(nb) => { q.setData(nb); setSheet(null); }} />
      <Sheet open={sheet === "checkout"} onOpenChange={(o) => setSheet(o ? "checkout" : null)} title="Check out now?" description="Make sure your vehicle has left the space." footer={<div className="flex gap-2"><Button variant="outline" className="flex-1" onClick={() => setSheet(null)}>Not yet</Button><Button className="flex-1" loading={busy} onClick={checkOut}>Check out</Button></div>}>
        <p className="text-sm text-muted-foreground">{cd.overdue ? "Overstay charges may apply after the grace period." : `You still have ${formatMinutes(cd.ms / 60_000)} booked. Leaving early isn't refunded.`}</p>
      </Sheet>
      <ContactOwnerSheet booking={b} open={sheet === "contact"} onOpenChange={(o) => setSheet(o ? "contact" : null)} />
      <ReportIssueSheet booking={b} open={sheet === "report"} onOpenChange={(o) => setSheet(o ? "report" : null)} />
    </div>
  );
}

const STEPS = [30, 60, 120, 180];

/** Extension: the backend checks availability first; only then is payment taken and the new time confirmed. */
export function ExtendSheet({ booking, open, onOpenChange, onExtended }: { booking: Booking; open: boolean; onOpenChange: (o: boolean) => void; onExtended: (b: Booking) => void }) {
  const [mins, setMins] = useState(60);
  const [check, setCheck] = useState<ExtensionCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const newEnd = new Date(Date.parse(booking.ends_at) + mins * 60_000).toISOString();
  const pay = usePay((b) => { toast.success(`Extended until ${fmtTime(b.ends_at)}`); onExtended(b); });

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state from loaded data / props
    setChecking(true);
    setCheck(null);
    availabilityService.checkExtension(booking.id, newEnd).then(setCheck).catch((e) => setCheck({ ok: false, reason: errorMessage(e), quote: null, latest_possible_end: null })).finally(() => setChecking(false));
  }, [open, booking.id, newEnd]);

  async function confirm() {
    setBusy(true);
    try {
      await pay.start(await paymentService.createOrder(booking.id, "extension", newEnd));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Sheet open={open && !pay.mockSheet.open} onOpenChange={onOpenChange} title="Extend parking" description={`Currently until ${fmtTime(booking.ends_at)}`}
        footer={<Button block size="lg" loading={busy || checking} disabled={!check?.ok} onClick={confirm}>{check?.quote ? `Pay ${formatINR(check.quote.total_paise)} and extend` : "Extend"}</Button>}>
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">{STEPS.map((m) => <Chip key={m} active={mins === m} onClick={() => setMins(m)}>+{formatMinutes(m)}</Chip>)}</div>
          <p className="text-sm">New departure: <strong>{fmtTime(newEnd)}</strong></p>
          <div aria-live="polite" className="min-h-12 text-sm">
            {checking ? <p className="text-muted-foreground">Checking the space is free…</p> : check?.ok ? (
              <p className="text-accent-text">Available. {check.quote && `${formatINR(check.quote.parking_fee_paise)} parking + ${formatINR(check.quote.platform_fee_paise + check.quote.tax_paise)} fees.`}</p>
            ) : check ? (
              <p className="text-destructive">{check.reason}{check.latest_possible_end ? ` You can extend until ${fmtTime(check.latest_possible_end)}.` : " The space isn't free after your booking."}</p>
            ) : null}
          </div>
        </div>
      </Sheet>
      <MockPaymentSheet {...pay.mockSheet} />
    </>
  );
}
