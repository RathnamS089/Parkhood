"use client";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { MessageCircle, Phone } from "lucide-react";
import { toast } from "sonner";
import { isMockMode } from "@shared/driver/config";
import { refundNote } from "@/driver/lib/payment-copy";
import { BOOKING_STATUS, PAYMENT_STATUS_LABEL } from "@shared/driver/lib/labels";
import { formatINR } from "@/driver/lib/money";
import { refundFor } from "@/driver/lib/rules";
import { splitRefund } from "@/driver/lib/rewards";
import { serverNow } from "@shared/driver/lib/time";
import { googleMapsDirectionsUrl } from "@shared/lib/directions";
import { bookingService, errorMessage, isOwnerAppSpace } from "@/driver/services";
import type { Booking, IssueReport } from "@shared/driver/types";
import { Badge, Button, Chip, Field, Select, Sheet, Textarea } from "./ui";

export function StatusBadge({ b }: { b: Pick<Booking, "status"> }) {
  const s = BOOKING_STATUS[b.status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
export function PaymentBadge({ b }: { b: Pick<Booking, "payment_status"> }) {
  return <Badge tone={b.payment_status === "captured" ? "success" : b.payment_status === "failed" ? "danger" : "neutral"}>{PAYMENT_STATUS_LABEL[b.payment_status]}</Badge>;
}

const issueSchema = z.object({
  category: z.enum(["access", "space_taken", "safety", "payment", "damage", "other"]),
  message: z.string().trim().min(10, "Tell us a little more (10+ characters).").max(1000),
});
const ISSUE_LABEL: Record<IssueReport["category"], string> = {
  access: "Can't get in", space_taken: "Space is occupied", safety: "Safety concern", payment: "Payment problem", damage: "Damage to my vehicle", other: "Something else",
};

export function ReportIssueSheet({ booking, open, onOpenChange }: { booking: Booking; open: boolean; onOpenChange: (o: boolean) => void }) {
  const form = useForm<z.infer<typeof issueSchema>>({ resolver: zodResolver(issueSchema), defaultValues: { category: "access", message: "" } });
  const onSubmit = form.handleSubmit(async (v) => {
    try {
      await bookingService.reportIssue({ booking_id: booking.id, ...v });
      toast.success("Issue reported", { description: isMockMode ? "Mock mode: support doesn't receive this." : "Support will contact you shortly." });
      form.reset();
      onOpenChange(false);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  });
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Report an issue" description={`Booking ${booking.reference}`} footer={<Button block size="lg" loading={form.formState.isSubmitting} onClick={onSubmit}>Send report</Button>}>
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="What's wrong?" htmlFor="issue-cat">
          <Select id="issue-cat" {...form.register("category")}>{Object.entries(ISSUE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        </Field>
        <Field label="Details" htmlFor="issue-msg" error={form.formState.errors.message?.message}>
          <Textarea id="issue-msg" aria-invalid={!!form.formState.errors.message} placeholder="What happened? Include anything that helps us sort it out." {...form.register("message")} />
        </Field>
        <p className="text-xs text-muted-foreground">If anyone is in danger, call 112 first.</p>
      </form>
    </Sheet>
  );
}

const QUICK = ["I'm on my way, about 10 minutes away.", "I've arrived at the gate.", "Running 15 minutes late, sorry.", "I've left the space. Thank you!"];

export function ContactOwnerSheet({ booking, open, onOpenChange }: { booking: Booking; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    try {
      await bookingService.messageOwner(booking.id, msg);
      toast.success(`Sent to ${booking.owner.first_name}`);
      setMsg("");
      onOpenChange(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={`Contact ${booking.owner.first_name}`} description="Messages go through ParkFee. Your number stays private."
      footer={<div className="flex gap-2"><Button variant="outline" disabled title={isMockMode ? "Calls connect through a masked number once the backend is live" : undefined}><Phone />Call</Button><Button className="flex-1" loading={busy} disabled={!msg.trim()} onClick={send}><MessageCircle />Send message</Button></div>}>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">{QUICK.map((q) => <Chip key={q} onClick={() => setMsg(q)}>{q}</Chip>)}</div>
        <Textarea aria-label="Message" value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Write a message" maxLength={500} />
        {isMockMode && <p className="text-xs text-muted-foreground">{isOwnerAppSpace(booking.parking.id) ? `${booking.owner.first_name} reads this in the owner app.` : "Mock mode: owners of demo spaces don't receive these messages."} Calling uses a masked number in the shared backend.</p>}
      </div>
    </Sheet>
  );
}

export function CancelSheet({ booking, open, onOpenChange, onCancelled }: { booking: Booking; open: boolean; onOpenChange: (o: boolean) => void; onCancelled: (b: Booking) => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const paid = booking.payment_status === "captured";
  // Withdrawing a paid request before the owner answers always gives everything back.
  const refund = !paid ? { paise: 0, full: true } : booking.status === "pending_approval" ? { paise: booking.total_paise, full: true } : refundFor(booking.cancellation_policy, booking, serverNow());
  const split = splitRefund(refund.paise, booking.total_paise, booking.cashback_used_paise ?? 0);
  async function cancel() {
    setBusy(true);
    try {
      const b = await bookingService.cancel(booking.id, reason);
      toast.success("Booking cancelled", { description: paid ? `Refund: ${formatINR(b.refund_paise)}${refundNote(b)}` : undefined });
      onOpenChange(false);
      onCancelled(b);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={booking.status === "pending_approval" ? "Withdraw this request?" : "Cancel this booking?"} footer={<div className="flex gap-2"><Button variant="outline" className="flex-1" onClick={() => onOpenChange(false)}>Keep booking</Button><Button variant="danger" className="flex-1" loading={busy} onClick={cancel}>Cancel booking</Button></div>}>
      <div className="space-y-4 text-sm">
        <div className="rounded-xl bg-muted p-3">
          {paid ? <p>You'll get back <strong>{formatINR(refund.paise)}</strong> of {formatINR(booking.total_paise)}{refund.full ? " (full refund)" : ""}.</p> : <p>You haven't paid, so nothing is charged.</p>}
          {booking.status === "pending_approval" ? <p className="mt-1 text-muted-foreground">The owner hasn't answered yet, so the cancellation policy doesn't apply.</p> : <p className="mt-1 text-muted-foreground">{booking.cancellation_policy.title}: {booking.cancellation_policy.summary}</p>}
          {split.to_cash > 0 && <p className="mt-1 text-muted-foreground">{formatINR(split.to_cash)} of it goes back to your ParkFee cash, the rest to how you paid.</p>}
          {paid && refund.paise > 0 && booking.payment?.provider === "razorpay" && (
            <p className="mt-1 text-muted-foreground">{booking.payment.test_mode ? "Refunded through Razorpay in test mode, so no real money moves." : "Refunded through Razorpay to how you paid. Banks usually take 5 to 7 working days."}</p>
          )}
        </div>
        <Field label="Reason (optional)" htmlFor="cancel-reason"><Textarea id="cancel-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Plans changed" maxLength={300} className="min-h-20" /></Field>
      </div>
    </Sheet>
  );
}

/** Google Maps directions to the exact spot, once the booking reveals it (two-wheelers get Google's two-wheeler routes). */
export const directionsUrl = (b: Booking) =>
  b.access ? googleMapsDirectionsUrl(b.access.location, { mode: b.vehicle.type === "two_wheeler" ? "two-wheeler" : "driving" }) : null;
