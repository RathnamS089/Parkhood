"use client";
import Link from "next/link";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion } from "framer-motion";
import { CheckCircle2, Home, Receipt } from "lucide-react";
import { toast } from "sonner";
import { isMockMode } from "@shared/driver/config";
import { useAsync } from "@/driver/hooks/use-async";
import { cashSummary } from "@/driver/lib/cash";
import { formatINR } from "@/driver/lib/money";
import { fmtTime, formatMinutes } from "@shared/driver/lib/time";
import { bookingService, errorMessage, reviewService } from "@/driver/services";
import { AppHeader } from "../shell";
import { Button, Card, ErrorState, Field, MockBadge, Skeleton, StarInput, Textarea } from "../ui";

export const reviewSchema = z.object({
  parking_rating: z.number().int().min(1, "Rate the parking").max(5),
  owner_rating: z.number().int().min(1, "Rate the owner").max(5),
  comment: z.string().trim().max(1000).optional(),
});

export function CheckOutScreen({ id }: { id: string }) {
  const q = useAsync(() => bookingService.get(id), [id]);
  const form = useForm<z.infer<typeof reviewSchema>>({ resolver: zodResolver(reviewSchema), defaultValues: { parking_rating: 0, owner_rating: 0, comment: "" } });
  const b = q.data;
  if (q.error) return <div><AppHeader title="Check-out" back="/bookings" /><div className="mx-auto max-w-3xl p-4"><ErrorState message={q.error} /></div></div>;
  if (!b) return <div><AppHeader title="Check-out" back="/bookings" /><div className="mx-auto max-w-md space-y-3 p-4"><Skeleton className="h-40" /><Skeleton className="h-40" /></div></div>;

  const actual = b.checked_in_at && b.checked_out_at ? (Date.parse(b.checked_out_at) - Date.parse(b.checked_in_at)) / 60_000 : null;
  const ext = b.extensions.reduce((a, e) => a + e.amount_paise, 0);
  const extra = b.additional_charges.reduce((a, c) => a + c.paise, 0);
  const final = b.total_paise + ext + extra;

  const submit = form.handleSubmit(async (v) => {
    try {
      await reviewService.submit({ booking_id: id, parking_rating: v.parking_rating, owner_rating: v.owner_rating, comment: v.comment || null });
      toast.success("Thanks for your review!");
      q.setData({ ...b, reviewed: true });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  });

  return (
    <div className="pb-10">
      <AppHeader title="Check-out" subtitle={`Ref ${b.reference}`} back="/bookings" />
      <div className="mx-auto max-w-md space-y-4 px-4 pt-5">
        <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} className="flex flex-col items-center gap-2 py-2 text-center">
          <CheckCircle2 className="size-12 text-accent-text" />
          <h2 className="text-xl font-semibold">{b.status === "completed" ? "Parking complete" : "Not checked out yet"}</h2>
          <p className="text-sm text-muted-foreground">{b.parking.title}</p>
        </motion.div>

        <Card className="space-y-2 p-4 text-sm">
          <div className="flex justify-between"><span className="text-muted-foreground">Status</span><span className="font-medium">{b.status === "completed" ? "Completed" : b.status}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Actual duration</span><span>{actual != null ? formatMinutes(actual) : "–"}</span></div>
          {b.checked_in_at && <div className="flex justify-between"><span className="text-muted-foreground">In / out</span><span>{fmtTime(b.checked_in_at)} – {b.checked_out_at ? fmtTime(b.checked_out_at) : "…"}</span></div>}
          <div className="flex justify-between border-t border-border pt-2"><span className="text-muted-foreground">Booking charges</span><span>{formatINR(b.total_paise)}</span></div>
          {b.extensions.map((e) => <div key={e.id} className="flex justify-between"><span className="text-muted-foreground">Extension to {fmtTime(e.new_ends_at)}</span><span>{formatINR(e.amount_paise)}</span></div>)}
          {b.additional_charges.length ? b.additional_charges.map((c) => <div key={c.label} className="flex justify-between"><span className="text-muted-foreground">{c.label}</span><span>{formatINR(c.paise)}</span></div>) : <div className="flex justify-between"><span className="text-muted-foreground">Additional charges</span><span>None</span></div>}
          <div className="flex justify-between border-t border-border pt-2 text-base font-semibold"><span>Cash to {b.owner.first_name}</span><span>{formatINR(final)}</span></div>
          <p className={b.cash.status === "received" ? "text-accent-text" : b.cash.status === "not_received" ? "text-destructive" : "text-muted-foreground"}>{cashSummary(b)}{b.cash.status === "due" ? `. ${b.owner.first_name} marks it received in the app.` : "."}</p>
          {isMockMode && <MockBadge>Simulated charges</MockBadge>}
        </Card>

        <Button asChild variant="outline" block><Link href={`/bookings/${id}/receipt`}><Receipt />View receipt</Link></Button>

        {b.status === "completed" && (b.reviewed ? (
          <Card className="p-4 text-center text-sm text-muted-foreground">Thanks, your review is in.</Card>
        ) : (
          <Card className="p-4">
            <form onSubmit={submit} className="space-y-4">
              <h2 className="font-semibold">How was it?</h2>
              <Field label="Rate the parking" error={form.formState.errors.parking_rating?.message}>
                <Controller control={form.control} name="parking_rating" render={({ field }) => <StarInput label="Parking rating" value={field.value} onChange={field.onChange} />} />
              </Field>
              <Field label={`Rate ${b.owner.first_name}, the owner`} error={form.formState.errors.owner_rating?.message}>
                <Controller control={form.control} name="owner_rating" render={({ field }) => <StarInput label="Owner rating" value={field.value} onChange={field.onChange} />} />
              </Field>
              <Field label="Review (optional)" htmlFor="review-comment"><Textarea id="review-comment" placeholder="What should other drivers know?" {...form.register("comment")} /></Field>
              <Button type="submit" block loading={form.formState.isSubmitting}>Submit review</Button>
            </form>
          </Card>
        ))}

        <Button asChild block size="lg" variant="secondary"><Link href="/"><Home />Back to home</Link></Button>
      </div>
    </div>
  );
}
