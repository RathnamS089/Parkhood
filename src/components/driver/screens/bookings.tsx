"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CalendarDays, ChevronRight, LogIn, LogOut, Navigation, Plus, Receipt, Timer, XCircle } from "lucide-react";
import { useAsync } from "@/driver/hooks/use-async";
import { BOOKING_TABS, type BookingTab } from "@/driver/lib/labels";
import { formatINR } from "@/driver/lib/money";
import { bookingActions } from "@/driver/lib/rules";
import { fmtTime, istParts, relativeDay, serverNow } from "@/driver/lib/time";
import { bookingService } from "@/driver/services";
import type { Booking } from "@/driver/types";
import { CancelSheet, ReportIssueSheet, StatusBadge, directionsUrl } from "../booking-bits";
import { ParkingPhoto } from "../parking-photo";
import { AppHeader, Page } from "../shell";
import { Button, Card, EmptyState, ErrorState, Skeleton, Tabs } from "../ui";
import { ExtendSheet } from "./active";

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

  return (
    <div>
      <AppHeader title="My bookings" />
      <Page className="space-y-4 pt-3">
        <Tabs value={tab} onValueChange={(v) => router.replace(v === "upcoming" ? "/bookings" : `/bookings?tab=${v}`, { scroll: false })}
          items={(Object.keys(TAB_LABEL) as BookingTab[]).map((k) => ({ value: k, label: TAB_LABEL[k], count: k === "active" || k === "upcoming" ? groups[k].length : undefined }))} />
        {q.error ? <ErrorState message={q.error} onRetry={() => q.reload()} /> : q.loading ? (
          <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-36" />)}</div>
        ) : list.length === 0 ? (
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
          <p className="text-sm text-muted-foreground">{b.vehicle.registration_number} · {formatINR(b.total_paise)}</p>
        </div>
        <ChevronRight className="size-5 self-center text-muted-foreground" />
      </Link>
      <div className="no-scrollbar flex gap-2 overflow-x-auto border-t border-border px-3 py-2.5">
        <Button size="sm" variant="ghost" asChild><Link href={`/bookings/${b.id}`}>View details</Link></Button>
        {act.pay && <Button size="sm" asChild><Link href={`/checkout?booking=${b.id}`}>Pay now</Link></Button>}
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
