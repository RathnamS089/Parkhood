"use client";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { MessageCircle, Phone } from "lucide-react";
import { toast } from "sonner";
import { isMockMode } from "@shared/driver/config";
import { BOOKING_STATUS, CASH_STATUS } from "@shared/driver/lib/labels";
import { googleMapsDirectionsUrl } from "@shared/lib/directions";
import { bookingService, errorMessage, isHostedSpace } from "@/driver/services";
import type { Booking, IssueReport } from "@shared/driver/types";
import { Badge, Button, Chip, Field, Select, Sheet, Textarea } from "./ui";

export function StatusBadge({ b }: { b: Pick<Booking, "status"> }) {
  const s = BOOKING_STATUS[b.status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
/** Where the driver's cash stands: due on arrival, paid, or disputed. */
export function CashBadge({ b }: { b: Pick<Booking, "cash"> }) {
  if (b.cash.status === "none") return null;
  const s = CASH_STATUS[b.cash.status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

const issueSchema = z.object({
  category: z.enum(["access", "space_taken", "safety", "payment", "damage", "other"]),
  message: z.string().trim().min(10, "Tell us a little more (10+ characters).").max(1000),
});
const ISSUE_LABEL: Record<IssueReport["category"], string> = {
  access: "Can't get in", space_taken: "Space is occupied", safety: "Safety concern", payment: "Problem with the cash or price", damage: "Damage to my vehicle", other: "Something else",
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
        {isMockMode && <p className="text-xs text-muted-foreground">{isHostedSpace(booking.parking.id) ? `${booking.owner.first_name} reads this in Host mode.` : "Mock mode: owners of demo spaces don't receive these messages."} Calling uses a masked number in the shared backend.</p>}
      </div>
    </Sheet>
  );
}

export function CancelSheet({ booking, open, onOpenChange, onCancelled }: { booking: Booking; open: boolean; onOpenChange: (o: boolean) => void; onCancelled: (b: Booking) => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const request = booking.status === "pending_approval";
  async function cancel() {
    setBusy(true);
    try {
      const b = await bookingService.cancel(booking.id, reason);
      toast.success(request ? "Request withdrawn" : "Booking cancelled", { description: "Nothing was charged." });
      onOpenChange(false);
      onCancelled(b);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={request ? "Withdraw this request?" : "Cancel this booking?"} footer={<div className="flex gap-2"><Button variant="outline" className="flex-1" onClick={() => onOpenChange(false)}>Keep booking</Button><Button variant="danger" className="flex-1" loading={busy} onClick={cancel}>{request ? "Withdraw request" : "Cancel booking"}</Button></div>}>
      <div className="space-y-4 text-sm">
        <div className="rounded-xl bg-muted p-3">
          <p>You pay the owner in cash on arrival, so cancelling costs nothing.</p>
          <p className="mt-1 text-muted-foreground">{request ? `${booking.owner.first_name} hasn't answered yet.` : `${booking.owner.first_name} is told straight away and the slot opens up for other drivers.`}</p>
        </div>
        <Field label="Reason (optional)" htmlFor="cancel-reason"><Textarea id="cancel-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Plans changed" maxLength={300} className="min-h-20" /></Field>
      </div>
    </Sheet>
  );
}

/** Google Maps directions to the exact spot, once the booking reveals it (two-wheelers get Google's two-wheeler routes). */
export const directionsUrl = (b: Booking) =>
  b.access ? googleMapsDirectionsUrl(b.access.location, { mode: b.vehicle.type === "two_wheeler" ? "two-wheeler" : "driving" }) : null;
