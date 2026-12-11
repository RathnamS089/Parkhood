"use client";
import { AnimatePresence, motion } from "framer-motion";
import { Clock } from "lucide-react";
import type { RushRoom } from "@/driver/hooks/use-rush";
import { useTicker } from "@/driver/hooks/use-rush";
import { fmtTime } from "@shared/driver/lib/time";
import type { TicketView } from "@shared/lib/rush/types";
import { cn } from "@/lib/utils";
import { Button } from "./ui";

export function mmss(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function etaLabel(seconds: number | null) {
  if (seconds == null) return null;
  if (seconds < 60) return "Less than a minute";
  const m = Math.round(seconds / 60);
  return `About ${m} min`;
}

export function LiveDot({ className }: { className?: string }) {
  return <span aria-hidden className={cn("pf-live-dot inline-block size-2 shrink-0 rounded-full bg-[var(--slot-selected)] text-[var(--slot-selected)]", className)} />;
}

/** "Live · 6 others choosing" next to the timeline while the line is on. */
export function LiveBadge({ room }: { room: RushRoom }) {
  if (!room.on || !room.ticket) return null;
  const others = Math.max(0, room.ticket.shopping - (room.ticket.state === "admitted" || room.ticket.state === "holding" ? 1 : 0));
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" title="Holds and bookings by other drivers appear here as they happen">
      <LiveDot className={room.connected ? "" : "animate-none opacity-40"} />
      {room.connected ? (others ? `Live · ${others} other${others === 1 ? "" : "s"} choosing` : "Live") : "Reconnecting…"}
    </span>
  );
}

/**
 * The virtual waiting room, shown instead of the timeline while there are
 * more drivers than the space can serve at once. Moves in by itself.
 */
export function WaitingRoom({ ticket, dayLabel, onLeave, firstPosition }: { ticket: TicketView; dayLabel: string; onLeave: () => void; firstPosition: number }) {
  const position = ticket.position ?? 1;
  const progress = firstPosition > 1 ? Math.min(1, Math.max(0.04, 1 - (position - 1) / (firstPosition - 1))) : 0.04;
  return (
    <div className="flex flex-col items-center px-2 py-8 text-center sm:py-12" role="status" aria-live="polite" aria-atomic="true" data-testid="waiting-room">
      <p className="flex items-center gap-2 text-[13px] text-muted-foreground"><LiveDot />Lots of drivers want this space {dayLabel}</p>
      <h3 className="mt-2 text-[22px] font-semibold tracking-[-0.01em]">You're in line</h3>
      <p className="mt-1 max-w-sm text-[15px] text-muted-foreground">We let a few drivers in at a time so nobody books the same slot. Your turn starts on its own.</p>
      <div className="relative mt-8 h-[72px] w-full overflow-hidden" aria-label={`Place in line: ${position}`}>
        <AnimatePresence initial={false}>
          <motion.span
            key={position}
            initial={{ y: "100%", opacity: 0 }}
            animate={{ y: "0%", opacity: 1 }}
            exit={{ y: "-100%", opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
            className="absolute inset-x-0 top-0 block text-center text-[64px] font-semibold leading-[72px] tracking-[-0.03em] tabular-nums"
          >
            {position}
          </motion.span>
        </AnimatePresence>
      </div>
      <p className="text-[15px] font-medium">{position === 1 ? "You're next" : "Your place in line"}</p>
      <div className="mt-6 h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-field" aria-hidden>
        <motion.div className="h-full rounded-full bg-foreground" initial={false} animate={{ width: `${progress * 100}%` }} transition={{ duration: 0.6, ease: "easeOut" }} />
      </div>
      <p className="mt-4 text-[15px]">
        {etaLabel(ticket.eta_seconds)}
        <span className="text-muted-foreground"> · {ticket.waiting} waiting · {ticket.shopping} choosing now</span>
      </p>
      <p className="mt-1 text-[13px] text-muted-foreground">Keep this page open. Reloading keeps your place.</p>
      <Button variant="ghost" size="sm" className="mt-5" onClick={onLeave}>Leave the line</Button>
    </div>
  );
}

/** Shown once let in after waiting: the time left to pick and hold a slot. */
export function TurnBar({ room, onRejoin }: { room: RushRoom; onRejoin: () => void }) {
  const t = room.ticket;
  const active = t?.state === "admitted" && t.admit_ms_left != null;
  const now = useTicker(500, active);
  if (!t) return null;
  if (t.state === "expired" || t.state === "left") {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border p-4" role="status">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{t.state === "expired" ? "Your turn ran out" : "You left the line"}</p>
          <p className="text-sm text-muted-foreground">Join again to pick a time. Others may be ahead of you now.</p>
        </div>
        <Button size="sm" onClick={onRejoin}>Join the line again</Button>
      </div>
    );
  }
  if (!active || !(room.queued || t.demo)) return null;
  const left = Math.max(0, (t.admit_ms_left ?? 0) - (now - room.receivedAt));
  const total = Math.max(1, t.admit_window_ms);
  const urgent = left < 20_000;
  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className={cn("rounded-2xl px-4 py-3 text-background transition-colors", urgent ? "bg-destructive" : "bg-foreground")} role="timer" aria-label="Time left to pick a time" data-testid="turn-bar">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">It's your turn</p>
          <p className="text-sm opacity-75">Pick a time and continue. We hold it for you while you pay.</p>
        </div>
        <span className="text-[28px] font-semibold tabular-nums tracking-[-0.02em]">{mmss(left)}</span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-background/20" aria-hidden>
        <div className="h-full rounded-full bg-background transition-[width] duration-500 ease-linear" style={{ width: `${Math.min(100, (left / total) * 100)}%` }} />
      </div>
    </motion.div>
  );
}

/**
 * Checkout's hold countdown, like a cinema seat lock: the time is yours until
 * it reaches zero, then it goes back on sale.
 */
export function HoldTimer({ expiresAt, startedAt, startsAt, endsAt, now }: { expiresAt: string; startedAt: string; startsAt: string; endsAt: string; now: number }) {
  const total = Math.max(1, Date.parse(expiresAt) - Date.parse(startedAt));
  const left = Math.max(0, Date.parse(expiresAt) - now);
  const urgent = left < 60_000;
  return (
    <div className={cn("rounded-2xl px-4 py-3 text-background transition-colors duration-500", urgent ? "bg-destructive" : "bg-foreground")} role="timer" aria-label="Time left on your hold" data-testid="hold-timer">
      <div className="flex items-center gap-3">
        <Clock className="size-5 shrink-0 opacity-80" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Held for you · {fmtTime(startsAt)}–{fmtTime(endsAt)}</p>
          <p className="text-sm opacity-75">Pay before the timer ends or the time goes back to other drivers.</p>
        </div>
        <span className="text-[28px] font-semibold tabular-nums tracking-[-0.02em]">{mmss(left)}</span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-background/20" aria-hidden>
        <div className="h-full rounded-full bg-background transition-[width] duration-1000 ease-linear" style={{ width: `${(left / total) * 100}%` }} />
      </div>
      <span className="sr-only" aria-live="polite">{urgent ? "Less than a minute left on your hold" : ""}</span>
    </div>
  );
}
