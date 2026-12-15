"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { motion } from "framer-motion";
import { Banknote, DoorOpen, KeyRound, MapPin, QrCode } from "lucide-react";
import { toast } from "sonner";
import { isMockMode } from "@shared/driver/config";
import { useAsync } from "@/driver/hooks/use-async";
import { formatINR } from "@/driver/lib/money";
import { bookingActions, checkInOpensAt } from "@/driver/lib/rules";
import { fmtDateTime, fmtTime, serverNow } from "@shared/driver/lib/time";
import { bookingService, errorMessage } from "@/driver/services";
import { AppHeader } from "../shell";
import { Button, Card, ErrorState, MockBadge, Notice, Skeleton, StickyBar } from "../ui";

export function CheckInScreen({ id }: { id: string }) {
  const router = useRouter();
  const q = useAsync(() => bookingService.get(id), [id]);
  const [busy, setBusy] = useState(false);
  const b = q.data;
  if (q.error) return <div><AppHeader title="Check in" back={`/bookings/${id}`} /><div className="mx-auto max-w-3xl p-4"><ErrorState message={q.error} /></div></div>;
  if (!b) return <div><AppHeader title="Check in" back={`/bookings/${id}`} /><div className="mx-auto max-w-3xl p-4"><Skeleton className="h-80" /></div></div>;
  if (b.status === "active") { router.replace(`/bookings/${id}/active`); return null; }
  const act = bookingActions(b, serverNow());
  const method = b.access?.check_in_method ?? "self";
  const arrivedNote = `${b.owner.first_name} has been told you've arrived. Pay them ${formatINR(b.cash.amount_paise)} in cash.`;

  async function checkIn() {
    setBusy(true);
    try {
      await bookingService.checkIn(id, { method });
      toast.success("Checked in. Enjoy your stay!", { description: arrivedNote });
      router.replace(`/bookings/${id}/active`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <AppHeader title="Check in" subtitle={b.parking.title} back={`/bookings/${id}`} />
      <div className="mx-auto max-w-md space-y-4 px-4 pt-6">
        {!act.checkIn && <Notice tone="warning" title={b.status === "confirmed" ? `Check-in opens ${fmtDateTime(checkInOpensAt(b))}` : "This booking can't be checked in"}>{b.status === "confirmed" ? "Come back 30 minutes before your arrival time." : "Only confirmed bookings can check in."}</Notice>}
        <Card className="space-y-5 p-6 text-center">
          {method === "otp" && b.access?.otp && (
            <>
              <KeyRound className="mx-auto size-8 text-accent-text" />
              <div><p className="font-semibold">Show this code to {b.owner.first_name}</p><p className="text-sm text-muted-foreground">They check it before opening the gate.</p></div>
              <motion.p initial={{ letterSpacing: "0.1em", opacity: 0 }} animate={{ letterSpacing: "0.35em", opacity: 1 }} className="font-mono text-4xl font-semibold" aria-label={`Check-in code ${b.access.otp.split("").join(" ")}`}>{b.access.otp}</motion.p>
            </>
          )}
          {method === "qr" && b.access?.qr_payload && (
            <>
              <QrCode className="mx-auto size-8 text-accent-text" />
              <div><p className="font-semibold">Show this QR code at the gate</p><p className="text-sm text-muted-foreground">Security scans it to let you in.</p></div>
              <div className="mx-auto w-fit rounded-2xl bg-white p-4"><QRCodeSVG value={b.access.qr_payload} size={196} level="M" /></div>
              <p className="font-mono text-xs text-muted-foreground">{b.reference}</p>
            </>
          )}
          {method === "self" && (
            <>
              <DoorOpen className="mx-auto size-8 text-accent-text" />
              <div><p className="font-semibold">Self check-in</p><p className="text-sm text-muted-foreground">Follow the steps, park, then tap Check in. {b.owner.first_name} is told you've arrived and comes to collect the cash.</p></div>
            </>
          )}
          {isMockMode && <MockBadge className="mx-auto">Mock code · not a real gate pass</MockBadge>}
        </Card>
        {b.cash.status === "due" && (
          <Card className="flex items-start gap-3 border-accent/40 bg-accent-soft p-4" data-testid="check-in-cash">
            <Banknote className="mt-0.5 size-6 shrink-0 text-accent-text" />
            <div className="text-sm">
              <p className="text-base font-semibold">Pay {b.owner.first_name} {formatINR(b.cash.amount_paise)} in cash</p>
              <p className="text-muted-foreground">When you check in, {b.owner.first_name} gets a notification that you've arrived and collects the cash. Nothing is paid in the app.</p>
            </div>
          </Card>
        )}
        {b.access && (
          <Card className="space-y-2 p-4 text-sm">
            <p className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 shrink-0 text-accent-text" />{b.access.address}</p>
            <p className="text-muted-foreground">{b.access.instructions}</p>
            <p className="text-muted-foreground">Booked {fmtTime(b.starts_at)} – {fmtTime(b.ends_at)}</p>
          </Card>
        )}
      </div>
      <StickyBar>
        <Button block size="lg" loading={busy} disabled={!act.checkIn} onClick={checkIn}>{method === "self" ? "I've parked · Check in" : "Gate opened · Check in"}</Button>
      </StickyBar>
    </div>
  );
}
