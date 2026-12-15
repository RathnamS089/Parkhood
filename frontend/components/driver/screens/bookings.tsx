"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CalendarDays, ChevronRight, Hourglass, LogIn, LogOut, Navigation, Plus, Receipt, Timer, XCircle } from "lucide-react";
import { toast } from "sonner";
import { isMockMode } from "@shared/driver/config";
import { useCountdown } from "@/driver/hooks/use-countdown";
import { useAsync } from "@/driver/hooks/use-async";
import { BOOKING_TABS, type BookingTab } from "@shared/driver/lib/labels";
import { cashSummary } from "@/driver/lib/cash";
import { formatINR } from "@/driver/lib/money";
import { bookingActions } from "@/driver/lib/rules";
import { fmtTime, istParts, relativeDay, serverNow } from "@shared/driver/lib/time";
import { bookingService, errorMessage, mockWaitlist, waitlistService } from "@/driver/services";
import type { Booking, WaitlistEntry } from "@shared/driver/types";
import { CancelSheet, ReportIssueSheet, StatusBadge, directionsUrl } from "../booking-bits";
import { ParkingPhoto } from "../parking-photo";
import { AppHeader, Page } from "../shell";
import { Badge, Button, Card, EmptyState, ErrorState, Skeleton, Tabs } from "../ui";
import { ExtendSheet } from "./active";
import { maskPlate } from "@shared/lib/plates";

const TAB_LABEL: Record<BookingTab, string> = { upcoming: "Upcoming", active: "Active", completed: "Completed", cancelled: "Cancelled" };

export function BookingsScreen() {
  const router = useRouter();
  const sp = useSearchParams();
  const tab = (sp.get("tab") as BookingTab) in BOOKING_TABS ? (sp.get("tab") as BookingTab) : "upcoming";
  const q = useAsync(() => bookingService.list(), []);
  const [sheet, setSheet] = useState<{ kind: "cancel" | "report" | "extend"; b: Booking } | null>(null);
  const groups = useMemo(() => {
    const out = { upcoming: [] as Booking[], active: [] as Booking[], completed: [] as Booking[], cancelled: [] as Booking[] };
    for (const b of q.data ?? []) for (const [k, s] of Object.entries(BOOKING_TABS) as [BookingTab, readonly string[]][]) if (s.includes(b.status)) out[k].push(b);
    out.upcoming.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
    return out;
  }, [q.data]);
  const list = groups[tab];
  const queue = useAsync(() => waitlistService.list(), []);
  const live = (queue.data ?? []).filter((w) => w.status === "waiting" || w.status === "offered");

  return (
    <div>
      <AppHeader title="My bookings" />
      <Page className="space-y-4 pt-3">
        <Tabs value={tab} onValueChange={(v) => router.replace(v === "upcoming" ? "/bookings" : `/bookings?tab=${v}`, { scroll: false })}
          items={(Object.keys(TAB_LABEL) as BookingTab[]).map((k) => ({ value: k, label: TAB_LABEL[k], count: k === "active" || k === "upcoming" ? groups[k].length : undefined }))} />
        {tab === "upcoming" && live.length > 0 && (
          <section className="space-y-2" aria-labelledby="queue-h">
            <h2 id="queue-h" className="flex items-center gap-2 text-sm font-semibold"><Hourglass className="size-4" />Waiting queue</h2>
            <ul className="space-y-2">{live.map((w) => <li key={w.id}><QueueRow w={w} onChange={() => { queue.reload(true); q.reload(true); }} /></li>)}</ul>
          </section>
        )}
        {q.error ? <ErrorState message={q.error} onRetry={() => q.reload()} /> : q.loading ? (
          <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-36" />)}</div>
        ) : list.length === 0 && !(tab === "upcoming" && live.length) ? (
          <EmptyState icon={<CalendarDays />} title={`No ${TAB_LABEL[tab].toLowerCase()} bookings`} description={tab === "upcoming" ? "Find a driveway near where you're going." : undefined} action={tab === "upcoming" ? <Button asChild><Link href="/">Find parking</Link></Button> : undefined} />
        ) : (
          <ul className="space-y-3">
            <AnimatePresence initial={false}>
              {list.map((b) => (
                <motion.li key={b.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  <BookingRow b={b} onSheet={(kind) => setSheet({ kind, b })} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </Page>
      {sheet && (
        <>
          <CancelSheet booking={sheet.b} open={sheet.kind === "cancel"} onOpenChange={(o) => !o && setSheet(null)} onCancelled={() => q.reload(true)} />
          <ReportIssueSheet booking={sheet.b} open={sheet.kind === "report"} onOpenChange={(o) => !o && setSheet(null)} />
          <ExtendSheet booking={sheet.b} open={sheet.kind === "extend"} onOpenChange={(o) => !o && setSheet(null)} onExtended={() => { setSheet(null); q.reload(true); }} />
        </>
      )}
    </div>
  );
}

function BookingRow({ b, onSheet }: { b: Booking; onSheet: (k: "cancel" | "report" | "extend") => void }) {
  const act = bookingActions(b, serverNow());
  const nav = directionsUrl(b);
  return (
    <Card className="overflow-hidden">
      <Link href={b.status === "active" ? `/bookings/${b.id}/active` : `/bookings/${b.id}`} className="flex gap-3 p-3 hover:bg-muted/40">
        <div className="size-20 shrink-0 overflow-hidden rounded-xl bg-muted"><ParkingPhoto photo={b.parking.cover_photo} /></div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2"><StatusBadge b={b} /><span className="font-mono text-xs text-muted-foreground">{b.reference}</span></div>
          <p className="mt-1 truncate font-semibold">{b.parking.title}</p>
          <p className="text-sm text-muted-foreground">{relativeDay(istParts(b.starts_at).date)} · {fmtTime(b.starts_at)} – {fmtTime(b.ends_at)}</p>
          <p className="text-sm text-muted-foreground">{maskPlate(b.vehicle.registration_number)} · {b.cash.status === "none" ? formatINR(b.total_paise) : cashSummary(b)}</p>
        </div>
        <ChevronRight className="size-5 self-center text-muted-foreground" />
      </Link>
      <div className="no-scrollbar flex gap-2 overflow-x-auto border-t border-border px-3 py-2.5">
        <Button size="sm" variant="ghost" asChild><Link href={`/bookings/${b.id}`}>View details</Link></Button>
        {act.checkIn && <Button size="sm" asChild><Link href={`/bookings/${b.id}/check-in`}><LogIn />Check in</Link></Button>}
        {b.status === "active" && <Button size="sm" asChild><Link href={`/bookings/${b.id}/active`}><Timer />Open</Link></Button>}
        {act.navigate && nav && <Button size="sm" variant="secondary" asChild><a href={nav} target="_blank" rel="noreferrer"><Navigation />Navigate</a></Button>}
        {act.extend && <Button size="sm" variant="secondary" onClick={() => onSheet("extend")}><Plus />Extend</Button>}
        {act.checkOut && <Button size="sm" variant="secondary" asChild><Link href={`/bookings/${b.id}/active`}><LogOut />Check out</Link></Button>}
        {act.cancel && <Button size="sm" variant="secondary" onClick={() => onSheet("cancel")}><XCircle />Cancel</Button>}
        {(b.status === "completed" || b.status === "cancelled") && <Button size="sm" variant="secondary" asChild><Link href={`/bookings/${b.id}/receipt`}><Receipt />Receipt</Link></Button>}
        {act.review && <Button size="sm" variant="secondary" asChild><Link href={`/bookings/${b.id}/check-out`}>Rate</Link></Button>}
        {act.report && <Button size="sm" variant="ghost" onClick={() => onSheet("report")}><AlertTriangle />Report</Button>}
      </div>
    </Card>
  );
}

function QueueRow({ w, onChange }: { w: WaitlistEntry; onChange: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const left = useCountdown(w.offer_expires_at);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    try { await fn(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  }
  return (
    <Card className="space-y-2 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-semibold">{w.parking.title}</p>
          <p className="text-sm text-muted-foreground">{relativeDay(istParts(w.starts_at).date)} · {fmtTime(w.starts_at)} – {fmtTime(w.ends_at)}</p>
        </div>
        {w.status === "offered" ? <Badge tone="success">Slot free for you</Badge> : <Badge tone="warning">#{w.position} in queue</Badge>}
      </div>
      {w.status === "offered" && left && left.ms > 0 && <p role="timer" className="text-sm font-medium text-accent-text">Accept within {left.m}:{String(left.s).padStart(2, "0")} or it goes to the next driver.</p>}
      <div className="flex flex-wrap gap-2">
        {w.status === "offered" && (
          <Button size="sm" loading={busy} onClick={() => run(async () => { const b = await waitlistService.accept(w.id); toast.success("Booked", { description: `Pay ${b.owner.first_name} ${formatINR(b.cash.amount_paise)} in cash when you arrive.` }); router.push(`/bookings/${b.id}?confirmed=1`); })}>Accept and book</Button>
        )}
        {w.status === "waiting" && isMockMode && (
          <Button size="sm" variant="outline" loading={busy} onClick={() => run(async () => { await mockWaitlist.simulateRelease(w.id); toast("Simulated: the driver didn't show up"); onChange(); })}>Simulate no-show (mock)</Button>
        )}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(async () => { await waitlistService.leave(w.id); toast("Left the queue"); onChange(); })}>Leave queue</Button>
      </div>
    </Card>
  );
}
