"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { OwnerBooking } from "@shared/owner/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/misc";
import { formatINR } from "@/lib/utils";
import { ownerApi } from "./owner-api";

const POLL_MS = 5000;
const time = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso));
const clock = (iso: string) => new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso));

/**
 * Paid requests waiting for this host: accept (booked) or decline (the driver
 * gets everything back). Unanswered requests expire at their answer-by time,
 * and the server refunds them. Checks for new requests every few seconds.
 */
export function BookingRequests() {
  const [requests, setRequests] = useState<OwnerBooking[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let live = true;
    const load = () => ownerApi<OwnerBooking[]>("/bookings").then((all) => {
      if (live) setRequests(all.filter((b) => b.status === "pending_approval").sort((a, b) => Date.parse(a.answerBy ?? a.startsAt) - Date.parse(b.answerBy ?? b.startsAt)));
    }, () => { /* keep what we had; the next poll tries again */ });
    void load();
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, POLL_MS);
    return () => { live = false; clearInterval(t); };
  }, [refresh]);

  async function answer(b: OwnerBooking, accept: boolean) {
    setBusy(b.id);
    try {
      await ownerApi(`/bookings/${b.id}/actions`, { action: accept ? "approve" : "reject" });
      toast.success(accept ? `Accepted. ${b.customer.name} is booked.` : `Declined. ${b.customer.name} gets a full refund.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong. Try again.");
    } finally {
      setBusy(null);
      setRefresh((n) => n + 1);
    }
  }

  if (!requests?.length) return null;
  return (
    <Card className="mb-6 space-y-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="font-medium">Booking requests</p>
        <Badge tone="warning">{requests.length} waiting</Badge>
      </div>
      <ul className="divide-y divide-border">
        {requests.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="font-medium">{b.customer.name} · {b.listingTitle}</p>
              <p className="text-sm text-muted-foreground">
                {time(b.startsAt)} to {clock(b.endsAt)} · {b.vehicle.model} {b.vehicle.plate_masked ?? ""} · {formatINR(b.expectedPaise)} to you
              </p>
              <p className="text-sm text-muted-foreground">Paid. Accept by {clock(b.answerBy ?? b.startsAt)} or the driver is refunded in full.</p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void answer(b, false)}>Decline</Button>
              <Button size="sm" loading={busy === b.id} disabled={busy !== null} onClick={() => void answer(b, true)}>Accept</Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
