"use client";
import { useEffect } from "react";
import { useAsync } from "@/driver/hooks/use-async";
import { countdown, fmtDateTime, fmtTime, relativeDay } from "@shared/driver/lib/time";
import { adminService } from "@/admin/service";
import type { AdminBooking, LiveLine } from "@shared/admin/types";
import { Card, ErrorState, Skeleton } from "@/components/driver/ui";
import { AdminHeader, StatusBadge, inr, useNow } from "../bits";

const REFRESH_MS = 2000;
const mins = (s: number) => (s >= 60 ? `${Math.round(s / 60)} min` : `${s} s`);

/** Read-only: booking lines, holds being paid for, who is parked and who arrives next. Refreshes every 2 seconds. */
export function AdminLiveScreen() {
  const live = useAsync(() => adminService.live(), []);
  const now = useNow();
  const { reload } = live;
  useEffect(() => {
    const t = setInterval(() => void reload(true), REFRESH_MS);
    return () => clearInterval(t);
  }, [reload]);
  const d = live.data;

  return (
    <>
      <AdminHeader title="Live" subtitle={<span className="inline-flex items-center gap-2"><span aria-hidden className="pf-live-dot inline-block size-2 rounded-full bg-[var(--slot-selected)] text-[var(--slot-selected)]" />Read-only. Updates every 2 seconds.</span>} />
      {live.error && !d ? <ErrorState message={live.error} onRetry={() => void live.reload()} /> : !d ? <Skeleton className="h-80 w-full" /> : (
        <div className="space-y-8">
          <section aria-labelledby="lines">
            <h2 id="lines" className="mb-1 text-[20px] font-semibold tracking-[-0.015em]">Booking lines</h2>
            <p className="mb-3 text-sm text-muted-foreground">When a space is busy, drivers wait in a line for it and choose a few at a time, each with a turn to pick their hours.</p>
            {d.lines.length === 0 ? (
              <Card className="px-5 py-8 text-center text-sm text-muted-foreground">No one is choosing a time right now. Lines appear when drivers open a busy space's timeline.</Card>
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">{d.lines.map((l) => <LineCard key={`${l.parking_id}:${l.date}`} l={l} now={now} />)}</div>
            )}
          </section>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <BookingList title="Requests waiting for a host" empty="No requests waiting right now." rows={d.requests} now={now} kind="request" />
            <BookingList title="Parked now" empty="No one is parked right now." rows={d.parked} now={now} kind="parked" />
            <BookingList title="Arriving in the next 24 hours" empty="No arrivals in the next 24 hours." rows={d.upcoming} now={now} kind="upcoming" />
          </div>
        </div>
      )}
    </>
  );
}

function LineCard({ l, now }: { l: LiveLine; now: number }) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-semibold">{l.listing_title}</h3>
          <p className="text-sm text-muted-foreground">{relativeDay(l.date)} · {l.capacity} choose at a time · {mins(l.turn_seconds)} turns · {mins(l.hold_seconds)} holds</p>
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-4 gap-2 text-center">
        {([["Waiting", l.waiting], ["Choosing", l.choosing], ["On hold", l.holding], ["Booked", l.booked_today]] as const).map(([k, v]) => (
          <div key={k} className="rounded-xl bg-field px-2 py-2.5">
            <dd className="text-[22px] font-semibold tabular-nums">{v}</dd>
            <dt className="text-xs text-muted-foreground">{k}</dt>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[13px] text-muted-foreground">{l.arrivals} joined today · longest line {l.peak_waiting}{l.avg_wait_seconds != null ? ` · average wait ${mins(l.avg_wait_seconds)}` : ""}</p>
      {l.holds.length > 0 && (
        <ul className="mt-3 divide-y divide-border border-t border-border">
          {l.holds.map((h) => {
            const cd = countdown(h.expires_at, now);
            return (
              <li key={h.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span>{fmtTime(h.starts_at)}–{fmtTime(h.ends_at)} <span className="text-muted-foreground">· {h.label}</span></span>
                <span className="tabular-nums text-amber-700 dark:text-amber-300">{cd.overdue ? "ending" : `${cd.m}:${String(cd.s).padStart(2, "0")} left`}</span>
              </li>
            );
          })}
        </ul>
      )}
      {l.events.length > 0 && (
        <ol className="mt-3 space-y-1 border-t border-border pt-3 text-[13px] text-muted-foreground" aria-label="Recent">
          {l.events.slice(0, 4).map((e, i) => <li key={`${e.at}-${i}`}><span className="tabular-nums">{fmtTime(e.at)}</span> · {e.text}</li>)}
        </ol>
      )}
    </Card>
  );
}

function BookingList({ title, empty, rows, now, kind }: { title: string; empty: string; rows: AdminBooking[]; now: number; kind: "request" | "parked" | "upcoming" }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-3 text-[17px] font-semibold">{title} <span className="text-muted-foreground tabular-nums">{rows.length}</span></h2>
      <Card className="divide-y divide-border">
        {rows.length === 0 ? <p className="px-4 py-6 text-center text-sm text-muted-foreground">{empty}</p> : rows.slice(0, 12).map((b) => {
          const until = kind === "request" ? b.hold_expires_at : kind === "parked" ? b.ends_at : b.starts_at;
          const cd = until ? countdown(until, now) : null;
          return (
            <div key={b.id} className="px-4 py-3 text-sm">
              <div className="flex items-center justify-between gap-2"><span className="truncate font-medium">{b.listing_title}</span><StatusBadge status={b.status} /></div>
              <div className="mt-0.5 flex items-center justify-between gap-2 text-muted-foreground">
                <span className="truncate">{b.reference} · {b.driver_name} · {fmtDateTime(b.starts_at)}–{fmtTime(b.ends_at)}</span>
                {cd && <span className="shrink-0 tabular-nums">{kind === "request" ? `${cd.m}:${String(cd.s).padStart(2, "0")} to answer` : kind === "parked" ? (cd.overdue ? "overstaying" : `${cd.h}h ${cd.m}m left`) : `in ${cd.h}h ${cd.m}m`}</span>}
              </div>
              {kind === "request" ? <div className="mt-0.5 text-xs text-muted-foreground">{inr(b.cash.amount_paise)} in cash on arrival if accepted</div>
                : kind === "parked" && b.cash.status !== "none" && <div className="mt-0.5 text-xs text-muted-foreground">{inr(b.cash.amount_paise)} cash · {b.cash.status === "received" ? "received" : b.cash.status === "not_received" ? "host says not received" : "not marked yet"}</div>}
            </div>
          );
        })}
      </Card>
    </section>
  );
}
